// What many ask for at once is asked of the database once. This is sound only because everything that reads and writes
// goes through one object (site.ts): whoever changes something drops it here, and the next one reads it anew.
export class Memo {
  #m = new Map<string, { until: number; v: Promise<unknown> }>();
  /** `ms` is the longest it may be old, should a change be made that nobody told us of. */
  get<T>(key: string, ms: number, f: () => Promise<T>): Promise<T> {
    const now = Date.now(), old = this.#m.get(key);
    if (old && old.until > now) return old.v as Promise<T>;
    if (this.#m.size > 2000) for (const [k, x] of this.#m) if (x.until <= now) this.#m.delete(k);
    const e = { until: now + ms, v: f() };
    this.#m.set(key, e);
    // A failure is nobody else's. Dropped meanwhile, somebody else's may stand there.
    e.v.catch(() => { if (this.#m.get(key) === e) this.#m.delete(key); });
    return e.v as Promise<T>;
  }
  /** What is there already, without asking. */
  peek<T>(key: string): Promise<T> | null { const old = this.#m.get(key); return old && old.until > Date.now() ? old.v as Promise<T> : null; }
  /** Everything whose key begins so. One still on its way is forgotten too: it may have read what was there before. */
  drop(...starts: string[]) { for (const k of this.#m.keys()) if (starts.some((s) => k.startsWith(s))) this.#m.delete(k); }
}

/** What a change made at this address may have changed. */
export function touched(method: string, path: string): string[] {
  const code = /^\/api\/(?:packets|contests)\/([^/]+)\/./.exec(path)?.[1];
  if (/^\/api\/auth\//.test(path)) return ['dev:'];
  if (method === 'GET' || method === 'HEAD') return [];
  if (/^\/api\/(?:human\/|lookup|pay\/|card\/|invites|transfer|riddles|referees)/.test(path)) return [];
  if (/^\/api\/devices/.test(path)) return ['dev:'];
  if (/^\/api\/judge\//.test(path)) return []; // these say themselves what they changed
  if (code && !/\/resume$/.test(path)) return [`pkt:${code}`, `con:${code}`, `rid:${code}`, 'sq:'];
  if (/^\/api\/admin\//.test(path)) return [''];
  return ['pkt:', 'con:', 'sq:'];
}
