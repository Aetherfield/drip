// What went wrong, as a page. The server says it in a <meta> when the browser itself was sent somewhere that failed.
import { ApiError } from './api';

export type Kind = 'page' | 'packet' | 'order' | 'login' | 'cancel' | 'inactive' | 'connect' | 'pay' | 'admin' | 'server' | 'down' | 'offline';
export type Oops = { kind: Kind; /** For whoever has to fix it. */ detail?: string; /** Where to go on after logging in. */ back?: string; /** Down: when it will be back, if we know. */ until?: string | null };

export function fromServer(): Oops | null {
  const m = document.querySelector<HTMLMetaElement>('meta[name="drip-oops"]');
  try { return m ? JSON.parse(m.content) : null; } catch { return null; }
}
/** `missing`: what a 404 is about here. */
export function oopsOf(e: unknown, missing: Kind = 'page'): Oops {
  if (!(e instanceof ApiError)) return { kind: 'offline' };
  if (e.code === 'down') return { kind: 'down', until: (e.data as { until?: string } | undefined)?.until ?? null };
  return { kind: e.status >= 500 ? 'server' : missing };
}
