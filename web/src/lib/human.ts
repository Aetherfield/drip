// 人机验证 on the page. All three end the same way: a pass from the server, for this 红包 only (worker/human.ts).
// Loaded only when a 红包 asks for it.
import hashwx from '@cap.js/wasm/browser/hashwx.wasm?url';
import { api, demo } from './api';
import { lang } from './i18n.svelte';

export const NAMES = { cap: 'Cap', turnstile: 'Turnstile', hcaptcha: 'hCaptcha' } as const;
export type Human = { kind: 'cap' | 'turnstile' | 'hcaptcha'; key: string | null };
/** How far one is. `tap`: it wants something from the person. `p`: 0–1, where the service tells. */
export type State = { at: 'run' | 'tap' | 'ok' | 'bad'; p?: number };
type Tell = (s: State) => void;
type Pass = { pass: string; expires: number };

const loaded = new Map<string, Promise<void>>();
function script(src: string): Promise<void> {
  let p = loaded.get(src);
  if (!p) {
    p = new Promise<void>((ok, no) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.onload = () => ok(); s.onerror = () => { loaded.delete(src); s.remove(); no(new Error('script')); };
      document.head.append(s);
    });
    loaded.set(src, p);
  }
  return p;
}
const dark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
type Outside = { render: (el: HTMLElement, o: object) => string; remove: (id: string) => void; execute: (id: string, o: { async: true }) => Promise<{ response: string }>; ready?: (f: () => void) => void };
const outside = (name: 'turnstile' | 'hcaptcha') => (window as unknown as Record<string, Outside>)[name];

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
async function hcaptcha(key: string, box: HTMLElement, tell: Tell): Promise<string> {
  await script(`https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off&hl=${lang.now === 'zh' ? 'zh-CN' : 'en'}`);
  const hc = outside('hcaptcha'), el = box.appendChild(document.createElement('div'));
  const id = hc.render(el, { sitekey: key, size: 'invisible', theme: dark() ? 'dark' : 'light', 'open-callback': () => tell({ at: 'tap' }), 'close-callback': () => tell({ at: 'run' }) });
  try { return (await hc.execute(id, { async: true })).response; }
  finally { try { hc.remove(id); } catch {} el.remove(); }
}

/** What the service hands out. For Cap that is the pass itself. */
export const answer = (h: Human, code: string, box: HTMLElement, tell: Tell = () => {}): Promise<string> =>
  demo.on ? pretend(h, tell) : h.kind === 'cap' ? cap(code, tell) : h.kind === 'turnstile' ? turnstile(h.key!, box, tell) : hcaptcha(h.key!, box, tell);
async function pretend(h: Human, tell: Tell) {
  for (let i = 0; i < 20; i++) { tell({ at: 'run', p: h.kind === 'cap' ? i / 20 : undefined }); await new Promise((ok) => setTimeout(ok, h.kind === 'cap' ? 130 : 70)); }
  return 'demo';
}

/** Gets the pass once and keeps it while it is good. `ahead`: before anybody asks. If that fails nobody hears of it, and
    it is not tried again by itself: somebody may have closed the pictures on purpose. The tap tries again. */
function one(h: Human, code: string, box: () => HTMLElement, tell: Tell) {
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
      let p = await (now ?? start());
      if (p.expires < Date.now() + 5000) p = await start();
      return p.pass;
    },
    again() { gaveUp = false; if (!now) start().catch(() => (gaveUp = true)); },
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
