// Amounts are integer cents (分). 1💧 = 100.

export const CENT = 100;

/** "12.5" / "12.50" / "12" -> 1250. Returns null for anything else. */
export function parseAmount(input: string): number | null {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!m) return null;
  return Number(m[1]) * CENT + Number((m[2] ?? '').padEnd(2, '0'));
}

export function formatAmount(cents: number | bigint): string {
  const n = BigInt(cents);
  const sign = n < 0n ? '-' : '';
  const a = n < 0n ? -n : n;
  return `${sign}${a / 100n}.${(a % 100n).toString().padStart(2, '0')}`;
}

/** The next number below 2^32. Another source than the machine's own makes a split that can be made again (draw.ts). */
export type Next = () => number;
const fresh: Next = () => crypto.getRandomValues(new Uint32Array(1))[0];
function randomInt(maxExclusive: number, next: Next = fresh): number {
  const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
  let x: number;
  do x = next(); while (x >= limit);
  return x % maxExclusive;
}

/** One 红包 holds at most this much (分). It also keeps every number below inside randomInt's range. */
export const MAX_TOTAL = 1_000_000 * CENT;

export type Rule = { name: 'double' } | { name: 'band'; spread: number } | { name: 'cut' };

/**
 * Split total into count shares, each >= 1 分, summing exactly to total.
 * equal: the remainder goes one 分 at a time to the first shares.
 * lucky, by rule:
 *  - double: each share is random in [1, 2 × mean of what is left], the last takes the rest.
 *  - band:   every share stays within mean ± spread %.
 *  - cut:    cut the total at count - 1 random points. The widest spread: a few big ones, many small.
 * Lucky shares are shuffled, so arriving early or late makes no difference.
 */
export function split(total: number, count: number, kind: 'lucky' | 'equal', rule: Rule = { name: 'double' }, next: Next = fresh): number[] {
  if (!Number.isInteger(total) || !Number.isInteger(count) || count < 1 || total < count || total > MAX_TOTAL) {
    throw new Error('bad split');
  }
  if (kind === 'equal') {
    const base = Math.floor(total / count), rest = total - base * count;
    return Array.from({ length: count }, (_, i) => base + (i < rest ? 1 : 0));
  }
  const out = rule.name === 'band' ? band(total, count, rule.spread, next) : rule.name === 'cut' ? cut(total, count, next) : double(total, count, next);
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1, next);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function double(total: number, count: number, next: Next): number[] {
  const out: number[] = [];
  let left = total;
  for (let n = count; n > 1; n--) {
    const a = 1 + randomInt(Math.max(1, Math.min(left - (n - 1), Math.floor((left / n) * 2))), next);
    out.push(a);
    left -= a;
  }
  out.push(left);
  return out;
}

/** The range band() keeps to. Always wide enough to reach the total, even when the mean is not a whole 分. */
export function bandRange(total: number, count: number, spread: number): [number, number] {
  const mean = total / count;
  return [
    Math.max(1, Math.min(Math.floor(mean), Math.ceil((mean * (100 - spread)) / 100))),
    Math.max(Math.ceil(mean), Math.floor((mean * (100 + spread)) / 100)),
  ];
}

function band(total: number, count: number, spread: number, next: Next): number[] {
  const [lo, hi] = bandRange(total, count, spread);
  const out = Array.from({ length: count }, () => lo + randomInt(hi - lo + 1, next));
  // Independent draws miss the total by a little: spread the difference over everyone by the room they have left.
  let miss = total - out.reduce((a, b) => a + b, 0);
  const up = miss > 0, room = (x: number) => (up ? hi - x : x - lo);
  miss = Math.abs(miss);
  const all = out.reduce((a, x) => a + room(x), 0), want = miss;
  for (let i = 0; i < count && miss > 0; i++) {
    const d = Math.floor((want * room(out[i])) / all);
    out[i] += up ? d : -d;
    miss -= d;
  }
  // Rounding leaves fewer than count 分; one each to whoever still has room.
  while (miss > 0) for (let i = 0; i < count && miss > 0; i++) if (room(out[i]) > 0) { out[i] += up ? 1 : -1; miss--; }
  return out;
}

function cut(total: number, count: number, next: Next): number[] {
  const free = total - count; // everyone already holds 1 分
  const at = Array.from({ length: count - 1 }, () => randomInt(free + 1, next)).sort((a, b) => a - b);
  return [...at, free].map((x, i) => x - (i ? at[i - 1] : 0) + 1);
}

/** 口令 are compared after trimming and NFKC, case kept. */
export async function hashPassword(pw: string): Promise<string> {
  const data = new TextEncoder().encode(pw.trim().normalize('NFKC'));
  const d = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const CODE_CHARS = '23456789abcdefghjkmnpqrstuvwxyz';
export function newCode(len = 8): string {
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_CHARS[randomInt(CODE_CHARS.length)];
  return s;
}
