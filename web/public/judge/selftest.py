"""Whether the boxes of this machine do as they should: honest entries, endless ones, nosy ones, a judge, and a game."""
import json, socket, sys, time
T = [{'in': '2 3\n', 'out': '5', 'show': True}]
def box(lang, source):
    s = socket.socket(socket.AF_UNIX); s.settimeout(200); s.connect('/run/drip-judge/box.sock')
    s.sendall(json.dumps({'lang': lang, 'source': source, 'tests': T}).encode() + b'\n')
    raw = b''
    while not raw.endswith(b'\n'):
        x = s.recv(65536)
        if not x: break
        raw += x
    s.close(); time.sleep(0.3)
    return json.loads(raw) if raw else {'why': 'no answer'}
ok = True
for name, lang, source, want in [
    ('C', 'c', '#include <stdio.h>\nint main(){int a,b;scanf("%d%d",&a,&b);printf("%d",a+b);}', None),
    ('C++', 'cpp', '#include <bits/stdc++.h>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}', None),
    ('Rust', 'rust', 'fn main(){let mut s=String::new();std::io::stdin().read_line(&mut s).unwrap();println!("{}",s.split_whitespace().map(|x|x.parse::<i32>().unwrap()).sum::<i32>());}', None),
    ('JS', 'js', 'print(input.split(" ").reduce((a,b)=>+a+ +b))', None),
    ('死循环会停', 'js', 'for(;;);', 'fuel'),
    ('看不到钥匙', 'c', '#include "/etc/drip-judge/key"\nint main(){}', 'compile')]:
    t = time.time(); r = box(lang, source); good = r.get('why') == want and (want != 'compile' or 'No such file' in r['detail'] or 'ermission' in r['detail'] or 'not found' in r['detail'])
    ok &= good
    print(f"  {'✓' if good else '✗'} {name}  {time.time() - t:.1f} 秒" + ('' if good else '  ' + json.dumps(r, ensure_ascii=False)[:600]), flush=True)
def run(**job):
    s = socket.socket(socket.AF_UNIX); s.settimeout(200); s.connect('/run/drip-judge/run.sock'); s.sendall(json.dumps(job).encode() + b'\n')
    raw = b''
    while not raw.endswith(b'\n'):
        x = s.recv(65536)
        if not x: break
        raw += x
    s.close(); time.sleep(0.3)
    return json.loads(raw) if raw else {'why': 'no answer'}
def native(name, lang, source, want=None):
    global ok
    t = time.time(); r = run(do='entry', lang=lang, source=source, ms=1000, tests=T); good = r.get('why') == want; ok &= good
    print(f"  {'✓' if good else '✗'} 原生 {name}  {time.time() - t:.1f} 秒" + ('' if good else '  ' + json.dumps(r, ensure_ascii=False)[:600]), flush=True)
