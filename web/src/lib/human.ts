// 人机验证 on the page. They all end the same way: a pass from the server, for this 红包 only (worker/human.ts).
// Loaded only when a 红包 asks for it.
import hashwx from '@cap.js/wasm/browser/hashwx.wasm?url';
import { api, demo } from './api';
import { lang } from './i18n.svelte';

export const NAMES = { cap: 'Cap', turnstile: 'Turnstile', hcaptcha: 'hCaptcha', recaptcha: 'reCAPTCHA', geetest: '极验', prosopo: 'Prosopo' } as const;
export type Human = { kind: keyof typeof NAMES; key: string | null };
/** How far one is. `tap`: it wants something from the person; `open` lays it before them, where it is not on the page already. `p`: 0–1, where the service tells. */
export type State = { at: 'run' | 'tap' | 'ok' | 'bad'; p?: number; open?: () => void };
type Tell = (s: State) => void;
type Pass = { pass: string; expires: number };

const loaded = new Map<string, Promise<void>>();
/** `ready`: a function of this name is what the script calls once it can be used. */
function script(src: string, ready?: string): Promise<void> {
  let p = loaded.get(src);
  if (!p) {
    p = new Promise<void>((ok, no) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; if (src.startsWith('https://js.prosopo.io/')) s.type = 'module'; if (ready) Object.assign(window, { [ready]: ok }); else s.onload = () => ok(); s.onerror = () => { loaded.delete(src); s.remove(); no(new Error('script')); };
      document.head.append(s);
    });
    loaded.set(src, p);
  }
  return p;
}
const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
type Outside = { render: (el: HTMLElement, o: object) => string; remove: (id: string) => void; close?: (id: string) => void; execute: (id: string, o: { async: true }) => Promise<{ response: string }>; ready?: (f: () => void) => void };
const outside = <T = Outside>(name: string) => (window as unknown as Record<string, T>)[name];
/** A place of its own in the box, for one that stands on the page. */
const slab = (box: HTMLElement) => { const el = box.appendChild(document.createElement('div')); el.style.cssText = 'display: flex; justify-content: center; margin-bottom: 12px'; return el; };

