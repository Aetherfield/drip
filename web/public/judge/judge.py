"""The judge machine of Drip. Waits for word over a WebSocket, fetches entries, has each judged in a box (run.py; box.py for
the contests of before that counted WebAssembly) and sends
back how it did. It only ever calls out: nothing listens on the network here."""
import asyncio, gzip, http.client, io, json, os, select, socket, ssl, sys, time, urllib.error, urllib.parse, urllib.request
import websockets
from collections import OrderedDict
from threading import Lock, Thread

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import games

STATE = os.environ.get('STATE_DIRECTORY', '/var/lib/drip-judge')
VERSION = games.VERSION
URL = os.environ.get('DRIP_URL', 'https://drip.abnt.it')
KEY = open(os.environ.get('DRIP_KEY', '/etc/drip-judge/key')).read().strip()
BOX, RUN = '/run/drip-judge/box.sock', '/run/drip-judge/run.sock'
AT_ONCE = max(1, min(2, os.cpu_count() or 1))
HEAD = {'Authorization': 'Bearer ' + KEY, 'User-Agent': 'drip-judge/4', 'Content-Type': 'application/json'}


def log(*a):
    print(*a, flush=True)


def about():
    """What runs here, and what came of the last 更新 (update.py)."""
    def read(p, f):
        try:
            with open(p, encoding='utf-8') as x:
                return f(x.read())
        except (OSError, ValueError):
            return None
    up = os.path.dirname(os.path.dirname(os.path.realpath(HERE)))
    return {'v': VERSION, 'counts': read(HERE + '/counts', str), 'setup': read(up + '/setup', int), 'last': read(up + '/last.json', json.loads)}


def leave(name, text):
    with open(f'{STATE}/{name}.new', 'w') as f:
        f.write(text)
    os.replace(f'{STATE}/{name}.new', f'{STATE}/{name}')


BUSY, going = 0, False


async def change(want):
    """After the first word from Drip: we are up. And if another version is wanted: finish what is being judged, then ask for
    it. update.py stops this program and starts the new one; games go on there."""
    global going
    if not going:
        leave('alive', VERSION)
    if not want or want == VERSION or going:
        return
    going = True
    log('换到', want)
    for _ in range(400):
        if not BUSY:
            break
        await asyncio.sleep(0.5)
    leave('want', want)
    # Should nothing come of it, go on as before.
    asyncio.get_running_loop().call_later(900, stay)


def stay():
    global going
    going = False


AT, TLS, lines, lock = urllib.parse.urlsplit(URL), ssl.create_default_context(), [], Lock()


def call(path, body):
    """Over a line that is kept: opening one takes three times across half the world. One that was idle for long may be dead without
    saying so, and is not used again."""
    raw, old = json.dumps(body).encode(), True
    while True:
        with lock:
            while lines and time.monotonic() - lines[0][1] > 40:
                lines.pop(0)[0].close()
            c = lines.pop()[0] if lines and old else None
        old = c is not None
        c = c or (http.client.HTTPSConnection(AT.netloc, timeout=30, context=TLS) if AT.scheme == 'https' else http.client.HTTPConnection(AT.netloc, timeout=30))
        try:
            c.request('POST', '/api/judge/' + path, raw, HEAD)
            a = c.getresponse()
            said = a.read()
        except (http.client.HTTPException, OSError) as e:
            c.close()
            # Hung up on while it was idle: this never arrived.
            if old and isinstance(e, (ConnectionResetError, BrokenPipeError, http.client.CannotSendRequest)):
                continue
            raise e if isinstance(e, OSError) else OSError(repr(e))
        if a.will_close:
            c.close()
        else:
            with lock:
                lines.append((c, time.monotonic()))
        if a.status >= 400:
            raise urllib.error.HTTPError(path, a.status, a.reason, a.headers, io.BytesIO(said))
        return json.loads(said) if said else None


