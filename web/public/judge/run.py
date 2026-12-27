"""Somebody's program, run as it is, in a box of its own.

systemd starts this for every connection to the socket (drip-judge-run@.service): a fresh user, no network, nothing to
write to but its own /tmp, limited memory, and all of it gone afterwards. It reads one line of JSON:
  {"do": "entry", lang, source, ms, tests}   a program against tests: how many it passed, and how long it took
  {"do": "once", lang, source, ms}           a program without input: what it printed
  {"do": "hb", source, lang, asks, tests}    somebody's judge.js or judge.py (判定器): what it said
On the way the last one may write {"net": {n, url, method, headers, body}}: whoever started this asks that for it and answers
with {n, status, headers, body} or {n, refused}, one line each.
If nothing comes at once, node is started already and waits for a 判定器 with lafish's runtime loaded: whoever connects early gets
his answer sooner. It is still one box for one job.
What runs in here is not trusted. It cannot start another process, reach this one or open a connection (cage), and it never
finds what a test should give: that is only in the memory of this program, which nobody else may read.
"""
import ctypes, json, os, resource, select, shutil, signal, struct, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
ALL = 100                  # seconds of the clock for one entry, compiling not counted
MEMORY = 256 << 20
OUTPUT = 4 << 20
DETAIL = 2000
SAID = 700_000             # bytes of a judge's answer
WAIT = 16                  # seconds more for one that asks other sites
RUSTC = os.environ.get('DRIP_RUSTC') or next((p for p in ('/usr/bin/rustc-1.97', '/usr/bin/rustc') if os.path.exists(p)), 'rustc')
NODE, PYTHON = os.environ.get('DRIP_NODE', '/usr/bin/node'), os.environ.get('DRIP_PYTHON', '/usr/bin/python3')
# What starts slower or runs slower gets more of it.
TIMES = {'c': 1, 'cpp': 1, 'rust': 1, 'js': 2, 'py': 5}
libc = ctypes.CDLL(None, use_errno=True)


class Bad(Exception):
    def __init__(self, why, detail=''):
        self.why, self.detail = why, detail


def filter_():
    """Seccomp, x86-64. What systemd leaves open and a program that only reads and writes has no use for."""
    ld, jeq, jset, ret, alu = 0x20, 0x15, 0x45, 0x06, 0
    allow, kill, no, nosys = 0x7fff0000, 0x80000000, 0x00050001, 0x00050026
    # socket.. shutdown, socketpair.. accept4, ptrace, kill, tkill, mounts, namespaces, bpf, keys, other processes' memory,
    # mkdir, creat, links, nodes, memory files
    deny = [41, 42, 43, 44, 46, 49, 50, 53, 288, 101, 62, 200, 57, 58, 155, 161, 165, 166, 175, 246, 248, 249, 250, 272, 308, 310, 311, 298, 321, 322, 323, 313, 424, 434, 438, 440, 428, 429, 430, 431, 432, 433, 83, 85, 86, 88, 133, 258, 259, 265, 266, 319]
    gone = [435, 425, 426, 427, 437]               # clone3, io_uring, openat2: libc knows what to do without
    code = [(ld, 0, 0, 4), (jeq, 1, 0, 0xc000003e), (ret, 0, 0, kill), (ld, 0, 0, 0), (0x35, 0, 1, 0x40000000), (ret, 0, 0, kill)]
    for n in deny:
        code += [(jeq, 0, 1, n), (ret, 0, 0, no)]
    for n in gone:
        code += [(jeq, 0, 1, n), (ret, 0, 0, nosys)]
    # No new files, or the disk could be filled with small ones: what it needs is open already.
    for n, at in ((2, 24), (257, 32)):             # open, openat: the word of the flags; O_CREAT, O_TMPFILE
        code += [(jeq, 0, 4, n), (ld, 0, 0, at), (jset, 0, 1, 0x400040), (ret, 0, 0, no), (ret, 0, 0, allow)]
    # A thread, yes; a process, no.
    code += [(jeq, 0, 4, 56), (ld, 0, 0, 16), (jset, 1, 0, 0x10000), (ret, 0, 0, no), (ret, 0, 0, allow), (ret, 0, 0, allow)]
    return b''.join(struct.pack('HBBI', *c) for c in code), len(code)


