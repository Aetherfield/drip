// 人机验证 on the page. All three end the same way: a pass from the server, for this 红包 only (worker/human.ts).
// Loaded only when a 红包 asks for it.
import hashwx from '@cap.js/wasm/browser/hashwx.wasm?url';
import { api, demo } from './api';
import { lang } from './i18n.svelte';

export const NAMES = { cap: 'Cap', turnstile: 'Turnstile', hcaptcha: 'hCaptcha' } as const;
export type Human = { kind: 'cap' | 'turnstile' | 'hcaptcha'; key: string | null };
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

async function cap(code: string): Promise<string> {
  Object.assign(window, { CAP_CUSTOM_HASHWX_URL: hashwx, CAP_SILENT: true, CAP_DISABLE_HAPTICS: true });
  await import('@cap.js/widget');
  const c = new window.Cap({ apiEndpoint: `/api/human/${code}/` });
  try { return (await c.solve()).token; } finally { c.widget.remove(); }
}
async function turnstile(key: string, box: HTMLElement): Promise<string> {
  await script('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit');
  const ts = outside('turnstile'), el = box.appendChild(document.createElement('div'));
  let id = '';
  try {
    return await new Promise<string>((ok, no) => {
      id = ts.render(el, { sitekey: key, theme: dark() ? 'dark' : 'light', language: lang.now === 'zh' ? 'zh-cn' : 'en', appearance: 'interaction-only', callback: ok, 'error-callback': (e: string) => { no(new Error(`turnstile ${e}`)); return true; } });
    });
  } finally { try { ts.remove(id); } catch {} el.remove(); }
}
async function hcaptcha(key: string, box: HTMLElement): Promise<string> {
  await script(`https://js.hcaptcha.com/1/api.js?render=explicit&recaptchacompat=off&hl=${lang.now === 'zh' ? 'zh-CN' : 'en'}`);
  const hc = outside('hcaptcha'), el = box.appendChild(document.createElement('div'));
  const id = hc.render(el, { sitekey: key, size: 'invisible', theme: dark() ? 'dark' : 'light' });
  try { return (await hc.execute(id, { async: true })).response; }
  finally { try { hc.remove(id); } catch {} el.remove(); }
}

/** What the service hands out. For Cap that is the pass itself. */
export const answer = (h: Human, code: string, box: HTMLElement): Promise<string> =>
  demo.on ? Promise.resolve('demo') : h.kind === 'cap' ? cap(code) : h.kind === 'turnstile' ? turnstile(h.key!, box) : hcaptcha(h.key!, box);

/** Gets the pass once and keeps it while it is good. `ahead`: before anybody asks. If that fails nobody hears of it, and
    it is not tried again by itself: somebody may have closed the pictures on purpose. The tap tries again. */
function one(h: Human, code: string, box: () => HTMLElement) {
  let now: Promise<Pass> | null = null, until = 0, gaveUp = false;
  const make = async (): Promise<Pass> => {
    const a = await answer(h, code, box());
    return h.kind === 'cap' ? { pass: a, expires: Date.now() + 9 * 60_000 } : api<Pass>(`/human/${code}`, { body: { kind: h.kind, token: a } });
  };
  const start = () => { const p = make(); now = p; until = Infinity; p.then((r) => (until = r.expires), () => { if (now === p) now = null; }); return p; };
  return {
    ahead() { if (!gaveUp && (!now || until < Date.now() + 90_000)) start().catch(() => (gaveUp = true)); },
    async pass(): Promise<string> {
      let p = await (now ?? start());
      if (p.expires < Date.now() + 5000) p = await start();
      return p.pass;
    },
    drop() { now = null; },
  };
}

/** All that a 红包 asks for, side by side. */
export function guard(all: Human[], code: string, box: () => HTMLElement) {
  const each = all.map((h) => one(h, code, box));
  return {
    ahead() { each.forEach((g) => g.ahead()); },
    passes: () => Promise.all(each.map((g) => g.pass())),
    drop() { each.forEach((g) => g.drop()); },
  };
}
