"""The games of this machine (游戏). Each has a box (game.py), a line to its players, and a file: /var/lib/drip-judge/<id>.db.

Everything that happens is written down before the game hears of it, and now and then its whole memory. After a restart the
last memory is put back and what came since is told again, which makes the same game, so nobody notices. Payments are
numbered by the game itself: told twice they are paid once.
"""
import asyncio, json, os, sqlite3, time, urllib.error
import websockets

SOCK = '/run/drip-judge/game.sock'
DIR = os.environ.get('STATE_DIRECTORY', '/var/lib/drip-judge')
VERSION = os.path.basename(os.path.dirname(os.path.realpath(__file__)))
ROOM = max(2, min(6, 2 * (os.cpu_count() or 1)))
SAVE_EVERY = 60
FORGET = 7 * 86400


class Broken(Exception):
    """The box died, or said nothing for too long."""


class Game:
    def __init__(self, g, call, log, url, head):
        self.g, self.id, self.call, self.url, self.head = g, g['id'], call, url, head
        self.log = lambda *a: log(self.id[:8], *a)
        self.q, self.ws, self.online, self.wrong = asyncio.Queue(), None, {}, None
        self.over = self.why = self.detail = None
        self.reader = self.writer = None
        self.dirty, self.saved, self.stuck, self.now = 0, time.time(), 0, 0
        self.told = None  # up to which event the players have heard the answer
        self.bell = asyncio.Event()

    # ---------- the file ----------
    def open(self):
        os.makedirs(DIR, exist_ok=True)
        self.db = d = sqlite3.connect(f'{DIR}/{self.id}.db', isolation_level=None)
        d.execute('pragma journal_mode=wal')
        d.execute('pragma synchronous=normal')
        d.executescript('''create table if not exists events (n integer primary key, t integer not null, e text not null);
            create table if not exists save (one integer primary key check (one = 1), n integer not null, ticks integer not null, mem text not null);
            create table if not exists pays (n integer primary key, seat integer not null, amount integer not null, told integer not null default 0);
            create table if not exists engine (one integer primary key check (one = 1), v text not null);''')
        d.execute('insert or ignore into engine values (1, ?)', (VERSION,))
        self.engine = d.execute('select v from engine').fetchone()[0]
        os.chmod(f'{DIR}/{self.id}.db', 0o600)

    def firmly(self, sql, rows):
        """On the disk before anybody else hears of it."""
        self.db.execute('pragma synchronous=full')
        self.db.execute('begin')
        self.db.executemany(sql, rows)
        self.db.execute('commit')
        self.db.execute('pragma synchronous=normal')

    # ---------- the box ----------
    async def ask(self, m):
        try:
            self.writer.write(json.dumps(m, ensure_ascii=False).encode() + b'\n')
            await self.writer.drain()
            raw = await asyncio.wait_for(self.reader.readline(), 40)
            if not raw:
                raise Broken('the box is gone')
            return json.loads(raw)
        except (OSError, ValueError, asyncio.TimeoutError) as e:
            raise Broken(f'{type(e).__name__} {e}')

    async def boot(self):
        """Begin, or go on where it was."""
        if self.writer:
            self.writer.close()
        self.reader, self.writer = await asyncio.open_unix_connection(SOCK, limit=120 << 20)
        self.writer.write(json.dumps({'v': self.engine}).encode() + b'\n')
        s = self.db.execute('select n, ticks, mem from save').fetchone()
        rows = self.db.execute('select n, t, e from events where n > ? order by n', (s[0] if s else -1,)).fetchall()
        if s:
            await self.ask({'load': s[2]})
            self.ticks = bool(s[1])
        else:
            if not rows or rows[0][0] != 0:
                self.db.execute('insert into events values (0, ?, ?)', (int(time.time() * 1000), '["start"]'))
                rows = [self.db.execute('select n, t, e from events where n = 0').fetchone()]
            self.now = rows[0][1]
            r = await self.ask({'code': self.g['source'], 'seed': self.g['seed'], 'pot': self.g['pot'], 't': rows[0][1]})
            if 'bad' in r:
                self.over, self.why, self.detail = True, 'code', r['bad']
                return
            self.ticks = 'onTick' in self.g['source']
            self.note(r)
            rows = rows[1:]
        self.n = s[0] if s else 0
        for n, t, e in rows:
            self.n, self.now = n, t
            r = await self.ask({'e': json.loads(e), 't': t})
            self.note(r)
            # The box died over this one: nobody has heard it yet.
            if self.told is not None and n > self.told and r.get('o'):
                await self.say({'o': r['o']})
        self.told = self.n
        if rows:
            self.log('back where it was,', len(rows), 'events later')

    def note(self, r):
        """What must not be lost of an answer."""
        if r.get('p'):
            self.firmly('insert or ignore into pays (n, seat, amount) values (?, ?, ?)', r['p'])
            self.bell.set()
        if r.get('x'):
            self.wrong = r['x']
        if r.get('e'):
            self.over = True

    async def event(self, e):
        self.now = max(self.now, int(time.time() * 1000))
        self.n += 1
        self.db.execute('insert into events values (?, ?, ?)', (self.n, self.now, json.dumps(e, ensure_ascii=False)))
        self.dirty += 1
        r = await self.ask({'e': e, 't': self.now})
        self.note(r)
        m = {}
        if r.get('o'):
            m['o'] = r['o']
        if r.get('p'):
            m['pot'] = r['pot']
        if m:
            await self.say(m)
        self.told = self.n
        if 'undone' not in r:
            self.stuck = 0
            return
        why = r['undone']
        self.wrong = f'{e[0]}: ' + {'time': '跑太久了，这一步撤销了', 'memory': '内存不够了，这一步撤销了'}.get(why, '崩了，这一步撤销了')
        self.stuck += 1
        if e[0] == 'act':
            await self.event(['boom', e[1], e[2], why])
        elif e[0] == 'end':
            self.over = True
        elif self.stuck >= 30:
            self.over, self.why, self.detail = True, 'broke', self.wrong

    async def save(self):
        r = await self.ask({'save': 1})
        self.firmly('insert or replace into save values (1, ?, ?, ?)', [(self.n, int(self.ticks), r['mem'])])
        self.dirty, self.saved = 0, time.time()

    # ---------- the players ----------
    async def say(self, m):
        if self.ws:
            try:
                await self.ws.send(json.dumps(m, ensure_ascii=False))
            except (OSError, websockets.WebSocketException):
                pass

    async def line(self):
        wait = 1
        while True:
            try:
                async with websockets.connect(f'{self.url.replace("http", "ws", 1)}/api/games/live?k={self.g["ticket"]}', user_agent_header=self.head['User-Agent'], ping_interval=20, ping_timeout=20, max_size=1 << 20) as ws:
                    self.ws, wait = ws, 1
                    async for raw in ws:
                        m = json.loads(raw)
                        if self.q.qsize() < 2000:
                            self.q.put_nowait(m)
            except (OSError, ValueError, asyncio.TimeoutError, websockets.WebSocketException) as e:
                self.log('line', type(e).__name__, e)
            self.ws = None
            await asyncio.sleep(wait)
            wait = min(wait * 2, 30)

    async def heard(self, m):
        if 'act' in m:
            seat, d = m['act']
            if seat in self.online:
                await self.event(['act', seat, d])
        elif 'open' in m:
            seat, name = m['open']
            self.online[seat] = name
            await self.event(['open', seat, name])
            await self.say({'pot': self.left()})
        elif 'close' in m:
            if self.online.pop(m['close'], None) is not None:
                await self.event(['close', m['close']])
        elif 'here' in m:
            # The line was new: whoever left or came meanwhile.
            here = dict((s, name) for s, name in m['here'])
            for s in [s for s in self.online if s not in here]:
                self.online.pop(s)
                await self.event(['close', s])
            for s, name in here.items():
                self.online[s] = name
                await self.event(['open', s, name])

    def left(self):
        return self.g['pot'] - (self.db.execute('select coalesce(sum(amount), 0) from pays').fetchone()[0])

    # ---------- the money ----------
    async def pay(self, until_done=False):
        """Tell Drip what the game gave away, until it has heard. Only what Drip says is paid is paid."""
        wait = 1
        while True:
            rows = self.db.execute('select n, seat, amount from pays where told = 0 order by n limit 200').fetchall()
            if not rows:
                if until_done:
                    return
                self.bell.clear()
                await self.bell.wait()
                continue
            try:
                r = await asyncio.to_thread(self.call, 'pay', {'id': self.id, 'pays': [{'n': n, 'seat': s, 'amount': a} for n, s, a in rows]})
            except (OSError, ValueError) as e:
                if isinstance(e, urllib.error.HTTPError) and e.code == 404:
                    r = {'paid': []}
                else:
                    self.log('pay', e)
                    await asyncio.sleep(wait)
                    wait = min(wait * 2, 30)
                    continue
            wait, done = 1, {p['n'] for p in r['paid']}
            self.firmly('update pays set told = ? where n = ?', [(1 if n in done else 2, n) for n, _, _ in rows])
            if r['paid']:
                await self.say({'paid': [[p['seat'], p['amount']] for p in r['paid']], 'left': r['left']})

    async def tick(self):
        """Once a second, however long the ones before took; those that were missed are not made up for."""
        while True:
            await asyncio.sleep(1 - time.time() % 1)
            if self.ticks and self.q.qsize() < 200:
                self.q.put_nowait('tick')

    async def run(self):
        self.open()
        # Who was there when we went away. The line will say who still is.
        for (e,) in self.db.execute('''select e from events where e like '["open"%' or e like '["close"%' order by n'''):
            e = json.loads(e)
            self.online.pop(e[1], None) if e[0] == 'close' else self.online.__setitem__(e[1], e[2])
        jobs, falls = [], 0
        try:
            while not self.over:
                try:
                    await self.boot()
                    if self.over:
                        break
                    if self.wrong is None and falls:
                        self.wrong = '箱子重启过一次，游戏接着跑了'
                    if not jobs:
                        jobs = [asyncio.create_task(x) for x in (self.line(), self.pay(), self.tick())]
                    while not self.over:
                        if time.time() * 1000 >= self.g['until']:
                            await self.event(['end'])
                            self.over = True
                            break
                        try:
                            m = await asyncio.wait_for(self.q.get(), min(5, max(0.05, self.g['until'] / 1000 - time.time())))
                        except asyncio.TimeoutError:
                            m = None
                        if m == 'tick':
                            await self.event(['tick'])
                        elif m:
                            await self.heard(m)
                        if self.dirty and (time.time() - self.saved > SAVE_EVERY or self.dirty > 2000) and not self.over:
                            await self.save()
                        if falls and time.time() - fell > 300:
                            falls = 0
                except (Broken, OSError) as e:
                    self.log('box', e)
                    falls, fell = falls + 1, time.time()
                    if falls > 4:
                        self.over, self.why, self.detail = True, 'broke', '程序的箱子反复出问题，接不下去了'
                    await asyncio.sleep(falls)
            for j in jobs[1:]:
                j.cancel()
            await self.pay(until_done=True)
            wait = 1
            while True:
                try:
                    await asyncio.to_thread(self.call, 'over', {'id': self.id, 'why': self.why, 'detail': self.detail})
                    break
                except (OSError, ValueError) as e:
                    self.log('over', e)
                    await asyncio.sleep(wait)
                    wait = min(wait * 2, 60)
            await self.say({'over': True})
            await asyncio.sleep(1)
            self.log('over', self.why or '')
        finally:
            for j in jobs:
                j.cancel()
            if self.writer:
                self.writer.close()
            self.db.close()