async function cap(code: string, tell: Tell): Promise<string> {
  Object.assign(window, { CAP_CUSTOM_HASHWX_URL: hashwx, CAP_SILENT: true, CAP_DISABLE_HAPTICS: true });
  await import('@cap.js/widget');
  // Half the cores: with all of them at it the page itself, and the pointer first of all, starts to stutter.
  const c = new window.Cap({ apiEndpoint: `/api/human/${code}/`, 'data-cap-worker-count': String(Math.max(1, (navigator.hardwareConcurrency || 2) >> 1)) });
  c.addEventListener('progress', (e) => tell({ at: 'run', p: e.detail.progress / 100 }));
  try { return (await c.solve()).token; } finally { c.widget.remove(); }
}
async function turnstile(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  await script('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
  const ts = outside('turnstile'), el = box.appendChild(document.createElement('div'));
  let id = '';
  try {
    return await new Promise<string>((ok, no) => {
      id = ts.render(el, { sitekey: key, theme: dark() ? 'dark' : 'light', language: lang.now === 'zh' ? 'zh-cn' : 'en', appearance: 'interaction-only', size: 'flexible', callback: ok,
        'before-interactive-callback': () => tell({ at: 'tap' }), 'after-interactive-callback': () => tell({ at: 'run' }), 'error-callback': (e: string) => { no(new Error(`turnstile ${e}`)); return true; } });
    });
  } finally { try { ts.remove(id); } catch {} el.remove(); }
}
/** Its frame in our colours. That takes a Pro account; without one it keeps its own. */
function look() {
  const css = getComputedStyle(document.documentElement), hex = (v: string) => {
    const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = css.getPropertyValue(v).trim() || '#000'; return c.fillStyle;
  };
  const d = dark(), card = d ? '#2c2c2e' : '#ffffff', soft = d ? '#3a3a3c' : '#f2f2f7', ink = d ? '#ffffff' : '#000000', red = hex('--red');
  const big = { main: { fill: red, border: red, text: '#ffffff' }, hover: { fill: red, border: red, text: '#ffffff' } };
  const mild = { main: { fill: soft, border: soft, text: ink }, hover: { fill: soft, border: soft, text: ink } };
  return {
    palette: { mode: d ? 'dark' : 'light', primary: { main: red }, warn: { main: red }, text: { heading: ink, body: ink } },
    component: {
      challenge: { main: { fill: card, border: card }, hover: { fill: card } }, modal: { main: { fill: card }, hover: { fill: soft } },
      prompt: { main: { fill: soft, border: soft, text: ink }, report: { fill: soft, border: soft, text: ink } },
      task: { main: { fill: soft }, selected: { badge: red, outline: red } }, button: { main: { fill: card, icon: ink, text: ink }, hover: { fill: soft } },
      breadcrumb: { main: { fill: soft }, active: { fill: red } }, slider: { main: { bar: soft, handle: red }, focus: { handle: red } }, verifyButton: big, skipButton: mild,
    },
  };
}
async function hcaptcha(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  const [{ flushSync, mount, unmount }, { default: Challenge }] = await Promise.all([import('svelte'), import('./Challenge.svelte'), script(`https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off&onload=hcaptchaReady&custom=true&theme=${dark() ? 'dark' : 'light'}&hl=${lang.now === 'zh' ? 'zh-CN' : 'en'}`, 'hcaptchaReady')]);
  const hc = outside('hcaptcha'), el = box.appendChild(document.createElement('div'));
  let id = '';
  const sheet = mount(Challenge, { target: document.body, props: { onclose: () => { sheet.show(false); try { hc.close!(id); } catch {} } } });
  flushSync(); // or the sheet has no place to offer yet
  try {
    id = hc.render(el, { sitekey: key, size: 'invisible', theme: look(), 'challenge-container': sheet.place(),
      'open-callback': () => tell({ at: 'tap', open: () => sheet.show(true) }), 'close-callback': () => { sheet.show(false); tell({ at: 'run' }); } });
    return (await hc.execute(id, { async: true })).response;
  } finally { sheet.show(false); setTimeout(() => { try { hc.remove(id); } catch {} unmount(sheet); el.remove(); }, 350); }
}

/** The one with the box to tick. It cannot begin by itself, so it wants the person from the start. */
async function recaptcha(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  // recaptcha.net is Google's own second address, for where google.com does not open.
  await script(`https://www.recaptcha.net/recaptcha/api.js?render=explicit&onload=recaptchaReady&hl=${lang.now === 'zh' ? 'zh-CN' : 'en'}`, 'recaptchaReady');
  const el = slab(box);
  try {
    return await new Promise<string>((ok, no) => {
      outside<{ render: (el: HTMLElement, o: object) => number }>('grecaptcha').render(el, { sitekey: key, theme: dark() ? 'dark' : 'light', callback: ok, 'error-callback': () => no(new Error('script')) });
      tell({ at: 'tap' });
    });
  } finally { el.remove(); }
}
type Geetest = { onReady: (f: () => void) => Geetest; onSuccess: (f: () => void) => Geetest; onClose: (f: () => void) => Geetest; onError: (f: (e: { msg?: string }) => void) => Geetest; showCaptcha: () => void; getValidate: () => object | false; destroy: () => void };
/** Slides up over the page by itself, once asked for. */
async function geetest(key: string, tell: Tell): Promise<string> {
  await script('https://static.geetest.com/v4/gt4.js');
  let g: Geetest | undefined;
  try {
    return await new Promise<string>((ok, no) => {
      const bad = (e: { msg?: string }) => no(new Error(e?.msg || 'geetest'));
      outside<(o: object, f: (g: Geetest) => void) => void>('initGeetest4')({ captchaId: key, product: 'bind', protocol: 'https://', hideSuccess: true, language: lang.now === 'zh' ? 'zho' : 'eng', onError: bad }, (x) => {
        g = x;
        x.onReady(() => tell({ at: 'tap', open: () => x.showCaptcha() })).onSuccess(() => { const v = x.getValidate(); v ? ok(JSON.stringify(v)) : no(new Error('geetest')); }).onClose(() => no(new Error('closed'))).onError(bad);
      });
    });
  } finally { try { g?.destroy(); } catch {} }
}
async function prosopo(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  await script('https://js.prosopo.io/js/procaptcha.bundle.js');
  const el = slab(box);
  try {
    return await new Promise<string>((ok, no) => {
      const bad = () => no(new Error('prosopo'));
      outside<{ render: (el: HTMLElement, o: object) => unknown }>('procaptcha').render(el, { siteKey: key, theme: dark() ? 'dark' : 'light', language: lang.now === 'zh' ? 'zh-CN' : 'en', callback: ok, 'failed-callback': bad, 'error-callback': bad });
      tell({ at: 'tap' });
    });
  } finally { el.remove(); }
}

/** What the service hands out. For Cap that is the pass itself. */
export const answer = (h: Human, code: string, box: HTMLElement, tell: Tell = () => {}): Promise<string> =>
  demo.on ? pretend(h, tell) : {
    cap: () => cap(code, tell), turnstile: () => turnstile(h.key!, box, tell), hcaptcha: () => hcaptcha(h.key!, box, tell),
    recaptcha: () => recaptcha(h.key!, box, tell), geetest: () => geetest(h.key!, tell), prosopo: () => prosopo(h.key!, box, tell),
  }[h.kind]();
async function pretend(h: Human, tell: Tell) {
  for (let i = 0; i < 20; i++) { tell({ at: 'run', p: h.kind === 'cap' ? i / 20 : undefined }); await new Promise((ok) => setTimeout(ok, h.kind === 'cap' ? 130 : 70)); }
  return 'demo';
}

/** Gets the pass once and keeps it while it is good. `ahead`: before anybody asks. If that fails nobody hears of it, and
    it is not tried again by itself: somebody may have closed the pictures on purpose. The tap tries again. */
function one(h: Human, code: string, box: () => HTMLElement, say: Tell) {
  // Pictures only come up once the person has asked: by the coin, or by the row.
  let wanted = false, show: (() => void) | undefined;
  const tell: Tell = (s) => { show = s.open; if (s.at === 'ok' || s.at === 'bad') wanted = false; say(s); if (wanted) show?.(); };
  const want = () => { wanted = true; show?.(); };
  let now: Promise<Pass> | null = null, until = 0, gaveUp = false;
  let good = false; // renewing one that still counts is nobody's business
  const make = async (): Promise<Pass> => {
    if (!good) tell({ at: 'run' });
    const a = await answer(h, code, box(), (s) => { if (!good || s.at === 'tap') tell(s); });
    return demo.on ? { pass: a, expires: Date.now() + 9 * 60_000 } : h.kind === 'cap' ? { pass: a, expires: Date.now() + 9 * 60_000 } : api<Pass>(`/human/${code}`, { body: { kind: h.kind, token: a } });
  };
  const start = () => { const p = make(); now = p; until = Infinity; p.then((r) => { until = r.expires; good = true; tell({ at: 'ok' }); }, () => { if (now === p) { now = null; good = false; tell({ at: 'bad' }); } }); return p; };
  return {
    ahead() { if (!gaveUp && (!now || until < Date.now() + 90_000)) start().catch(() => (gaveUp = true)); },
    async pass(): Promise<string> {
      if (now && until !== Infinity) wanted = false; else want();
      let p = await (now ?? start());
      if (p.expires < Date.now() + 5000) p = await start();
      return p.pass;
    },
    again() { gaveUp = false; want(); if (!now) start().catch(() => (gaveUp = true)); },
    drop() { now = null; good = false; },
  };
}

/** All that a 红包 asks for, side by side. */
export function guard(all: Human[], code: string, box: () => HTMLElement, tell: (k: Human['kind'], s: State) => void) {
  const each = all.map((h) => one(h, code, box, (s) => tell(h.kind, s)));
  return {
    ahead() { each.forEach((g) => g.ahead()); },
    again(k: Human['kind']) { each[all.findIndex((h) => h.kind === k)]?.again(); },
    passes: () => Promise.all(each.map((g) => g.pass())),
    drop() { each.forEach((g) => g.drop()); },
  };
}
