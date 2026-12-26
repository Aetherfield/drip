// ==UserScript==
// @name         Drip：能花多少 LDC
// @namespace    https://drip.abnt.it
// @version      1.0.0
// @description  站长用：在 credit.linux.do 上显示余额里有多少是自己的，剩下的要留给大家的雨额。
// @match        https://credit.linux.do/*
// @connect      drip.abnt.it
// @grant        GM_xmlhttpRequest
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @run-at       document-idle
// @noframes
// ==/UserScript==
// The key is typed in and stays in the script manager. It can only read how much must stay; it goes to drip.abnt.it and nowhere else.
(() => {
  'use strict';
  const OWNER = '468346', EVERY = 30_000;
  const cents = (v) => Math.round(Number(v) * 100), ldc = (n) => (n / 100).toFixed(2);

  function ask() {
    const k = prompt('粘贴 Drip 后台「商户」里生成的密钥', '');
    if (k === null) return;
    if (!/^drip_spare_[0-9a-f]{64}$/.test(k.trim())) return alert('这不是用户脚本的密钥，应该以 drip_spare_ 开头');
    GM_setValue('key', k.trim()); look();
  }
  GM_registerMenuCommand('设置密钥', ask);

  const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' });
  root.innerHTML = `<style>
    button { all: unset; position: fixed; z-index: 2147483000; right: 16px; bottom: calc(16px + env(safe-area-inset-bottom)); box-sizing: border-box; min-height: 44px; padding: 7px 18px; border-radius: 22px; display: flex; flex-direction: column; justify-content: center;
      font: 600 16px/1.3 system-ui, sans-serif; font-variant-numeric: tabular-nums; color: #fff; background: #14294a; box-shadow: 0 6px 20px rgba(0, 0, 0, .28); cursor: pointer; }
    button:focus-visible { outline: 3px solid #409cff; outline-offset: 2px; }
    button.short { background: #b3261c; } button.old { opacity: .6; } small { font-size: 12px; font-weight: 500; opacity: .8; }
  </style><button hidden></button>`;
  const pill = root.querySelector('button');
  pill.onclick = () => (GM_getValue('key', '') ? look() : ask());
  function say(main, sub, cls = '') { pill.hidden = false; pill.className = cls; pill.replaceChildren(main, Object.assign(document.createElement('small'), { textContent: sub })); }

  const keep = () => new Promise((ok, no) => GM_xmlhttpRequest({
    method: 'GET', url: 'https://drip.abnt.it/api/spare', headers: { Authorization: `Bearer ${GM_getValue('key', '')}` }, anonymous: true, timeout: 15_000,
    onload: (r) => { if (r.status === 200) { try { ok(JSON.parse(r.responseText)); } catch { no(new Error('drip')); } } else no(new Error(r.status === 401 ? 'key' : 'drip')); },
    onerror: () => no(new Error('drip')), ontimeout: () => no(new Error('drip')),
  }));

  let busy = false;
  async function look() {
    if (busy || document.visibilityState !== 'visible') return;
    busy = true;
    try {
      const res = await fetch('/api/v1/oauth/user-info', { credentials: 'same-origin', cache: 'no-store' });
      const me = res.ok ? (await res.json()).data : null;
      // Somebody else, or not logged in: nothing to say.
      if (!me || String(me.id) !== OWNER) { pill.hidden = true; return; }
      if (!GM_getValue('key', '')) return say('能花多少？', '点一下，填 Drip 密钥');
      const k = await keep(), now = cents(me.available_balance), soon = cents(me.pending_balance);
      const all = [now, soon, cents(k.available), cents(k.total)];
      if (!all.every(Number.isFinite)) throw new Error('drip');
      // Both must hold: enough at hand for what may be withdrawn today, and enough altogether for everybody's 雨额.
      const free = Math.min(now - all[2], now + soon - all[3]);
      free < 0 ? say(`还差 ${ldc(-free)} LDC`, `要留 ${ldc(all[2])}，先别花`, 'short') : say(`能花 ${ldc(free)} LDC`, `余额 ${ldc(now)}，要留 ${ldc(now - free)}`);
    } catch (e) {
      if (e.message === 'key') say('密钥不对', '点油猴菜单里的「设置密钥」', 'short');
      // An old number would be spent by: say that there is none.
      else say('没连上', '点一下再试', 'old');
    } finally { busy = false; }
  }
  document.documentElement.append(host);
  look(); setInterval(look, EVERY); addEventListener('focus', look); document.addEventListener('visibilitychange', look);
})();
