// 附带网页, what is shared: which page is held, and how the 红包 page behind it answers what that page asks through `hb` (sdk.js).
// It is drawn by Attached.svelte, once for the whole app, so it lives on while one looks at something else here.
import { onDestroy, untrack } from 'svelte';
import { api, avatar, type Packet } from './api';
import { said, yes, type Call } from './frame';
import { t } from './i18n.svelte';
import { inPoints } from './points';
import { session } from './state.svelte';

export const WIDE = '(min-width: 900px) and (min-height: 560px)';
export type Held = { code: string; title: string; /** Whose. */ by: string; /** On a site of its own, or its HTML, which is with us. */ url: string | null; html: string | null; auto: boolean };
type Ask = { kind: 'allow' | 'login'; host: string; done: (ok: boolean) => void };
/** `open`: beside the 红包, or on a phone pulled up. `loaded`: it runs, seen or not. `here`: its 红包 is on the screen. */
export const page = $state<{ held: Held | null; open: boolean; loaded: boolean; full: boolean; here: boolean; ask: Ask | null }>({ held: null, open: false, loaded: false, full: false, here: false, ask: null });

type Link = { start: () => object; call: (c: Call) => Promise<unknown> };
let link: Link | null = null;
/** Set by Attached.svelte: to the page in the frame. */
export const wire: { tell: (m: object) => void } = { tell: () => {} };

