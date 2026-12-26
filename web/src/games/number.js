// 读数淘汰：每轮每人头上一个数，时间到最小的出局，最后一个人拿走奖池。
// 道具：重掷两次，跟别人交换一次。
const NEED = 3, WAIT = 20, ROUND = 12; // 至少几个人开、凑齐后等几秒、一轮几秒

let round = 0, left = 0, alive = [];
const roll = () => 1 + Math.floor(Math.random() * 100);
const show = (note) => say({
  round, left, note, pot,
  waiting: round ? 0 : Math.max(0, NEED - players.length),
  all: players.map((p) => ({ id: p.id, name: p.name, n: p.n, out: round > 0 && !alive.includes(p), here: p.online, roll: p.roll, swap: p.swap })),
});

function onJoin(p) { p.n = null; p.roll = 2; p.swap = 1; }
function onOpen(p) {
  if (!round && players.length >= NEED && !left) left = WAIT;
  show();
}
function onLeave() { show(); }

function start() {
  alive = players.filter((p) => p.online);
  if (alive.length < 2) { left = 0; return; } // 人又走了，接着等
  next('开始！');
}
function next(note) {
  round++; left = ROUND;
  for (const p of alive) p.n = roll();
  show(note);
}

function onAct(p, d) {
  if (!alive.includes(p) || left <= 0) return;
  if (d.roll && p.roll > 0) { p.roll--; p.n = roll(); show(`${p.name} 重掷成了 ${p.n}`); }
  const q = alive.find((x) => x.id === d.swap);
  if (q && q !== p && p.swap > 0) { p.swap--; [p.n, q.n] = [q.n, p.n]; show(`${p.name} 跟 ${q.name} 换了数`); }
}

function onTick() {
  if (!left || --left) return;
  if (!round) return start();
  const low = Math.min(...alive.map((p) => p.n)), out = alive.filter((p) => p.n === low);
  if (out.length === alive.length) return next('全都一样，重来一轮');
  alive = alive.filter((p) => !out.includes(p));
  const said = `${out.map((p) => p.name).join('、')} 的 ${low} 最小，出局`;
  if (alive.length > 1) return next(said);
  finish(said);
}
function finish(said) {
  const [p] = alive;
  pay(p, pot);
  show(`${said}。${p.name} 赢了！`);
  end();
}
// 时间到了还没分出来：还活着的平分
function onEnd() {
  if (!round) return;
  const each = Math.floor(pot * 100 / alive.length) / 100;
  if (each >= 0.01) for (const p of alive) pay(p, each);
}
