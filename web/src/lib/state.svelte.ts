import { flushSync } from 'svelte';
import { api, broken, demo, embedded, line, type Me } from './api';
import { reduced } from './motion';
import { fromServer, oopsOf, type Oops } from './oops';

/** `down`: we could not even ask who this is. */
export const session = $state<{ me: Me | null; loading: boolean; down: Oops | null }>({ me: null, loading: true, down: null });
/** Something the whole page is about: the browser was sent here by an answer that failed. */
export const oops = $state<{ now: Oops | null }>({ now: fromServer() });

// The site is down: a page that is only beginning gives way to one that says so. One that somebody is in the middle of
// stays, with whatever they were writing; there the button they pressed says that it did not work.
let since = performance.now();
broken.tell = (e) => { if (performance.now() - since < 10_000) oops.now = oopsOf(e); };

/** Hyperdrive is out and the site runs on its spare line. `until`: when that ends, if anyone knows. */
export const degraded = $state<{ on: boolean; until: string | null }>({ on: false, until: null });
line.tell = (s) => { const [on, until] = s.split(' '); degraded.on = on === 'spare'; degraded.until = until || null; };

export async function refreshMe() {
  try { session.me = await api<Me>('/me'); session.down = null; }
  catch (e) { session.down = oopsOf(e); session.me ??= { user: null }; }
  session.loading = false;
}

// A tiny history router.
export const route = $state({ path: location.pathname });
function swapTo(path: string, top: boolean) {
  const swap = () => flushSync(() => { oops.now = null; since = performance.now(); route.path = path; if (top) window.scrollTo(0, 0); });
  if (document.startViewTransition && !reduced()) document.startViewTransition(swap).ready.catch(() => {}); // the page changes anyway, only without the show
  else swap();
}
/** `from`: the thing on this page that becomes the envelope on the next one. */
export function go(path: string, from?: HTMLElement | null) {
  if (path === route.path && !oops.now) return;
  if (!demo.on) history.pushState(null, '', path);
  if (from && path.startsWith('/r/')) from.style.viewTransitionName = 'packet';
  swapTo(path, true);
}

export type Theme = 'system' | 'light' | 'dark';
export const theme = $state({ value: (() => { try { return localStorage.getItem('drip.theme') ?? 'system'; } catch { return 'system'; } })() });
export function setTheme(v: Theme) {
  try { v === 'system' ? localStorage.removeItem('drip.theme') : localStorage.setItem('drip.theme', v); } catch {}
  showTheme(v);
}
function showTheme(v: Theme) {
  theme.value = v;
  if (v === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = v;
}
// Changed in another tab or in the frame around this page.
addEventListener('storage', (e) => { if (e.key === 'drip.theme') showTheme(e.newValue === 'light' || e.newValue === 'dark' ? e.newValue : 'system'); });
addEventListener('popstate', () => swapTo(location.pathname, false));

addEventListener('pageshow', () => delete document.documentElement.dataset.leaving);

// Links and pictures are controls here: dragging one must not tear off the browser's title-and-address label.
addEventListener('dragstart', (e) => { if (e.target instanceof Element && e.target.closest('a, img')) e.preventDefault(); });

// Same-origin links stay in the app.
addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.('a');
  if (!a || a.target || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  if (demo.on && href?.startsWith('/api/auth/login')) { e.preventDefault(); demo.login(); refreshMe(); return; }
  if (embedded && href?.startsWith('/api/auth/login')) {
    e.preventDefault();
    window.open(location.href, '_blank', 'noopener');
    return;
  }
  if (href?.startsWith('/api/auth/login')) {
    document.documentElement.dataset.leaving = '';
    // Give up the spinner if the other side never answers, so it can be tapped again.
    setTimeout(() => delete document.documentElement.dataset.leaving, 12000);
    return;
  }
  if (!href || !href.startsWith('/') || href.startsWith('//') || href.startsWith('/api/')) return;
  e.preventDefault();
  go(href, a);
});