RAW, LEN = filter_()
BUF = ctypes.create_string_buffer(RAW, len(RAW))


class Prog(ctypes.Structure):
    _fields_ = [('len', ctypes.c_ushort), ('filter', ctypes.c_void_p)]


PROG = Prog(LEN, ctypes.cast(BUF, ctypes.c_void_p).value)


def cage(seconds, space):
    def f():
        os.setsid()
        for what, n in ((resource.RLIMIT_CPU, int(seconds) + 1), (resource.RLIMIT_FSIZE, OUTPUT), (resource.RLIMIT_CORE, 0), (resource.RLIMIT_NOFILE, 64), (resource.RLIMIT_STACK, 128 << 20)):
            resource.setrlimit(what, (n, n))
        if space:
            resource.setrlimit(resource.RLIMIT_AS, (space, space))
        libc.prctl(1, 9, 0, 0, 0)                  # PR_SET_PDEATHSIG
        if libc.prctl(38, 1, 0, 0, 0) or libc.prctl(22, 2, ctypes.byref(PROG), 0, 0):
            os._exit(99)
    return f


def compile_(lang, source, dir):
    """The command that runs it."""
    src = f'{dir}/main.' + {'c': 'c', 'cpp': 'cpp', 'rust': 'rs', 'js': 'js', 'py': 'py'}[lang]
    with open(src, 'w') as f:
        f.write(source)
    if lang == 'js':
        return [NODE, '--max-old-space-size=200', '--stack-size=4000', src]
    if lang == 'py':
        return [PYTHON, '-I', '-S', '-B', src]
    out = f'{dir}/main'
    def limit():
        resource.setrlimit(resource.RLIMIT_CPU, (40, 40))
        resource.setrlimit(resource.RLIMIT_FSIZE, (64 << 20, 64 << 20))
    # What we have in common with the box for WebAssembly stays there; here it is the machine's own compiler.
    cmd = {
        'c': ['gcc', '-O2', '-w', '-fdiagnostics-color=never', '-fmax-errors=5', '-std=gnu17', src, '-o', out, '-lm'],
        'cpp': ['g++', '-O2', '-w', '-fdiagnostics-color=never', '-fmax-errors=5', '-std=gnu++20', src, '-o', out],
        'rust': [RUSTC, '--edition', '2021', '-O', '-A', 'warnings', '--color', 'never', '-C', 'strip=symbols', '-o', out, src],
    }[lang]
    try:
        r = subprocess.run(cmd, cwd=dir, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=60, preexec_fn=limit)
    except subprocess.TimeoutExpired:
        raise Bad('compile', '编译超过 60 秒')
    if r.returncode or not os.path.exists(out):
        raise Bad('compile', r.stderr[:DETAIL * 4].decode('utf-8', 'replace').replace(dir + '/', '').strip() or '编译器没给出原因')
    return [out]


def same(a, b):
    """Spaces at the end of a line and empty lines at the end do not matter."""
    f = lambda s: '\n'.join(x.rstrip() for x in s.replace('\r\n', '\n').rstrip().split('\n'))
    return f(a) == f(b)