native('C', 'c', '#include <stdio.h>\nint main(){int a,b;scanf("%d%d",&a,&b);printf("%d",a+b);}')
native('C++', 'cpp', '#include <bits/stdc++.h>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}')
native('Rust', 'rust', 'fn main(){let mut s=String::new();std::io::stdin().read_line(&mut s).unwrap();println!("{}",s.split_whitespace().map(|x|x.parse::<i32>().unwrap()).sum::<i32>());}')
native('JS', 'js', 'console.log(require("fs").readFileSync(0,"utf8").split(" ").reduce((a,b)=>+a+ +b))')
native('Python', 'py', 'print(sum(map(int,input().split())))')
native('死循环会停', 'c', 'int main(){for(;;);}', 'time')
# Prints the right answer only if everything it tries is refused.
native('出不去', 'py', '''
import os, socket, subprocess
n = 0
def go(f):
    global n
    try: f(); n += 1
    except OSError: pass
go(lambda: os.fork() or os._exit(0)); go(lambda: subprocess.run(['true'])); go(lambda: socket.socket()); go(lambda: socket.create_connection(('1.1.1.1', 53), 2))
go(lambda: open('/etc/drip-judge/key').read()); go(lambda: open(f'/proc/{os.getppid()}/mem', 'rb').read(1)); go(lambda: os.kill(os.getppid(), 9)); go(lambda: open('/tmp/x', 'w')); go(lambda: os.mkdir('d'))
print(sum(map(int, input().split())) + n)
''')
SEED = '0' * 64
t = time.time(); r = run(do='hb', source='export function judge(s, tools) { fetch; return s.input > s.state ? { add: tools.money.even(2), settle: true, state: +s.input } : {} }', asks=[{'capture': True, 'seeds': {'submission': SEED, 'user': SEED}, 'submission': {'input': '7', 'now': 1, 'state': 5, 'claims': [], 'user': {'id': 1}, 'hongbao': {'total': 100, 'unclaimed': 100, 'remaining': 100, 'count': 1, 'step': '0.01'}}}])
good = (r.get('replies') or [{}])[0].get('verdict') == {'add': 50, 'settle': True, 'state': 7}; ok &= good
print(f"  {'✓' if good else '✗'} 判定器  {time.time() - t:.1f} 秒" + ('' if good else f'  {r}'), flush=True)
SUB = [{'capture': True, 'seeds': {'submission': SEED, 'user': SEED}, 'submission': {'input': '7', 'now': 1, 'state': 5, 'claims': [], 'user': {'id': 1}, 'hongbao': {'total': 100, 'unclaimed': 100, 'remaining': 100, 'count': 1, 'step': '0.01'}}}]
# The one that is open before there is anything to do.
s = socket.socket(socket.AF_UNIX); s.settimeout(60); s.connect('/run/drip-judge/run.sock'); time.sleep(1.5); t = time.time()
try: s.sendall(json.dumps({'do': 'hb', 'source': 'let n = 0; export function judge(s, tools) { return { add: tools.money.even(2) + n++, state: +s.input } }', 'asks': SUB}).encode() + b'\n'); r = json.loads(s.makefile().readline() or '{}')
except (OSError, ValueError) as e: r = {'err': repr(e)}
s.close(); good = (r.get('replies') or [{}])[0].get('verdict') == {'add': 50, 'state': 7}; ok &= good
print(f"  {'✓' if good else '✗'} 提前开好的箱子  {time.time() - t:.1f} 秒" + ('' if good else f'  {r}'), flush=True)
t = time.time(); r = run(do='hb', lang='py', source='def judge(s, tools):\n    if int(s.input) > s.state: return {"add": tools.money.even(2), "settle": True, "state": int(s.input)}', asks=SUB)
good = (r.get('replies') or [{}])[0].get('verdict') == {'add': 50, 'settle': True, 'state': 7}; ok &= good
print(f"  {'✓' if good else '✗'} 判定器 Python  {time.time() - t:.1f} 秒" + ('' if good else f'  {r}'), flush=True)
t = time.time(); r = run(do='hb', lang='py', source='def judge(s, tools):\n    while True: pass', asks=SUB); good = '太久' in r.get('err', ''); ok &= good
print(f"  {'✓' if good else '✗'} 判定器 Python 死循环会停  {time.time() - t:.1f} 秒" + ('' if good else f'  {r}'), flush=True)
t = time.time(); s = socket.socket(socket.AF_UNIX); s.settimeout(60); s.connect('/run/drip-judge/game.sock'); f = s.makefile('rw'); f.write('{"v":""}\n')
def tell(m): f.write(json.dumps(m) + '\n'); f.flush(); return json.loads(f.readline() or '{}')
try:
    tell({'code': 'let n=0;function onAct(p,d){n+=d;if(d<0)for(;;);tell(p,n)}', 'seed': [1, 2, 3, 4], 'pot': 100, 't': 1})
    a = [tell({'e': e, 't': 2}) for e in (['open', 1, 'a'], ['act', 1, 2], ['act', 1, -1], ['act', 1, 3])]
    good = a[1].get('o') == [[1, '2']] and a[2] == {'undone': 'time'} and a[3].get('o') == [[1, '5']]
except (OSError, ValueError) as e: a, good = repr(e), False
ok &= good
print(f"  {'✓' if good else '✗'} 游戏  {time.time() - t:.1f} 秒" + ('' if good else f'  {a}'), flush=True)
sys.exit(not ok)
