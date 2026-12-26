// Drip 红包页给「判定器自己的页面」用的 hb，写法跟 lafish 红包站的 SDK 一样（kit/page/hb.d.ts）。
// 页面放在自己的网站上时：<script src="https://drip.abnt.it/sdk/v1.js"></script>
// Calls go out as { hb: n, call, args } and come back as { hb: n, value }; what changes comes as { on, value }.
(() => {
  if (window.hb) return;
  let n = 0, start; const wait = new Map(), subs = {}, had = {}, first = new Promise((ok) => (start = ok)), alone = parent === window;
  const no = (code, text) => Object.assign(new Error(text), { code });
  const call = (name, ...args) => alone ? Promise.reject(no('not_embedded', '要在红包页里打开')) : new Promise((ok) => { wait.set(++n, ok); parent.postMessage({ hb: n, call: name, args }, '*'); });
  addEventListener('message', (e) => {
    if (alone || e.source !== parent || !e.data) return;
    const d = e.data;
    if (d.hb && wait.has(d.hb)) { wait.get(d.hb)(d.value); wait.delete(d.hb); }
    if (d.on === 'start') { Object.assign(had, d.value); start(); }
    else if (d.on) { had[d.on] = d.value; for (const f of subs[d.on] || []) try { f(d.value); } catch (x) { console.error(x); } }
  });
  const ready = () => (alone ? Promise.reject(no('not_embedded', '要在红包页里打开')) : first), get = (k) => () => ready().then(() => had[k] ?? null);
  window.hb = Object.freeze({
    version: 1, ready: () => ready().then(() => ({ hongbao: had.hongbao, viewer: had.viewer, theme: had.theme, param: had.param ?? null })),
    view: get('view'), me: get('me'), myView: get('myView'), mine: () => call('mine'), now: () => Date.now(),
    on: (k, f) => { (subs[k] ||= new Set()).add(f); return () => subs[k].delete(f); },
    submit: (s) => call('submit', String(s)), fill: (s) => call('fill', String(s)), login: () => call('login'),
    share: async (o) => { const s = o?.text; if (s !== undefined && (typeof s !== 'string' || [...s].length > 60 || /[\r\n]/.test(s))) throw new TypeError('text 要是一行字，最多 60 个'); return call('share', s ?? null); },
    identity: async (o) => { const s = o?.nonce; if (s !== undefined && (typeof s !== 'string' || !/^[A-Za-z0-9\-_.~]{8,128}$/.test(s))) throw new TypeError('nonce 要是 8 到 128 个字母、数字或 -_.~'); return call('identity', s ?? null); },
  });
  if (alone) return;
  const tall = () => parent.postMessage({ height: Math.ceil(document.documentElement.getBoundingClientRect().height) }, '*');
  const watch = () => { new ResizeObserver(tall).observe(document.documentElement); tall(); };
  document.readyState === 'loading' ? addEventListener('DOMContentLoaded', watch) : watch();
  parent.postMessage({ hb: 0, call: 'start', args: [] }, '*');
})();
