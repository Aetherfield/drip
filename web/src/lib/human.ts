// 人机验证 on the page. They all end the same way: a pass from the server, for this 红包 only (worker/human.ts).
// Loaded only when a 红包 asks for it.
import hashwx from '@cap.js/wasm/browser/hashwx.wasm?url';
import { api, demo } from './api';
import { lang, t } from './i18n.svelte';

import { pointer } from './snap.svelte';
import type { IconName } from './icons';

/** What each looks like in a list. */
export const LOOK = {
  cap: ['Cap', 'gauge', '#30b0c7'], altcha: ['ALTCHA', 'bolt', '#1d1dc9'], drip: ['', 'drop', '#0a84ff'],
  turnstile: ['Turnstile', 'globe', '#f6821f'], hcaptcha: ['hCaptcha', 'grid', '#0074bf'], recaptcha: ['reCAPTCHA', 'swap', '#4285f4'], geetest: ['', 'sliders', '#5e5ce6'], prosopo: ['Prosopo', 'people', '#1d9a6c'],
  friendly: ['Friendly Captcha', 'check', '#565622'], yandex: ['Yandex', 'search', '#fc3f1d'], mtcaptcha: ['MTCaptcha', 'lock', '#5a6b7b'], tencent: ['', 'bubbles', '#006eff'],
} as const satisfies Record<string, readonly [string, IconName, string]>;
export type Human = { kind: keyof typeof LOOK; key: string | null };
export const nameOf = (k: Human['kind']): string => (k === 'drip' ? t('拖水滴') : k === 'geetest' ? t('极验') : k === 'tencent' ? t('腾讯云') : LOOK[k][0]);
/** Answered by Drip itself: these need no keys. */
export const OURS = ['cap', 'altcha', 'drip'] as const;
/** How far one is. `tap`: it wants something from the person; `open` lays it before them, where it is not on the page already. `p`: 0–1, where the service tells. */
export type State = { at: 'run' | 'wait' | 'tap' | 'ok' | 'bad'; p?: number; open?: () => void; /** Its place on the page may be seen now. */ show?: () => void };
type Tell = (s: State) => void;
type Pass = { pass: string; expires: number };

