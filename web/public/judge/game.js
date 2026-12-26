// What a game's code finds around it. The same file runs on the judge machine and, for 试玩, in the browser.
(() => {
  const J = JSON, G = globalThis, MOST = 60000, people = new Map(), players = [];
  let out = [], paid = [], said = [], size = 0, over = false, pot = 0, nth = 0, wrong = null, hooks = {}, on;
  const text = (d) => { const s = J.stringify(d === undefined ? null : d); size += s.length; if (size > MOST) throw new RangeError('一次发得太多了，加起来最多 60 KB'); return s; };
  const seat = (p) => { const x = people.get(typeof p === 'number' ? p : p && p.id); if (!x) throw new TypeError('没有这个玩家'); return x.id; };
  const api = {
    /** 发给所有人 */ say(d) { out.push([0, text(d)]); },
    /** 只发给一个人 */ tell(p, d) { out.push([seat(p), text(d)]); },
    /** 从奖池里付雨额。奖池不够就什么都不付，返回 false */
    pay(p, x) {
      const id = seat(p), n = Math.round(Number(x) * 100);
      if (!(n >= 1)) throw new RangeError('最少付 0.01');
      if (n > pot) return false;
      pot -= n; paid.push([++nth, id, n]); return true;
    },
    /** 结束。剩下的退给发的人 */ end() { over = true; },
    players,
  };
  for (const [k, value] of Object.entries(api)) Object.defineProperty(G, k, { value, configurable: true, writable: true });
  Object.defineProperty(G, 'pot', { get: () => pot / 100, configurable: true });
  G.console = { log: (...a) => { if (said.length < 50) said.push(a.map((x) => typeof x === 'string' ? x : J.stringify(x)).join(' ').slice(0, 500)); } };
  const call = (name, ...a) => {
    if (!hooks[name]) return;
    const fail = (e) => { wrong ??= `${name}: ${e && e.message || e}${e && e.stack ? '\n' + e.stack : ''}`.slice(0, 1000); };
    try { const r = hooks[name](...a); if (r && typeof r.then === 'function') r.then(null, fail); } catch (e) { fail(e); }
  };
  const does = {
    /** Before the game's own code: that may throw dice at once. */
    seed(money, seed) {
      pot = money;
      // sfc32. Everybody can work out the dice again once the seed is out.
      let [a, b, c, d] = seed;
      on = () => { a |= 0; b |= 0; c |= 0; d |= 0; const t = (a + b | 0) + d | 0; d = d + 1 | 0; a = b ^ b >>> 9; b = c + (c << 3) | 0; c = (c << 21 | c >>> 11) + t | 0; return (t >>> 0) / 4294967296; };
      for (let i = 0; i < 12; i++) on();
      Math.random = on;
    },
    start() { call('onStart'); },
    open(id, name) {
      let p = people.get(id);
      if (!p) { p = { id, name, online: true }; people.set(id, p); players.push(p); call('onJoin', p); }
      p.online = true; call('onOpen', p);
    },
    close(id) { const p = people.get(id); if (p && p.online) { p.online = false; call('onLeave', p); } },
    act(id, d) { const p = people.get(id); if (p) call('onAct', p, d); },
    boom(id, d, why) { const p = people.get(id); if (p) call('onBoom', p, d, why); },
    tick() { call('onTick'); },
    end() { call('onEnd'); over = true; },
  };
  G.__hooks = (h) => { hooks = h; delete G.__hooks; };
  G.__game = (s) => {
    const [k, ...a] = J.parse(s);
    does[k](...a);
  };
  G.__take = () => {
    const r = { o: out, p: paid, e: over, pot, l: said, x: wrong };
    out = []; paid = []; said = []; size = 0; wrong = null;
    return J.stringify(r);
  };
})();