class Early:
    """One box that is open already: it has node running and waits (run.py). Only while there is something to judge now and then,
    and never older than AGE: systemd ends a box after three minutes."""
    AGE, AWAKE = 90, 3600

    def __init__(self):
        self.s, self.at, self.used, self.lock, self.busy = None, 0, 0, Lock(), False
        Thread(target=self.mind, daemon=True).start()

    def take(self):
        with self.lock:
            s, self.s, self.used = self.s, None, time.monotonic()
            good = s and self.used - self.at < self.AGE and not select.select([s], [], [], 0)[0]
        if s and not good:
            s.close()
        Thread(target=self.fill, daemon=True).start()
        return s if good else None

    def fill(self):
        with self.lock:
            if self.s or self.busy:
                return
            self.busy = True
        s = None
        try:
            s = socket.socket(socket.AF_UNIX)
            s.connect(RUN)
        except OSError:
            s = s and s.close()
        with self.lock:
            self.s, self.at, self.busy = s, time.monotonic(), False

    def mind(self):
        while True:
            time.sleep(5)
            with self.lock:
                now = time.monotonic()
                old = self.s if self.s and now - self.at > self.AGE - 10 else None
                if old:
                    self.s = None
                want = not self.s and self.used and now - self.used < self.AWAKE and not going
            if old:
                old.close()
            if want:
                self.fill()


early = Early()
TESTS, KEEP = OrderedDict(), 48 << 20


def tests_of(contest):
    """The JSON of a contest's tests, fetched once. They cannot change."""
    with lock:
        if contest in TESTS:
            TESTS.move_to_end(contest)
            return TESTS[contest]
        r = urllib.request.Request(URL + '/api/judge/tests/' + contest, headers={**HEAD, 'Accept-Encoding': 'gzip'})
        with urllib.request.urlopen(r, timeout=60) as a:
            raw = a.read()
            if a.headers.get('Content-Encoding') == 'gzip':
                raw = gzip.decompress(raw)
        TESTS[contest] = raw = raw.replace(b'\n', b' ')
        while len(TESTS) > 1 and sum(map(len, TESTS.values())) > KEEP:
            TESTS.popitem(last=False)
        return raw


def talk(sock, line, net=None, ready=None):
    """One connection is one box. None: it died without a word. `net`: what to do with a request to another site. `ready`: a box
    that is open already; if nothing comes of it, another one is asked."""
    if ready:
        try:
            r = speak(ready, line, net)
        except OSError:
            r = None
        if r is not None:
            return r
    s = socket.socket(socket.AF_UNIX)
    s.settimeout(200)
    try:
        s.connect(sock)
    except OSError:
        s.close()
        raise
    return speak(s, line, net)


def speak(s, line, net):
    hold = Lock()
    def go(s, q):
        try:
            r = net(q)
        except (OSError, ValueError) as e:
            log('net', e)
            r = {'refused': '连不上对方'}
        try:
            with hold:
                s.sendall(json.dumps({**r, 'n': q['n']}).encode() + b'\n')
        except OSError:
            pass
    with s:
        s.settimeout(200)
        s.sendall(line + b'\n')
        raw = b''
        while not raw.endswith(b'\n'):
            x = s.recv(65536)
            if not x or len(raw) > 1 << 20:
                break
            raw += x
            while net and raw.startswith(b'{"net":') and b'\n' in raw:
                one, raw = raw.split(b'\n', 1)
                Thread(target=go, args=(s, json.loads(one)['net']), daemon=True).start()
    try:
        return json.loads(raw)
    except ValueError:
        return None


def box(job, tests):
    """An entry: the box for WebAssembly, or for a contest judged as it is (run.py), the other one."""
    ask = {k: job[k] for k in ('lang', 'source')}
    if job.get('ms'):
        ask |= {'do': 'entry', 'ms': job['ms']}
    r = talk(RUN if job.get('ms') else BOX, json.dumps(ask).encode()[:-1] + b', "tests": ' + tests + b'}')
    return r or {'passed': 0, 'why': 'memory', 'detail': '编译或运行时把箱子撑爆了'}


