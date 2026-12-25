"""One entry of a contest, in a box of its own.

systemd starts this for every connection to the socket (drip-judge-box@.service): a fresh user, no network, nothing to
write to but its own /tmp, limited memory, and all of it gone afterwards. It reads one line of JSON, the entry with its
tests, compiles the program to WebAssembly and runs it there. The program itself never runs as machine code of this
computer: it gets stdin, stdout, stderr and a clock that stands still. Limits count instructions, not seconds, so a busy
machine judges as an idle one does.
"""
import json, os, resource, subprocess, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
FUEL = 20_000_000_000      # instructions for one test
WALL = 20                  # seconds for one test; only somebody who does nothing but write gets there
ALL = 100                  # seconds for all of it
MEMORY = 256 << 20
OUTPUT = 4 << 20
DETAIL = 2000
NOW = 1_766_620_800 * 10**9


class Bad(Exception):
    def __init__(self, why, detail=''):
        self.why, self.detail = why, detail


def compiler(lang, src, out):
    tail = ['-Wl,-z,stack-size=16777216,--strip-all', '-o', out]
    wasi = ['--target=wasm32-wasi', '-O2', '-w', '-fno-color-diagnostics', '-ferror-limit=5']
    return {
        'c': ['clang', *wasi, '-std=gnu17', src, '-lm', *tail],
        'cpp': ['clang++', *wasi, '-std=gnu++20', '-fno-exceptions', '-I' + HERE + '/inc', src, HERE + '/inc/stub.cpp', *tail],
        'rust': [RUSTC, '--target', 'wasm32-wasip1', '--edition', '2021', '-O', '-A', 'warnings', '--color', 'never', '-C', 'link-arg=-zstack-size=16777216', '-C', 'strip=symbols', '-o', out, src],
    }[lang]


RUSTC = next((p for p in ('/usr/bin/rustc-1.97', '/usr/bin/rustc') if os.path.exists(p)), 'rustc')


def compile_(lang, source, dir):
    src, out = f'{dir}/main.' + {'c': 'c', 'cpp': 'cpp', 'rust': 'rs'}[lang], f'{dir}/main.wasm'
    with open(src, 'w') as f:
        f.write(source)
    def limit():
        resource.setrlimit(resource.RLIMIT_CPU, (40, 40))
        resource.setrlimit(resource.RLIMIT_FSIZE, (64 << 20, 64 << 20))
    try:
        r = subprocess.run(compiler(lang, src, out), cwd=dir, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60, preexec_fn=limit)
    except subprocess.TimeoutExpired:
        raise Bad('compile', '编译超过 60 秒')
    if r.returncode or not os.path.exists(out):
        raise Bad('compile', r.stderr[:DETAIL * 4].decode('utf-8', 'replace').replace(dir + '/', '').strip() or '编译器没给出原因')
    return out


def engine():
    import wasmtime as W
    c = W.Config()
    c.consume_fuel = True
    c.epoch_interruption = True
    c.cranelift_nan_canonicalization = True
    return W, W.Engine(c)


def same(a, b):
    """Spaces at the end of a line and empty lines at the end do not matter."""
    f = lambda s: '\n'.join(x.rstrip() for x in s.replace('\r\n', '\n').rstrip().split('\n'))
    return f(a) == f(b)


