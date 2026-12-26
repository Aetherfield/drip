"""Honest and nasty games, run through the engine: python judge/try_game.py [web/public/judge]. Needs wasmtime."""
import os, sys, time
D = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../web/public/judge')
sys.path.insert(0, D)
import game, wasmtime as W
C = '/tmp/game.cwasm'
open(C, 'wb').write(W.Module.from_file(game.engine(W), D + '/game.wasm').serialize())
SEED, T = [1, 2, 3, 4], 1_766_700_000_000
n = 0
def ok(name, good, *say):
    global n
    n += not good
    print('ok ' if good else 'BAD', name, *(say if not good else ()), flush=True)
def new(code, pot=500):
    g = game.Game(C); return g, g.begin(code, SEED, pot, T)

g, r = new('let n=0; const hp=new Map(); const onJoin=p=>{hp.set(p,3);p.gold=1;say({joined:p.name})}; function onAct(p,d){n++;p.gold+=d;tell(p,[n,p.gold,hp.get(p),Math.random(),Date.now()]); if(d==9)pay(p,1.5)} function onTick(){n+=100}')
ok('starts', r['o'] == [] and r['pot'] == 500, r)
r = g.event(['open', 7, '小明"\n\u2028'], T + 1); ok('joins, says', r['o'] == [[0, '{"joined":"小明\\"\\n\u2028"}']], r)
a = g.event(['act', 7, 2], T + 2); saved = g.save(); b = g.event(['act', 7, 9], T + 3)
ok('pays', b['p'] == [[1, 7, 150]] and b['pot'] == 350, b)
h = game.Game(C); h.load(saved); ok('a saved game goes on, to the byte', h.event(['act', 7, 9], T + 3) == b and h.save() == g.save(), len(saved))
print('   saved game', len(saved) // 1024, 'KB')
g, r = new('function onAct(p,d){ pay(p, d) ? 0 : tell(p,"empty") } function onEnd(){ for(const p of players) pay(p,0.01) }', 100); g.event(['open', 1, 'a'], T)
ok('never pays more than there is', g.event(['act', 1, 1.01], T)['p'] == [] and g.event(['act', 1, 1], T)['p'] == [[1, 1, 100]] and g.event(['act', 1, 1], T)['p'] == [])
ok('says what was wrong', '0.01' in g.event(['act', 1, -5], T)['x'] and '0.01' in g.event(['act', 1, 'NaN'], T)['x'] and '0.01' in g.event(['act', 1, {'a': 1}], T)['x'])
ok('nobody in seat 9 is nothing', g.event(['act', 9, 1], T)['x'] is None)
r = g.event(['end'], T); ok('ends', r['e'] is True, r)
g, r = new('let k=0,junk=[]; function onAct(p,d){ k++; if(d=="loop")for(;;); if(d=="mem")for(;;)junk.push(new Array(1e5).fill(k)); if(d=="deep")return onAct(p,d); if(d=="big")say("x".repeat(70000)); if(d=="re")/^(a+)+$/.test("a".repeat(40)+"b"); if(d=="throw")throw new Error("no"); if(d=="job")(async()=>{for(;;)await 0})(); if(d=="hit")__hooks; tell(p,k) } function onBoom(p,d,w){tell(p,["boom",d,w,k])}'); g.event(['open', 1, 'a'], T)
for d, why in (('loop', 'time'), ('re', 'time'), ('job', 'time')):
    t = time.time(); r = g.event(['act', 1, d], T); ok(f'{d}: undone in {time.time() - t:.2f}s', r.get('undone') == why, r)
r = g.event(['boom', 1, 'loop', 'time'], T); ok('is told, and k is as before', r['o'] == [[1, '["boom","loop","time",0]']], r)
r = g.event(['act', 1, 'mem'], T); ok('all the memory', r.get('undone') in ('memory', 'time') or (r.get('x') and 'memory' in r['x']), r)
r = g.event(['act', 1, 'deep'], T); ok('deep', 'stack' in (r.get('x') or ''), r)
r = g.event(['act', 1, 'big'], T); ok('too much said', '60 KB' in r['x'], r)
r = g.event(['act', 1, 'throw'], T); ok('threw', r['x'].startswith('onAct: no'), r)
r = g.event(['act', 1, 'x'], T); ok('and still goes on', len(r['o']) == 1 and r['x'] is None, r)
ok('syntax', 'SyntaxError' in new('function(')[1]['bad']); ok('throws at once', 'bad' in new('null.x')[1]); ok('endless at once', 'bad' in new('for(;;);')[1])
ok('no way out', new('function onStart(){ say([typeof std, typeof os, typeof fetch, typeof require, typeof process]) }')[1]['o'][0][1] == '["undefined","undefined","undefined","undefined","undefined"]')
top = lambda seed: game.Game(C).begin('const a=Math.random(); function onStart(){ say([a,Math.random(),pot]) }', seed, 500, T)['o']
ok('dice thrown before onStart depend on the seed too', len({str(top([i, 2, 3, 4])) for i in range(20)}) == 20 and top(SEED) == top(SEED) and top(SEED)[0][1].endswith(',5]'), top(SEED))
g, r = new('let s=0;function onTick(){for(let i=0;i<20000;i++)s+=Math.random()}'); t = time.time()
for i in range(200): g.event(['tick'], T + i * 1000)
print(f'   a tick of 20,000 dice: {(time.time() - t) * 5:.1f} ms'); sys.exit(bool(n))