class Early:
    """node in its cage, with all but the judge.js loaded."""
    def __init__(self, top):
        runtime(top)
        self.dir = tempfile.mkdtemp(dir=top)
        self.said, w = os.pipe()
        i, self.give = os.pipe()
        with open(f'{self.dir}/out', 'wb') as fo, open(f'{self.dir}/err', 'wb') as fe:
            self.p = subprocess.Popen([*JUDGE, f'{top}/box.mjs', str(w), '-1', '-1', '-1'], cwd=self.dir, stdin=i, stdout=fo, stderr=fe, pass_fds=[w], preexec_fn=cage(15, 0), env={'PATH': '/usr/bin', 'HOME': self.dir, 'LANG': 'C.UTF-8', 'PYTHONHASHSEED': '0'})
        os.close(w), os.close(i)

    def ask(self, text, seconds):
        try:
            resource.prlimit(self.p.pid, resource.RLIMIT_CPU, (int(seconds) + 1,) * 2)
        except OSError:
            pass                                   # then the clock stops it, and what it used is looked at afterwards
        raw = text.encode()
        try:
            while raw:
                raw = raw[os.write(self.give, raw):]
        except BrokenPipeError:
            pass
        os.close(self.give)

    def drop(self):
        os.killpg(self.p.pid, signal.SIGKILL)
        self.p.wait()
        os.close(self.said), os.close(self.give)


