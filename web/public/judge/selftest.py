"""Whether the boxes of this machine do as they should: honest entries, an endless one, a nosy one, and a game."""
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
