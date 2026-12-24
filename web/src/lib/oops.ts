// What went wrong, as a page. The server says it in a <meta> when the browser itself was sent somewhere that failed.
import { ApiError } from './api';

export type Kind = 'page' | 'packet' | 'order' | 'login' | 'cancel' | 'inactive' | 'connect' | 'pay' | 'admin' | 'server' | 'offline';
export type Oops = { kind: Kind; /** For whoever has to fix it. */ detail?: string; /** Where to go on after logging in. */ back?: string };

export function fromServer(): Oops | null {
  const m = document.querySelector<HTMLMetaElement>('meta[name="drip-oops"]');
  try { return m ? JSON.parse(m.content) : null; } catch { return null; }
}
/** `missing`: what a 404 is about here. */
export const oopsOf = (e: unknown, missing: Kind = 'page'): Oops =>
  ({ kind: !(e instanceof ApiError) ? 'offline' : e.status >= 500 ? 'server' : missing });
