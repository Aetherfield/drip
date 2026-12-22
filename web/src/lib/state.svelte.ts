import { flushSync } from 'svelte';
import { api, type Me } from './api';

export const session = $state<{ me: Me | null; loading: boolean }>({ me: null, loading: true });

export async function refreshMe() {
  try { session.me = await api<Me>('/me'); } catch { session.me = { user: null }; }
  session.loading = false;
}

// A tiny history router.
export const route = $state({ path: location.pathname });
export function go(path: string) {
  if (path === location.pathname) return;
  history.pushState(null, '', path);
  const swap = () => flushSync(() => { route.path = path; window.scrollTo(0, 0); });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (document.startViewTransition && !reduce) document.startViewTransition(swap);
  else swap();
}

// Appearance: 'system' | 'light' | 'dark'
export const theme = $state({ value: (() => { try { return localStorage.getItem('drip.theme') ?? 'system'; } catch { return 'system'; } })() });
export function setTheme(v: 'system' | 'light' | 'dark') {
  theme.value = v;
  try { v === 'system' ? localStorage.removeItem('drip.theme') : localStorage.setItem('drip.theme', v); } catch {}
  if (v === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = v;
}
addEventListener('popstate', () => { route.path = location.pathname; });

// Same-origin links stay in the app.
addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest?.('a');
  if (!a || a.target || a.hasAttribute('download')) return;
  const href = a.getAttribute('href');
  if (!href || !href.startsWith('/') || href.startsWith('//') || href.startsWith('/api/')) return;
  e.preventDefault();
  go(href);
});
