"""用 Python 写的判定器. Runs somebody's judge.py beside lafish's runtime (box.mjs), which stays what asks, tells the time, draws
the random numbers and holds the network: this only carries things to and fro, one line of JSON each. python3 box.py <in> <out>."""
import json, os, sys

IN, OUT = os.fdopen(int(sys.argv[1]), 'rb'), int(sys.argv[2])


def say(x):
    raw = (json.dumps(x, ensure_ascii=True, allow_nan=False) + '\n').encode()
    while raw:
        raw = raw[os.write(OUT, raw):]


def ask(x):
    say(x)
    line = IN.readline()
    if not line:
        os._exit(0)
    r = json.loads(line)
    if 'error' in r:
        raise RuntimeError(r['error'])
    return wrap(r.get('value'))


class D(dict):
    """A dict whose keys can be written with a dot too: s.user.id."""
    __slots__ = ()

    def __getattr__(self, k):
        try:
            return self[k]
        except KeyError:
            raise AttributeError(k) from None


def wrap(x):
    return D((k, wrap(v)) for k, v in x.items()) if isinstance(x, dict) else [wrap(v) for v in x] if isinstance(x, list) else x


class Group:
    def __init__(self, name):
        self._ = name

    def __getattr__(self, f):
        if f.startswith('_'):
            raise AttributeError(f)
        return lambda *a, **k: ask({'tool': [self._, f, [*a, k] if k else list(a)]})


class Tools:
    random, userRandom, money, code, text, time = (Group(x) for x in ('random', 'userRandom', 'money', 'code', 'text', 'time'))


class Answer:
    def __init__(self, r):
        self.status, self.headers, self.text = r['status'], r['headers'], r['text']
        self.ok = 200 <= self.status < 300

    def json(self):
        return wrap(json.loads(self.text))


def fetch(url, method=None, headers=None, body=None, json=None):
    """Raises when there is no answer, as in JavaScript. GET, or POST if there is something to send."""
    head = dict(headers or {})
    if json is not None:
        body = _json.dumps(json, ensure_ascii=False)
        head.setdefault('content-type', 'application/json')
    return Answer(ask({'fetch': {'url': url, 'method': method or ('GET' if body is None else 'POST'), 'headers': head, 'body': body}}))


_json = json


class Log:
    """print() goes where console.log goes."""
    def __init__(self):
        self.part, self.on = '', False

    def write(self, s):
        *whole, self.part = (self.part + str(s)).split('\n')
        for x in whole:
            if self.on:
                say({'log': x[:2000]})
        return len(s)

    def flush(self):
        pass


def told(e):
    """The last line of theirs, and what went wrong."""
    at, n = e.__traceback__, None
    while at:
        if at.tb_frame.f_code.co_filename == 'judge.py':
            n = at.tb_lineno
        at = at.tb_next
    if isinstance(e, SyntaxError) and e.filename == 'judge.py':
        return f'第 {e.lineno} 行 {type(e).__name__}: {e.msg}'
    return (f'第 {n} 行 ' if n else '') + f'{type(e).__name__}: {e}'


log = sys.stdout = Log()
code = {'__name__': 'judge', 'fetch': fetch}
import random, time
NAMES, FUNCS, now = ('meta', 'params', 'network', 'hongbao', 'drip'), ('judge', 'check', 'setup', 'explain'), [0]
time.time, time.time_ns = lambda: now[0] / 1000, lambda: now[0] * 1000000
try:
    with open('judge.py', encoding='utf-8') as f:
        exec(compile(f.read(), 'judge.py', 'exec'), code)
    about, bad = {}, []
    for k in NAMES:
        try:
            about[k] = json.loads(json.dumps(code.get(k), allow_nan=False))
        except (TypeError, ValueError):
            bad.append(k)
    if bad:
        raise TypeError('、'.join(bad) + ' 转不成 JSON')
    say({**about, **{k: callable(code.get(k)) for k in FUNCS}})
except BaseException as e:
    say({'error': told(e)})

for line in IN:
    q = json.loads(line)
    now[0], log.on, log.part = q['now'], True, ''
    random.seed(q['seed'])
    try:
        r = code[q['call']](*[wrap(a) for a in q['args']], *([Tools] if q['call'] == 'judge' else []))
        try:
            out = {'done': r}
            json.dumps(out, allow_nan=False)
        except (TypeError, ValueError):
            raise TypeError(f"{q['call']} 返回的值转不成 JSON") from None
    except BaseException as e:
        out = {'threw': told(e)[:500]}
    if log.part:
        say({'log': log.part[:2000]})
    log.on = False
    say(out)
