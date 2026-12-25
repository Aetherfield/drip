// Markdown to tokens. Md.svelte draws them itself, so nothing anybody writes ever becomes HTML.
import { lexer, type Token } from 'marked';
export type T = Token & { tokens?: T[]; items?: T[] };
export const parse = (s: string): T[] => lexer(s, { gfm: true, breaks: true }) as T[];

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', le: '≤', ge: '≥', ne: '≠', times: '×', hellip: '…' };
export const plain = (s: string) => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (all, d, x, n) => {
  if (n) return NAMED[n] ?? all;
  const c = d ? Number(d) : parseInt(x, 16);
  return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : all;
});
export function link(href: string): string | null {
  try { const u = new URL(plain(href)); return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null; } catch { return null; }
}
/** Pictures come from elsewhere. One from this site would be a request in the reader's name. */
export function picture(href: string): string | null {
  try { const u = new URL(plain(href)); return u.protocol === 'https:' && u.hostname !== location.hostname && !u.username ? u.href : null; } catch { return null; }
}