def run(W, e, module, args, test, dir):
    i, o, err = f'{dir}/in', f'{dir}/out', f'{dir}/err'
    with open(i, 'w') as f:
        f.write(test['in'])
    for p in (o, err):
        if os.path.exists(p):
            os.remove(p)
    s = W.Store(e)
    s.set_limits(memory_size=MEMORY)
    s.set_fuel(FUEL)
    s.set_epoch_deadline(WALL)
    w = W.WasiConfig()
    w.argv = ['main', *args]
    w.stdin_file, w.stdout_file, w.stderr_file = i, o, err
    s.set_wasi(w)
    l = W.Linker(e)
    l.define_wasi()
    l.allow_shadowing = True
    # Time and chance are the same for everybody, every time.
    i32, i64, ns = W.ValType.i32(), W.ValType.i64(), 'wasi_snapshot_preview1'
    def clock(c, id, precision, at):
        c['memory'].write(c, NOW.to_bytes(8, 'little'), at)
        return 0
    def chance(c, at, n):
        if not 0 <= n <= 65536:
            return 28
        c['memory'].write(c, bytes((k * 167 + 13) % 256 for k in range(n)), at)
        return 0
    l.define_func(ns, 'clock_time_get', W.FuncType([i32, i64, i32], [i32]), clock, access_caller=True)
    l.define_func(ns, 'random_get', W.FuncType([i32, i32], [i32]), chance, access_caller=True)
    l.define_func(ns, 'poll_oneoff', W.FuncType([i32] * 4, [i32]), lambda c, *a: 52, access_caller=True)
    why = name = None
    try:
        x = l.instantiate(s, module).exports(s)
        try:
            x['_start'](s)
        except W.ExitTrap as t:
            if t.code:
                why, name = 'crash', f'退出码 {t.code}'
        except W.Trap as t:
            code = str(t.trap_code).split('.')[-1]
            why, name = {'OUT_OF_FUEL': ('fuel', ''), 'INTERRUPT': ('time', '')}.get(code, ('crash', code.lower().replace('_', ' ')))
        if why == 'crash' and x['memory'].data_len(s) > MEMORY * 0.9:
            why, name = 'memory', ''
    except W.WasmtimeError as t:
        text = str(t)
        why, name = ('memory', '') if 'memory' in text and 'limit' in text else ('crash', text.split('\n')[0])
    read = lambda p, n: open(p, 'rb').read(n).decode('utf-8', 'replace') if os.path.exists(p) else ''
    out = read(o, OUTPUT + 1)
    if why != 'memory' and os.path.exists(o) and os.path.getsize(o) >= OUTPUT:
        why, name = 'output', ''
    if why is None and not same(out, test['out']):
        why, name = 'wrong', ''
    if why is None:
        return FUEL - s.get_fuel()
    # Said for the open tests only: a program could print a hidden one's input, or exit with a piece of it.
    detail = ''
    if test.get('show'):
        if why == 'wrong':
            detail = f'你的输出：\n{out[:DETAIL // 2]}\n\n应该是：\n{test["out"][:DETAIL // 2]}'
        elif why == 'crash':
            detail = (name + '\n' + read(err, DETAIL)).strip()
    raise Bad(why, detail)


def judge(job, dir):
    t0, passed, fuel = time.time(), 0, 0
    try:
        args = []
        if job['lang'] == 'js':
            W, e = engine()
            args, path = [job['source']], HERE + '/js.cwasm'
            module = W.Module.deserialize_file(e, path)
        else:
            path = compile_(job['lang'], job['source'], dir)
            W, e = engine()
            try:
                module = W.Module.from_file(e, path)
            except W.WasmtimeError as x:
                raise Bad('compile', str(x).split('\n')[0])
        def tick():
            while True:
                time.sleep(1)
                e.increment_epoch()
        threading.Thread(target=tick, daemon=True).start()
        # Writes beyond this fail; the compiler needed more.
        resource.setrlimit(resource.RLIMIT_FSIZE, (OUTPUT, resource.getrlimit(resource.RLIMIT_FSIZE)[1]))
        for test in job['tests']:
            if time.time() - t0 > ALL:
                raise Bad('time')
            fuel += run(W, e, module, args, test, dir)
            passed += 1
        return {'passed': passed, 'fuel': fuel}
    except Bad as b:
        return {'passed': passed, 'why': b.why, 'detail': b.detail[:DETAIL * 2]}


if __name__ == '__main__':
    import signal, tempfile
    signal.signal(signal.SIGXFSZ, signal.SIG_IGN)
    job = json.loads(sys.stdin.buffer.readline())
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    resource.setrlimit(resource.RLIMIT_FSIZE, (64 << 20, 64 << 20))
    with tempfile.TemporaryDirectory() as dir:
        out = judge(job, dir)
    sys.stdout.write(json.dumps(out) + '\n')
    sys.stdout.flush()
    os._exit(0)
