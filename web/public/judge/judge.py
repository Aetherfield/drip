"""The judge machine of Drip. Waits for word over a WebSocket, fetches entries, has each judged in a box (box.py) and sends
back how it did. It only ever calls out: nothing listens on the network here."""
import asyncio, json, os, socket, time, urllib.error, urllib.request
import websockets

URL = os.environ.get('DRIP_URL', 'https://drip.abnt.it')
KEY = open(os.environ.get('DRIP_KEY', '/etc/drip-judge/key')).read().strip()
BOX = '/run/drip-judge/box.sock'
AT_ONCE = max(1, min(2, os.cpu_count() or 1))
HEAD = {'Authorization': 'Bearer ' + KEY, 'User-Agent': 'drip-judge/1', 'Content-Type': 'application/json'}


def log(*a):
    print(*a, flush=True)


def call(path, body):
    r = urllib.request.Request(URL + '/api/judge/' + path, json.dumps(body).encode(), HEAD, method='POST')
    with urllib.request.urlopen(r, timeout=30) as a:
        raw = a.read()
        return json.loads(raw) if raw else None


def box(job):
    """One connection is one box. If it dies without a word, it was the entry that killed it."""
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(200)
        s.connect(BOX)
        s.sendall(json.dumps({k: job[k] for k in ('lang', 'source', 'tests')}).encode() + b'\n')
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
    job = call('next', {})
    if not job:
        return False
    try:
        r = box(job)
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
    while True:
        bell.clear()
        try:
            while await asyncio.to_thread(one):
                pass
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
    bells = [asyncio.Event() for _ in range(AT_ONCE)]
    await asyncio.gather(listen(bells), *(worker(b) for b in bells))


if __name__ == '__main__':
    asyncio.run(main())