async def main(call, log, url, head, bell, about, change):
    """Ask what there is to run, run it, and say that we are here."""
    games = {}
    for f in os.listdir(DIR) if os.path.isdir(DIR) else []:
        if time.time() - os.path.getmtime(f'{DIR}/{f}') > FORGET:
            os.remove(f'{DIR}/{f}')
    while True:
        bell.clear()
        for id, (g, task) in list(games.items()):
            if task.done():
                if task.exception():
                    log('game', id[:8], repr(task.exception()))
                games.pop(id)
        try:
            wrong = {id: g.wrong for id, (g, _) in games.items() if g.wrong}
            r = await asyncio.to_thread(call, 'games', {'running': list(games), 'room': ROOM - len(games), 'wrong': wrong, 'about': about})
            await change(r.get('want'))
            for id in wrong:
                games[id][0].wrong = None
            for id in r['stop']:
                if id in games and not games[id][0].over:
                    log('game', id[:8], 'called off')
                    await games[id][0].say({'over': True})
                    games.pop(id)[1].cancel()
            for g in r['games']:
                if g['id'] not in games:
                    log('game', g['id'][:8], g['code'])
                    x = Game(g, call, log, url, head)
                    games[g['id']] = (x, asyncio.create_task(x.run()))
        except urllib.error.HTTPError as e:
            log('games', e.code)
        except (OSError, ValueError) as e:
            log('games', e)
        try:
            await asyncio.wait_for(bell.wait(), 25)
        except asyncio.TimeoutError:
            pass