def check(job):
    """判定器: a judge.js is asked. If what was handed in is a program, it runs first, in a box of its own."""
    if job.get('code'):
        sub = job['asks'][-1]['submission']
        o = talk(RUN, json.dumps({'do': 'once', 'lang': job['code'], 'source': sub['input'], 'ms': 2000}).encode()) or {'why': 'memory', 'out': ''}
        if o['why']:
            return {'why': o['why'], 'say': o.get('detail', '')}
        sub |= {'lang': job['code'], 'output': o['out']}
    # Those in Python, and those that ask other sites, need more than what waits there.
    ready = early.take() if job.get('lang') != 'py' and not any((a.get('network') or {}).get('mode') == 'live' for a in job.get('asks') or []) else None
    r = talk(RUN, json.dumps({'do': 'hb', **{k: job[k] for k in ('source', 'lang', 'asks', 'tests', 'carry') if k in job}}).encode(),
             # Drip itself asks the other site: this machine sees neither keys nor whom it would reach.
             lambda q: call('net', {'id': job['id'], **{k: q.get(k) for k in ('url', 'method', 'headers', 'body')}}), ready)
    return r or {'err': '判定把箱子撑爆了'}


HAVE = set()


def one(net=False, job=None):
    """Judge one entry. False: there was none. `net`: only a 判定 that asks other sites. The answer to what it says of one is the
    next: that is what is given back then."""
    job = job or call('next', {'v': 4, 'have': list(HAVE), **({'net': True} if net else {})})
    if not job:
        return False
    HAVE.add(job['id'])
    try:
        return judged(job, net)
    finally:
        HAVE.discard(job['id'])


def judged(job, net):
    try:
        r = check(job) if job.get('do') == 'check' else box(job, tests_of(job['contest']))
    except OSError as e:
        # The box itself is out of order. Say nothing: after five minutes it is given out again.
        log('box', e)
        raise
    log(job.get('do', 'entry'), job.get('lang', ''), r.get('why') or ('err' if r.get('err') else 'done'), r.get('fuel') or r.get('ms') or '')
    for wait in (0, 2, 5, 15, 30):
        time.sleep(wait)
        try:
            a = call('did' if job.get('do') == 'check' else 'done', {'id': job['id'], **r, **({} if going else {'next': 'net' if net else True, 'have': list(HAVE - {job['id']})})})
            return (a or {}).get('next') or True
        except (OSError, ValueError) as e:
            log('done', e)
    return True


async def worker(bell, net=False):
    global BUSY
    while True:
        bell.clear()
        try:
            more = True
            # One that was handed over is judged in any case.
            while more and (more is not True or not going):
                BUSY += 1
                try:
                    more = await asyncio.to_thread(one, net, None if more is True else more)
                finally:
                    BUSY -= 1
        except urllib.error.HTTPError as e:
            log('next', e.code)
            if e.code == 401:
                log('还没被允许，或者已经被移除')
            await asyncio.sleep(30)
        except (OSError, ValueError) as e:
            log('next', e)
            await asyncio.sleep(10)
        try:
            # Now and then without being called, in case a call was lost. It also says that we are here.
            await asyncio.wait_for(bell.wait(), 55)
        except asyncio.TimeoutError:
            pass


async def listen(bells):
    wait = 2
    while True:
        try:
            async with websockets.connect(URL.replace('http', 'ws', 1) + '/api/judge/live', additional_headers={'Authorization': HEAD['Authorization']}, user_agent_header=HEAD['User-Agent'], ping_interval=30, ping_timeout=30, max_size=65536) as ws:
                log('连上了')
                wait = 2
                async for m in ws:
                    # The 站长 has a command. This program can only wake root.py, if that is there at all.
                    if '"root"' in str(m):
                        leave('root', '1')
                    for b in bells:
                        b.set()
        except (OSError, asyncio.TimeoutError, websockets.WebSocketException) as e:
            log('live', type(e).__name__, e)
        await asyncio.sleep(wait)
        wait = min(wait * 2, 60)


async def main():
    # Those that ask other sites wait for them and hardly compute, so they have two hands of their own.
    bells, play = [asyncio.Event() for _ in range(AT_ONCE + 2)], asyncio.Event()
    await asyncio.gather(listen([*bells, play]), games.main(call, log, URL, HEAD, play, about(), change), *(worker(b, i >= AT_ONCE) for i, b in enumerate(bells)))


if __name__ == '__main__':
    asyncio.run(main())
