// 附带网页: a page of somebody's that stands beside their 红包 (web/src/lib/Attached.svelte). The rules for its address, and
// whether that site lets itself be shown here. Ways and words were learned from lafish's site (docs/attached-page-design.md in LeUKi/hb).
export type Page = { /** null: none, not even the one its 判定器 brings. undefined: that one. */ url: string | null | undefined; auto: boolean };

/** https and a real name; not LINUX DO's, whose name it could borrow, and not ours. Any path, ? and #. */
export function readPage(s: unknown, own: string): string | null {
  if (typeof s !== 'string' || s.length > 500) return null;
  let u: URL;
  try { u = new URL(s.trim()); } catch { return null; }
  const h = u.hostname, mine = new URL(own).hostname;
  if (u.protocol !== 'https:' || u.port || u.username || u.password || h.startsWith('[') || /^[\d.]+$/.test(h) || !h.includes('.') || h.endsWith('.') || /(^|\.)(localhost|local|internal|linux\.do)$/.test(h) || h === mine || h.endsWith(`.${mine}`)) return null;
  return u.href.length <= 500 ? u.href : null;
}

/** What its headers say to being framed by `own`. frame-ancestors, where there is one, counts instead of X-Frame-Options. */
export function framable(h: Headers, own: string): boolean {
  const me = new URL(own), rules = (h.get('Content-Security-Policy') ?? '').split(',').flatMap((p) => p.split(';').map((d) => d.trim().toLowerCase().split(/\s+/)).filter((d) => d[0] === 'frame-ancestors').slice(0, 1));
  const lets = (s: string) => {
    if (s === '*' || s === 'https:') return true;
    const m = /^(?:(https?|\*):\/\/)?(\*\.)?([a-z0-9.-]+)(?::(\d+|\*))?\/?$/.exec(s);
    return !!m && (m[1] === undefined || m[1] === 'https' || m[1] === 'http') && (m[4] === undefined || m[4] === '*' || m[4] === '443') && (m[2] ? me.hostname.endsWith(`.${m[3]}`) : me.hostname === m[3]);
  };
  if (rules.length) return rules.every((r) => r.slice(1).some(lets));
  return !/deny|sameorigin/i.test(h.get('X-Frame-Options') ?? '');
}
/** Asked once by the form. Nothing of the answer but its headers is looked at. */
export async function lookAt(url: string, own: string, f: typeof fetch = fetch): Promise<'yes' | 'no' | 'unknown'> {
  try {
    let at = url;
    for (let i = 0; i < 6; i++) {
      const r = await f(at, { redirect: 'manual', signal: AbortSignal.timeout(5000), headers: { Accept: 'text/html', 'User-Agent': 'drip.abnt.it' } });
      await r.body?.cancel();
      const to = r.status >= 300 && r.status < 400 ? r.headers.get('Location') : null;
      if (!to) return framable(r.headers, own) ? 'yes' : 'no';
      const next = readPage(new URL(to, at).href, own);
      if (!next) return 'unknown';
      at = next;
    }
  } catch { /* nobody there */ }
  return 'unknown';
}

const asked = new Map<number, { until: number; n: number }>();
/** Twenty a minute for a person: nobody shall have other sites asked through here at will. */
export function mayAsk(uid: number, now = Date.now()): boolean {
  if (asked.size > 1000) for (const [k, x] of asked) if (x.until <= now) asked.delete(k);
  const x = asked.get(uid);
  if (!x || x.until <= now) { asked.set(uid, { until: now + 60_000, n: 1 }); return true; }
  return ++x.n <= 20;
}
