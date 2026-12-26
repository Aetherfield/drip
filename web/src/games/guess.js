// 猜数字：最简单的样子。没写页面，用的是 Drip 自带的聊天框。
const secret = 1 + Math.floor(Math.random() * 1000);

function onOpen(p) { tell(p, `我想了个 1 到 1000 的数，第一个猜中的拿走 ${pot} 雨额`); }
function onAct(p, d) {
  const n = Number(d);
  if (!Number.isInteger(n)) return tell(p, '发个整数');
  if (n !== secret) return tell(p, n < secret ? '小了' : '大了');
  say(`${p.name} 猜中了，是 ${secret}`);
  pay(p, pot);
  end();
}
