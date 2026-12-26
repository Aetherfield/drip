"""The judge machine of Drip. Waits for word over a WebSocket, fetches entries, has each judged in a box (box.py) and sends
back how it did. It only ever calls out: nothing listens on the network here."""
import asyncio, gzip, json, os, socket, sys, time, urllib.error, urllib.request
import websockets
from collections import OrderedDict
from threading import Lock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import games

STATE = os.environ.get('STATE_DIRECTORY', '/var/lib/drip-judge')
VERSION = games.VERSION
URL = os.environ.get('DRIP_URL', 'https://drip.abnt.it')
KEY = open(os.environ.get('DRIP_KEY', '/etc/drip-judge/key')).read().strip()
BOX = '/run/drip-judge/box.sock'
AT_ONCE = max(1, min(2, os.cpu_count() or 1))
HEAD = {'Authorization': 'Bearer ' + KEY, 'User-Agent': 'drip-judge/3', 'Content-Type': 'application/json'}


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


def call(path, body):
    r = urllib.request.Request(URL + '/api/judge/' + path, json.dumps(body).encode(), HEAD, method='POST')
    with urllib.request.urlopen(r, timeout=30) as a:
        raw = a.read()
        return json.loads(raw) if raw else None


TESTS, KEEP, lock = OrderedDict(), 48 << 20, Lock()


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


def box(job, tests):
    """One connection is one box. If it dies without a word, it was the entry that killed it."""
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(200)
        s.connect(BOX)
        s.sendall(json.dumps({k: job[k] for k in ('lang', 'source')}).encode()[:-1] + b', "tests": ' + tests + b'}\n')
        raw = b''
        while not raw.endswith(b'\n'):
            x = s.recv(65536)
            if not x or len(raw) > 1 << 20:
                break
            raw += x
    try:
        return json.loads(raw)
    except ValueError:
        return {'passed': 0, 'why': 'memory', 'detail': '编译或运行时把箱子撑爆了'}


def one():
    """Judge one entry. False: there was none."""
    job = call('next', {'v': 2})
    if not job:
        return False
    try:
        tests = tests_of(job['contest'])
        r = box(job, tests)
    except OSError as e:
        # The box itself is out of order. Say nothing: after five minutes it is given out again.
        log('box', e)
        raise
    log(job['lang'], r.get('why') or 'passed', r.get('fuel', ''))
    for wait in (0, 2, 5, 15, 30):
        time.sleep(wait)
        try:
            call('done', {'id': job['id'], **r})
            break
        except (OSError, ValueError) as e:
            log('done', e)
    return True


async def worker(bell):
    global BUSY
    while True:
        bell.clear()
        try:
            more = True
            while more and not going:
                BUSY += 1
                try:
                    more = await asyncio.to_thread(one)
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
                async for _ in ws:
                    for b in bells:
                        b.set()
        except (OSError, asyncio.TimeoutError, websockets.WebSocketException) as e:
            log('live', type(e).__name__, e)
        await asyncio.sleep(wait)
        wait = min(wait * 2, 60)


async def main():
    bells, play = [asyncio.Event() for _ in range(AT_ONCE)], asyncio.Event()
    await asyncio.gather(listen([*bells, play]), games.main(call, log, URL, HEAD, play, about(), change), *(worker(b) for b in bells))


if __name__ == '__main__':
    asyncio.run(main())