def go(cmd, native, given, ms, top, extra=None, keep=0, relay=False, mate=None, early=None):
    """Run it once. (why or None, detail, output, ms used, what came through `extra`). `relay`: it may ask for other sites.
    `mate`: another program that runs beside it and talks with it alone."""
    dir = early.dir if early else tempfile.mkdtemp(dir=top)
    i, o, err = f'{dir}/in', f'{dir}/out', f'{dir}/err'
    if not early:
        with open(i, 'w') as f:
            f.write(given)
    seconds = ms / 1000
    r = w = hr = hw = ar = aw = br = bw = None
    if early:
        r = early.said
    elif extra is not None:
        r, w = os.pipe()
    if relay:
        hr, hw = os.pipe()
        os.set_blocking(hw, False)
    env, p2 = {'PATH': '/usr/bin', 'HOME': dir, 'LANG': 'C.UTF-8', 'PYTHONHASHSEED': '0'}, None
    if mate:
        (ar, aw), (br, bw) = os.pipe(), os.pipe()
    fds = [-1 if x is None else x for x in (w, hr, br, aw)] if extra is not None else []
    try:
        if mate:
            p2 = subprocess.Popen([*mate, str(ar), str(bw)], cwd=top, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, pass_fds=(ar, bw), preexec_fn=cage(seconds, 0), env=env)
            os.close(ar), os.close(bw)
            ar = bw = None
        if early:
            p = early.p
            early.ask(given, seconds)
        else:
          with open(i) as fi, open(o, 'wb') as fo, open(err, 'wb') as fe:
            p = subprocess.Popen([*cmd, *map(str, fds)], cwd=dir, stdin=fi, stdout=fo, stderr=fe, pass_fds=[x for x in fds if x >= 0], preexec_fn=cage(seconds, 1 << 30 if native else 0),
                                 env=env)
        for x in (w, hr, br, aw):
            if x is not None:
                os.close(x)
        w = hr = br = aw = None
        # Sleeping costs no time of the processor, so the clock counts too.
        end, said, used, late = time.monotonic() + seconds * 2 + 2 + (WAIT if relay else 0), b'', None, False
        asked, back, line, up, end2 = 0, b'', b'', True, None
        while True:
            if r is not None:
                while select.select([r], [], [], 0)[0]:
                    x = os.read(r, 65536)
                    if not x:
                        os.close(r)
                        r = None
                        break
                    if len(said) <= keep:
                        said += x
            # Requests go up as they come, and what came of them goes down.
            while relay and said[:1] == b'?' and b'\n' in said:
                one, said = said.split(b'\n', 1)
                asked += 1
                if asked <= 20 and up:
                    os.write(1, b'{"net":' + json.dumps(json.loads(one[1:])).encode() + b'}\n')
            while up and relay and select.select([0], [], [], 0)[0]:
                x = os.read(0, 65536)
                up = bool(x)
                line += x
            if b'\n' in line:
                whole, line = line.rsplit(b'\n', 1)
                back += whole + b'\n'
            if back and hw is not None:
                try:
                    back = back[os.write(hw, back):]
                except BlockingIOError:
                    pass
                except BrokenPipeError:
                    back = b''
            # That was all it has to say. Hang up, or it waits for ever on its way out: node joins the threads that still read.
            if said[:1] == b'=' and said[-1:] == b'\n':
                if hw is not None:
                    os.close(hw)
                    hw = None
                if p2 and not end2:
                    os.killpg(p2.pid, signal.SIGKILL)
                    end2 = (0, 0, os.wait4(p2.pid, 0)[2])
            if p2 and not end2:
                x = os.wait4(p2.pid, os.WNOHANG)
                end2 = x if x[0] else None
            pid, status, use = os.wait4(p.pid, os.WNOHANG)
            if pid:
                break
            if time.monotonic() > end:
                late = True
                os.killpg(p.pid, signal.SIGKILL)
                pid, status, use = os.wait4(p.pid, 0)
                break
            time.sleep(0.002)
        p.returncode = 0
        while r is not None and select.select([r], [], [], 0)[0]:
            x = os.read(r, 65536)
            if not x:
                break
            if len(said) <= keep:
                said += x
    finally:
        if p2 and not end2:
            try:
                os.killpg(p2.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            end2 = (0, 0, os.wait4(p2.pid, 0)[2])
        if p2:
            p2.returncode = 0
        for f in (r, w, hr, hw, ar, aw, br, bw):
            if f is not None:
                os.close(f)
    used = int((use.ru_utime + use.ru_stime) * 1000)
    if p2:
        # It counts as one with the other: its time, and what it was stopped for.
        used += int((end2[2].ru_utime + end2[2].ru_stime) * 1000)
        if end2[0] and os.WIFSIGNALED(end2[1]) and not late:
            status = end2[1]
        if end2[2].ru_maxrss > use.ru_maxrss:
            use = end2[2]
    # O_NOFOLLOW: it may have put something else in their place.
    def read(path, n):
        try:
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        except OSError:
            return b''
        with os.fdopen(fd, 'rb') as f:
            return f.read(n)
    out, bad = read(o, OUTPUT + 1), read(err, DETAIL).decode('utf-8', 'replace').replace(dir + '/', '').replace(top + '/', '')
    subprocess.run(['rm', '-rf', dir], stderr=subprocess.DEVNULL)
    sig = os.WTERMSIG(status) if os.WIFSIGNALED(status) else 0
    name = signal.Signals(sig).name if sig in signal.Signals.__members__.values() else str(sig)
    why = None
    if late or used > ms or sig == signal.SIGXCPU:
        why = 'time'
    elif use.ru_maxrss * 1024 > MEMORY or sig == signal.SIGKILL:
        why = 'memory'
    elif sig == signal.SIGXFSZ or len(out) >= OUTPUT:
        why = 'output'
    elif sig or os.WEXITSTATUS(status):
        why = 'memory' if 'bad_alloc' in bad or 'MemoryError' in bad or 'heap out of memory' in bad else 'crash'
    return why, ((name if sig else f'退出码 {os.WEXITSTATUS(status)}') + '\n' + bad).strip() if why == 'crash' else '', out.decode('utf-8', 'replace'), used, said


def limit_of(job):
    return min(5000, max(200, int(job.get('ms') or 2000))) * TIMES[job['lang']]


def entry(job, top):
    passed, most, all_ = 0, 0, 0
    try:
        cmd, native, ms = compile_(job['lang'], job['source'], top), job['lang'] not in ('js', 'py'), limit_of(job)
        t0 = time.monotonic()
        for test in job['tests']:
            if time.monotonic() - t0 > ALL:
                raise Bad('time')
            why, detail, out, used, _ = go(cmd, native, test['in'], ms, top)
            most, all_ = max(most, used), all_ + used
            if why is None and not same(out, test['out']):
                why = 'wrong'
            if why:
                # Said for the open tests only: a program could print a hidden one's input, or exit with a piece of it.
                show = test.get('show')
                raise Bad(why, f'你的输出：\n{out[:DETAIL // 2]}\n\n应该是：\n{test["out"][:DETAIL // 2]}' if show and why == 'wrong' else detail if show else '')
            passed += 1
        return {'passed': passed, 'ms': most}
    except Bad as b:
        return {'passed': passed, 'why': b.why, 'detail': b.detail[:DETAIL * 2], 'ms': most}


def once(job, top):
    try:
        cmd, native = compile_(job['lang'], job['source'], top), job['lang'] not in ('js', 'py')
        why, detail, out, used, _ = go(cmd, native, '', limit_of(job), top)
        return {'why': why, 'detail': detail[:DETAIL], 'out': out[:50_000], 'ms': used}
    except Bad as b:
        return {'why': b.why, 'detail': b.detail[:DETAIL * 2], 'out': ''}


JUDGE = [NODE, '--max-old-space-size=200']


def runtime(top):
    for f in os.listdir(HERE + '/hb'):
        if f.endswith('.mjs'):
            shutil.copy(f'{HERE}/hb/{f}', top)
    with open(f'{top}/package.json', 'w') as o:
        o.write('{"type":"module"}')


def hb(job, top, early=None):
    """判定器: somebody's judge.js, asked by lafish's runtime (hb/). What it says comes by a line of its own, so that it may print as it likes."""
    if not early:
        runtime(top)
    py = job.get('lang') == 'py'
    if py:
        shutil.copy(f'{HERE}/hb/py.mjs', f'{top}/judge.js')
        shutil.copy(f'{HERE}/hb/box.py', top)
    with open(f"{top}/judge.{'py' if py else 'js'}", 'w') as o:
        o.write(job['source'])
    ms = 15_000 if job.get('tests') is not None else 3000
    why, detail, out, used, said = go([*JUDGE, f'{top}/box.mjs'], False, json.dumps({k: job[k] for k in ('asks', 'tests', 'carry') if k in job}), ms, top, extra=True, keep=SAID,
                                  relay=asks_out(job), mate=[PYTHON, '-I', '-S', '-B', f'{top}/box.py'] if py else None, early=early)
    if why:
        return {'err': {'time': '判定跑太久了', 'memory': '判定用了太多内存', 'output': '判定打印太多了'}.get(why) or detail[:DETAIL]}
    if len(said) > SAID:
        return {'err': '返回的东西太大了'}
    try:
        assert said[:1] == b'='
        r = json.loads(said[1:])
        assert isinstance(r, dict)
    except (ValueError, AssertionError):
        return {'err': '判定没有给出结果'}
    return {**{k: r[k] for k in ('replies', 'tests', 'own') if k in r}, 'ms': used}


def asks_out(job):
    return any((a.get('network') or {}).get('mode') == 'live' for a in job.get('asks') or [])


if __name__ == '__main__':
    libc.prctl(4, 0, 0, 0, 0)                      # PR_SET_DUMPABLE: nobody reads this memory
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    # Whoever runs in here has the same user, so it may at most spoil its own files.
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as top:
        early = None if select.select([0], [], [], 0.03)[0] else Early(top)
        line = sys.stdin.buffer.readline()
        if not line:
            # It got too old, and another one is there.
            if early:
                early.drop()
            os._exit(0)
        job = json.loads(line)
        if early and (job['do'] != 'hb' or job.get('lang') == 'py' or asks_out(job)):
            early.drop()
            early = None
        out = hb(job, top, early) if job['do'] == 'hb' else {'entry': entry, 'once': once}[job['do']](job, top)
    sys.stdout.write(json.dumps(out) + '\n')
    sys.stdout.flush()
    os._exit(0)
