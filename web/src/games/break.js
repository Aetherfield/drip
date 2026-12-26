// 弄炸我的代码：下面这个函数，谁先让它报错或者死循环，奖池归谁。
// 记得打开「代码公开」，不然没人知道要炸什么。

// 把 "1h30m" 变成秒。"1h~2h" 这样的只算后一段，没写单位的当秒
function seconds(text) {
  const unit = { h: 3600, m: 60, s: 1 };
  let sum = 0, at = 0;
  while (at < text.length) {
    if (text[at] === '~') { sum = 0; at = text.indexOf('~', at); continue; }
    let n = 0;
    while (text[at] >= '0' && text[at] <= '9') n = n * 10 + Number(text[at++]);
    sum += n * (unit[(text[at] ?? 's').toLowerCase()] ?? 0);
    at++;
  }
  return sum;
}

const EACH = 5; // 每人最多试几次
const tried = [];
const code = seconds.toString();

function onJoin(p) { p.left = EACH; }
function onOpen(p) { tell(p, { code, left: p.left, tried }); }

function note(p, text, got, won) {
  tried.unshift({ who: p.name, text, got, won });
  tried.length = Math.min(tried.length, 30);
  say({ tried });
}
function win(p, text, why) {
  note(p, text, why, true);
  pay(p, pot);
  end();
}
function onAct(p, d) {
  if (typeof d !== 'string' || d.length > 200) return;
  if (p.left <= 0) return tell(p, { left: 0 });
  p.left--;
  let got;
  try { got = seconds(d); } catch (e) { return win(p, d, `报错了：${e.message}`); }
  note(p, d, String(got), false);
  tell(p, { left: p.left });
}
// 跑太久的那一步会被撤销，然后来到这里
function onBoom(p, d) { win(p, d, '死循环了'); }