/** Those that want the person stand in line: two puzzles at once are a mess. The others do their sums meanwhile. */
export class Line {
  #waiting: (() => void)[] = [];
  #taken = false;
  #closed = false;
  /** Resolves when it is one's turn, to what ends it. `first`: before the others that wait, as its puzzle is running out of time. */
  async take(kind: Human['kind'], first: boolean, waiting: () => void): Promise<() => void> {
    if (this.#taken) { waiting(); await new Promise<void>((ok) => (first ? this.#waiting.unshift(ok) : this.#waiting.push(ok))); }
    this.#taken = true;
    // Another site's page has the system's arrow. Ours stays away altogether, instead of coming and going at its edges.
    if (kind !== 'drip' && !this.#closed) pointer.away = true;
    return () => { pointer.away = false; const next = this.#waiting.shift(); if (next) next(); else this.#taken = false; };
  }
  /** The page is left. */
  close() { this.#closed = true; this.#waiting = []; pointer.away = false; }
}
/** They cannot even begin without the person. */
const BY_HAND: readonly Human['kind'][] = ['drip', 'recaptcha', 'geetest', 'prosopo', 'yandex', 'mtcaptcha', 'tencent'];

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
/** There, but out of sight until it wants the person. */
const aside = (el: HTMLElement) => { const was = el.style.cssText; el.style.cssText = 'position: absolute; left: -9999px; width: 320px'; return () => { el.style.cssText = was || 'margin-bottom: 12px'; }; };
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
  const ts = outside('turnstile'), el = box.appendChild(document.createElement('div')), show = aside(el);
  let id = '';
  try {
    return await new Promise<string>((ok, no) => {
      id = ts.render(el, { sitekey: key, theme: dark() ? 'dark' : 'light', language: lang.now === 'zh' ? 'zh-cn' : 'en', appearance: 'interaction-only', size: 'flexible', callback: ok,
        'before-interactive-callback': () => tell({ at: 'tap', show }), 'after-interactive-callback': () => tell({ at: 'run' }), 'error-callback': (e: string) => { no(new Error(`turnstile ${e}`)); return true; } });
    });
  } finally { try { ts.remove(id); } catch {} el.remove(); }
}
/** Its frame in our colours. That takes a Pro account; without one it keeps its own. */
function look() {
  const css = getComputedStyle(document.documentElement), hex = (v: string) => {
    const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = css.getPropertyValue(v).trim() || '#000'; return c.fillStyle;
  };
  const d = dark(), card = d ? '#293d58' : '#ffffff', soft = d ? '#374d6a' : '#f1f5fa', ink = d ? '#ffffff' : '#000000', red = hex('--red');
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

/** The same idea as Cap, by others: the browser does sums until one comes out right. */
async function altcha(code: string): Promise<string> {
  const [challenge, { solveChallengeWorkers }, { default: Solver }] = await Promise.all([api<import('altcha-lib/types').Challenge>(`/human/${code}/altcha`, { body: {} }), import('altcha-lib'), import('./altcha.worker?worker')]);
  const solution = await solveChallengeWorkers({ challenge, concurrency: Math.max(1, (navigator.hardwareConcurrency || 2) >> 1), createWorker: () => new Solver() });
  if (!solution) throw new Error('altcha');
  return JSON.stringify({ challenge, solution });
}
async function drip(code: string, box: HTMLElement, tell: Tell): Promise<string> {
  const [{ mount, unmount }, { default: DropGame }, at] = await Promise.all([import('svelte'), import('./DropGame.svelte'),
    demo.on ? { x: 0.8, y: 0.3, from: 0.6, ticket: '' } : api<{ x: number; y: number; from: number; ticket: string }>(`/human/${code}/drop`, { body: {} })]);
  const el = slab(box);
  let game: object | undefined;
  try {
    return await new Promise<string>((ok) => {
      game = mount(DropGame, { target: el, props: { at, done: (trail: number[][]) => ok(JSON.stringify({ ticket: at.ticket, trail })) } });
      tell({ at: 'tap' });
    });
  } finally { if (game) unmount(game); el.remove(); }
}

let frc: InstanceType<typeof import('@friendlycaptcha/sdk').FriendlyCaptchaSDK> | undefined;
/** Sums again, with now and then a click. */
async function friendly(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  const { FriendlyCaptchaSDK } = await import('@friendlycaptcha/sdk');
  frc ??= new FriendlyCaptchaSDK();
  const el = slab(box), show = aside(el), w = frc.createWidget({ element: el, sitekey: key, startMode: 'auto', theme: dark() ? 'dark' : 'light', language: lang.now === 'zh' ? 'zh' : 'en' });
  try {
    return await new Promise<string>((ok, no) => {
      w.addEventListener('frc:widget.complete', (e) => ok(e.detail.response));
      w.addEventListener('frc:widget.error', (e) => no(new Error(e.detail.error.code)));
      w.addEventListener('frc:widget.statechange', (e) => tell(e.detail.mode === 'interactive' && /unactivated|ready/.test(e.detail.state) ? { at: 'tap', show } : { at: 'run' }));
    });
  } finally { try { w.destroy(); } catch {} el.remove(); }
}
type Yandex = { render: (el: HTMLElement, o: object) => number; destroy: (id: number) => void; subscribe: (id: number, e: string, f: () => void) => void };
/** Speaks no Chinese. */
async function yandex(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  await script('https://smartcaptcha.cloud.yandex.ru/captcha.js?render=onload&onload=yandexReady', 'yandexReady');
  const y = outside<Yandex>('smartCaptcha'), el = slab(box);
  let id: number | undefined;
  try {
    return await new Promise<string>((ok, no) => {
      id = y.render(el, { sitekey: key, hl: 'en', callback: ok });
      for (const e of ['network-error', 'javascript-error']) y.subscribe(id, e, () => no(new Error(e)));
      tell({ at: 'tap' });
    });
  } finally { try { if (id !== undefined) y.destroy(id); } catch {} el.remove(); }
}
let nth = 0;
async function mtcaptcha(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  const conf = { sitekey: key, render: 'explicit', renderQueue: [], widgetSize: 'standard', theme: dark() ? 'overcast' : 'basic', lang: lang.now === 'zh' ? 'zh' : 'en' };
  (window as { mtcaptchaConfig?: object }).mtcaptchaConfig ??= conf;
  await script('https://service.mtcaptcha.com/mtcv1/client/mtcaptcha.min.js');
  const el = slab(box); el.id = `mtc-${++nth}`;
  try {
    return await new Promise<string>((ok, no) => {
      type Status = { verifiedToken: string | null; statusCode?: number; statusDesc?: string };
      outside<{ renderUI: (id: string, o: object) => void }>('mtcaptcha').renderUI(el.id, { ...conf, 'verified-callback': (s: Status) => s.verifiedToken && ok(s.verifiedToken), 'error-callback': (s: Status) => no(new Error(s.statusDesc || `mtcaptcha ${s.statusCode}`)) });
      tell({ at: 'tap' });
    });
  } finally { el.remove(); }
}
type Tencent = { show: () => void; destroy: () => void };
async function tencent(key: string, tell: Tell): Promise<string> {
  await script('https://turing.captcha.qcloud.com/TJCaptcha.js');
  let c: Tencent | undefined;
  try {
    return await new Promise<string>((ok, no) => {
      type Said = { ret: number; ticket?: string; randstr?: string; errorCode?: number; errorMessage?: string };
      c = new (outside<new (id: string, f: (r: Said) => void, o: object) => Tencent>('TencentCaptcha'))(key, (r) => {
        // trerror_: a ticket its page makes up when it cannot reach home. Nobody was checked.
        if (r.ret === 0 && r.ticket && !r.ticket.startsWith('trerror_')) ok(JSON.stringify({ ticket: r.ticket, randstr: r.randstr }));
        else no(new Error(r.ret === 2 ? 'closed' : r.errorMessage || `tencent ${r.errorCode ?? r.ret}`));
      }, { userLanguage: lang.now === 'zh' ? 'zh-cn' : 'en', enableDarkMode: dark() ? 'force' : false });
      tell({ at: 'tap', open: () => c!.show() });
    });
  } finally { try { c?.destroy(); } catch {} }
}

/** What the service hands out. For Cap that is the pass itself. */
export async function answer(h: Human, code: string, box: HTMLElement, tell: Tell = () => {}, line = new Line()): Promise<string> {
  const wait = () => tell({ at: 'wait' });
  if (BY_HAND.includes(h.kind)) {
    const end = await line.take(h.kind, false, wait);
    try { tell({ at: 'run' }); return await begin(h, code, box, tell); } finally { end(); }
  }
  // The rest get in line only if it comes to that.
  let end: (() => void) | undefined, asked = false, over = false, last: State = { at: 'run' };
  try {
    return await begin(h, code, box, (s) => {
      last = s;
      if (s.at !== 'tap' || end) return tell(s);
      if (asked) return;
      asked = true;
      line.take(h.kind, true, wait).then((e) => { if (over) return e(); end = e; last.show?.(); tell(last); });
    });
  } finally { over = true; end?.(); }
}
const begin = (h: Human, code: string, box: HTMLElement, tell: Tell): Promise<string> =>
  demo.on && h.kind !== 'drip' ? pretend(h, tell) : {
    cap: () => cap(code, tell), altcha: () => altcha(code), drip: () => drip(code, box, tell), turnstile: () => turnstile(h.key!, box, tell), hcaptcha: () => hcaptcha(h.key!, box, tell),
    recaptcha: () => recaptcha(h.key!, box, tell), geetest: () => geetest(h.key!, tell), prosopo: () => prosopo(h.key!, box, tell),
    friendly: () => friendly(h.key!, box, tell), yandex: () => yandex(h.key!, box, tell), mtcaptcha: () => mtcaptcha(h.key!, box, tell), tencent: () => tencent(h.key!, tell),
  }[h.kind]();
async function pretend(h: Human, tell: Tell) {
  for (let i = 0; i < 20; i++) { tell({ at: 'run', p: h.kind === 'cap' ? i / 20 : undefined }); await new Promise((ok) => setTimeout(ok, h.kind === 'cap' ? 130 : 70)); }
  return 'demo';
}

/** Gets the pass once and keeps it while it is good. `ahead`: before anybody asks. If that fails nobody hears of it, and
    it is not tried again by itself: somebody may have closed the pictures on purpose. The tap tries again. */
function one(h: Human, code: string, box: () => HTMLElement, say: Tell, line: Line) {
  // Pictures only come up once the person has asked: by the coin, or by the row.
  let wanted = false, show: (() => void) | undefined;
  const tell: Tell = (s) => { show = s.open; if (s.at === 'ok' || s.at === 'bad') wanted = false; say(s); if (wanted) show?.(); };
  const want = () => { wanted = true; show?.(); };
  let now: Promise<Pass> | null = null, until = 0, gaveUp = false;
  let good = false; // renewing one that still counts is nobody's business
  const make = async (): Promise<Pass> => {
    if (!good) tell({ at: 'run' });
    const a = await answer(h, code, box(), (s) => { if (!good || s.at === 'tap') tell(s); }, line);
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
    calm() { wanted = false; },
  };
}

/** All that a 红包 asks for, side by side. */
export function guard(all: Human[], code: string, box: () => HTMLElement, tell: (k: Human['kind'], s: State) => void, line: Line) {
  // After one was closed or failed the next does not pop up by itself: the person may have had enough.
  const each: ReturnType<typeof one>[] = all.map((h) => one(h, code, box, (s) => { tell(h.kind, s); if (s.at === 'bad') each.forEach((g) => g.calm()); }, line));
  return {
    ahead() { each.forEach((g) => g.ahead()); },
    again(k: Human['kind']) { each[all.findIndex((h) => h.kind === k)]?.again(); },
    passes: () => Promise.all(each.map((g) => g.pass())),
    drop() { each.forEach((g) => g.drop()); },
  };
}