// Which ones somebody left open, and which they put away: those do not open by themselves again.
const KEY = 'drip.pages';
type Kept = { open: string[]; shut: string[]; w?: number };
export const kept = (): Kept => { try { return { open: [], shut: [], ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return { open: [], shut: [] }; } };
export const keep = (x: Partial<Kept>) => { try { localStorage.setItem(KEY, JSON.stringify({ ...kept(), ...x })); } catch {} };
export const noted = (code: string, open: boolean) => { const k = kept(), without = (l: string[]) => l.filter((c) => c !== code); keep({ open: open ? [code, ...without(k.open)].slice(0, 50) : without(k.open), shut: open ? without(k.shut) : [code, ...without(k.shut)].slice(0, 50) }); };

export const hostOf = (h: Held) => (h.url ? new URL(h.url).host : t('判定器自带的页面'));
/** Drawn by the 红包 page: one click opens it or puts it away. */
export const flip = { to: (_open: boolean) => {} };
export async function answer(c: Call): Promise<void> {
  if (!link) { if (c.call !== 'start') wire.tell({ hb: c.hb, value: c.call === 'submit' ? { judged: false, reason: 'away' } : c.call === 'fill' ? { filled: false, reason: 'away' } : c.call === 'identity' ? { identified: false, reason: 'away' } : null }); return; }
  if (c.call === 'start') wire.tell({ on: 'start', value: link.start() });
  else wire.tell({ hb: c.hb, value: await link.call(c) });
}
const question = (kind: Ask['kind']) => new Promise<boolean>((done) => { page.ask?.done(false); page.ask = { kind, host: hostOf(page.held!), done: (ok) => { page.ask = null; done(ok); } }; });

export type Facts = Record<string, unknown>;
type Of = {
  /** null while there is nothing to show yet. */
  packet: () => Packet | null; html?: () => string | null; by?: () => string;
  facts: () => Facts; me: () => Facts; dark: () => boolean; param?: string | null; view?: () => unknown; myView?: () => unknown;
  submit?: (text: string) => Promise<unknown>; fill: (text: string) => { filled: boolean; reason?: string; message?: string }; mine?: () => unknown; share: (text: string) => Promise<void>;
};
/** What is the same for every kind of 红包. */
export const factsOf = (p: Packet, more: Facts): Facts => ({
  id: p.code, title: p.title, url: `${location.origin}/r/${p.code}`, code: false, status: p.over || p.left === 0 ? 'ended' : +new Date(p.openAt) > Date.now() ? 'draft' : 'active', endedByCode: false, unit: p.currency === 'ldc' ? 'LDC' : p.points?.unit ?? t('雨额'), step: p.points ? inPoints(p.points.step, p.points.step) : '0.01',
  points: p.points ? { name: p.points.name, unit: p.points.unit, host: p.points.host } : null, shares: { total: p.count, claimed: p.count - p.left, remaining: p.left }, pool: p.total, raised: p.raised ?? '0.00', unclaimed: null, deadlineAt: p.expiresAt, judged: null, sender: { name: p.sender.name || p.sender.username, avatar: avatar(p.sender.avatar) }, params: {}, ...more,
});
const allowKey = () => { const h = page.held; return h?.url ? `${h.code}.${new URL(h.url).origin}` : ''; };
/** May that page know who this is, and hand in for them? Asked once for each 红包. One that is with us learns nothing anyway. */
export const allowed = () => !page.held?.url || said(allowKey());
async function consent() { if (allowed()) return true; const k = allowKey(), ok = await question('allow'); if (ok) { yes(k); if (link) wire.tell({ on: 'me', value: (link.start() as any).me }); } return ok; }

/** To be called while a 红包 page is being made. */
export function attach(o: Of) {
  const u = () => session.me?.user, viewer = () => { const x = u(); return x ? { signedIn: true, name: x.name || x.username, avatar: avatar(x.avatar) } : { signedIn: false }; };
  const me = () => (u() ? { ...viewer(), allowed: allowed(), cooldownUntil: null, registered: false, ...o.me() } : { signedIn: false });
  const mine: Link = {
    start: () => ({ hongbao: o.facts(), viewer: viewer(), theme: o.dark() ? 'dark' : 'light', view: o.view?.() ?? null, me: me(), myView: o.myView?.() ?? null, param: o.param ?? null }),
    async call(c) {
      const a = String(c.args[0] ?? '');
      if (c.call === 'submit') { if (!o.submit) return { judged: false, reason: 'not_code' }; if (!u()) { question('login'); return { judged: false, reason: 'login' }; } return (await consent()) ? o.submit(a) : { judged: false, reason: 'denied' }; }
      if (c.call === 'fill') { if (!u()) { question('login'); return { filled: false, reason: 'login' }; } const r = o.fill(a); if (r.filled) { page.full = false; if (!matchMedia(WIDE).matches) page.open = false; } return r; }
      if (c.call === 'mine') return !u() ? null : o.mine?.() ?? { total: 0, items: [], next: null };
      if (c.call === 'login') { if (u()) return { signedIn: true }; question('login'); return { signedIn: false, opened: true }; }
      if (c.call === 'share') { await o.share(typeof c.args[0] === 'string' ? c.args[0] : ''); return { shared: true }; }
      if (c.call === 'identity') {
        if (!page.held?.url) return { identified: false, reason: 'unavailable', message: '只有放在自己网站上的页面能认人' };
        if (!u()) { question('login'); return { identified: false, reason: 'login' }; }
        if (!(await consent())) return { identified: false, reason: 'denied' };
        try { return { identified: true, ...(await api<object>(`/packets/${page.held.code}/identity`, { body: c.args[0] ? { nonce: c.args[0] } : {} })) }; } catch { return { identified: false, reason: 'error' }; }
      }
      return null;
    },
  };
  $effect(() => {
    const p = o.packet();
    if (!p) return;
    const url = p.pageStopped ? null : p.page?.url ?? null, html = p.pageStopped || url ? null : o.html?.() || null, next = url || html ? { code: p.code, title: p.title, by: o.by?.() ?? p.sender.username, url, html, auto: p.page?.auto ?? !!html } : null;
    untrack(() => {
      const h = page.held, same = !!h && !!next && h.code === next.code && h.url === next.url && h.html === next.html;
      if (!same) { page.ask?.done(false); Object.assign(page, { held: next, open: false, loaded: false, full: false }); }
      link = next ? mine : null; page.here = !!next;
      // It stayed while its 红包 was away: tell it what has changed.
      if (same && page.loaded) for (const [on, value] of Object.entries(mine.start())) if (['hongbao', 'me', 'view', 'myView'].includes(on)) wire.tell({ on, value });
    });
  });
  const push = (on: string, f: () => unknown) => { $effect(() => { if (!o.packet()) return; const value = f(); untrack(() => { if (link === mine) wire.tell({ on, value }); }); }) };
  push('hongbao', o.facts); push('me', me); if (o.view) push('view', o.view); if (o.myView) push('myView', o.myView);
  onDestroy(() => { if (link === mine) { link = null; page.here = false; page.full = false; page.ask?.done(false); } });
}
