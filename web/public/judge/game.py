"""One game, in a box of its own, for as long as it lasts (drip-judge-game@.service).

Somebody's JavaScript runs here inside WebAssembly. It is told what happens (a line of JSON each) and answers with what it
says and pays. What it knows is the memory of that WebAssembly and nothing else, so the memory is the saved game. A call
that takes too long or too much memory is undone: the memory is put back as it was. Time and chance come from outside, so
the same events make the same game again, to the byte.
"""
import base64, json, os, signal, sys, zlib

HERE = os.path.dirname(os.path.realpath(__file__))
FUEL = 1_000_000_000       # instructions for one event: a tenth of a second to a second
START = 4_000_000_000      # for the code itself and onStart
MEMORY = 48 << 20
BIND = ';__hooks({%s});' % ','.join(f"{k}:typeof {k}==='function'?{k}:null" for k in ('onStart', 'onJoin', 'onOpen', 'onLeave', 'onAct', 'onTick', 'onEnd', 'onBoom'))


class Boom(Exception):
    pass


class Game:
    def __init__(self, path=HERE + '/game.cwasm'):
        import wasmtime as W
        self.W, self.now = W, 0
        self.engine = e = engine(W)
        self.store = s = W.Store(e)
        s.set_limits(memory_size=MEMORY)
        s.set_fuel(START)
        l = W.Linker(e)
        i32, i64, ns = W.ValType.i32(), W.ValType.i64(), 'wasi_snapshot_preview1'
        def clock(c, id, precision, at):
            c['memory'].write(c, (self.now * 1_000_000).to_bytes(8, 'little'), at)
            return 0
        def chance(c, at, n):
            c['memory'].write(c, bytes(max(0, min(n, 65536))), at)
            return 0
        l.define_func(ns, 'clock_time_get', W.FuncType([i32, i64, i32], [i32]), clock, access_caller=True)
        l.define_func(ns, 'random_get', W.FuncType([i32, i32], [i32]), chance, access_caller=True)
        for name, args in (('fd_close', [i32]), ('fd_fdstat_get', [i32] * 2), ('fd_seek', [i32, i64, i32, i32]), ('fd_write', [i32] * 4)):
            l.define_func(ns, name, W.FuncType(args, [i32]), lambda *a: 8)
        self.x = x = l.instantiate(s, W.Module.deserialize_file(e, path)).exports(s)
        self.memory, self.sp = x['memory'], x['__stack_pointer']
        x['_initialize'](s)
        self.floor = self.sp.value(s)

    def begin(self, source, seed, pot, now):
        """None, or what is wrong with the code."""
        self.now = now
        try:
            self.x['start'](self.store)
            self.call('script', open(HERE + '/game.js', encoding='utf-8').read())
            self.call('event', json.dumps(['seed', pot, seed]))
            for code in (source, BIND):
                text, bad = self.call('script', code)
                if bad:
                    return {'bad': text}
            text, bad = self.call('event', '["start"]')
            return {'bad': text} if bad else json.loads(text)
        except (self.W.Trap, self.W.WasmtimeError):
            return {'bad': '代码一开始就跑太久了，或者内存不够'}

    def call(self, name, text):
        s, x, raw = self.store, self.x, text.encode()
        at = x['room'](s, len(raw)) & 0xffffffff
        if not at:
            raise self.W.WasmtimeError('memory')
        self.memory.write(s, raw, at)
        bad = x[name](s, at, len(raw))
        p, n = x['out'](s) & 0xffffffff, x['out_len'](s)
        return (bytes(self.memory.read(s, p, p + n)).decode('utf-8', 'replace') if p else ''), bad

    def event(self, e, now):
        self.now = now
        before = self.memory.read(self.store, 0, self.memory.data_len(self.store))
        self.store.set_fuel(FUEL)
        try:
            text, bad = self.call('event', json.dumps(e, ensure_ascii=False))
            if not bad:
                return json.loads(text)
            why = 'memory' if 'memory' in text else 'broke'
        except self.W.Trap as t:
            why = 'time' if str(t.trap_code).endswith('OUT_OF_FUEL') else 'broke'
        except self.W.WasmtimeError:
            why = 'memory'
        # As if it had never been called. What grew stays grown, and empty: that part was not there before.
        size = self.memory.data_len(self.store)
        self.memory.write(self.store, before, 0)
        if size > len(before):
            self.memory.write(self.store, bytes(size - len(before)), len(before))
        self.sp.set_value(self.store, self.floor)
        return {'undone': why}

    def save(self):
        return base64.b64encode(zlib.compress(self.memory.read(self.store, 0, self.memory.data_len(self.store)), 1)).decode()

    def load(self, mem):
        raw = zlib.decompress(base64.b64decode(mem))
        more = (len(raw) - self.memory.data_len(self.store)) >> 16
        if more > 0:
            self.memory.grow(self.store, more)
        self.memory.write(self.store, raw, 0)


def engine(W):
    c = W.Config()
    c.consume_fuel = True
    c.cranelift_nan_canonicalization = True
    c.max_wasm_stack = 1 << 20
    return W.Engine(c)


def main():
    signal.signal(signal.SIGPIPE, signal.SIG_DFL)
    # Which version the game began with. Its memory fits no other engine, so that one goes on with it. Read byte by byte:
    # what comes after is for whoever runs then.
    first = b'{"v":""}\n' if sys.argv[1:] == ['went'] else b''
    while not first.endswith(b'\n'):
        x = os.read(0, 1)
        if not x:
            return
        first += x
    v = json.loads(first)['v']
    if v and v != os.path.basename(HERE):
        if not v.isalnum() or not os.path.exists(f'{HERE}/../{v}/game.py'):
            return
        os.execv(sys.executable, [sys.executable, '-I', os.path.realpath(f'{HERE}/../{v}/game.py'), 'went'])
    g = Game()
    for line in sys.stdin.buffer:
        m = json.loads(line)
        if 'e' in m:
            r = g.event(m['e'], m['t'])
        elif 'code' in m:
            r = g.begin(m['code'], m['seed'], m['pot'], m['t'])
        elif 'load' in m:
            r = g.load(m['load']) or {}
        else:
            r = {'mem': g.save()}
        sys.stdout.write(json.dumps(r, ensure_ascii=False) + '\n')
        sys.stdout.flush()


if __name__ == '__main__':
    main()
