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
  route.path = path;
  window.scrollTo(0, 0);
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
