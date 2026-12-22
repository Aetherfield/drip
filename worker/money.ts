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

function randomInt(maxExclusive: number): number {
  const buf = new Uint32Array(1);
  const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
  do crypto.getRandomValues(buf);
  while (buf[0] >= limit);
  return buf[0] % maxExclusive;
}

/**
 * Split total into count shares, each >= 1 分, summing exactly to total.
 * equal: the remainder goes one 分 at a time to the first shares.
 * lucky: "double the mean" — each share is random in [1, 2 × mean of what is left],
 * the last share takes the rest. Shares are then shuffled.
 */
export function split(total: number, count: number, kind: 'lucky' | 'equal'): number[] {
  if (!Number.isInteger(total) || !Number.isInteger(count) || count < 1 || total < count) {
    throw new Error('bad split');
  }
  const out: number[] = [];
  if (kind === 'equal') {
    const base = Math.floor(total / count);
    let rest = total - base * count;
    for (let i = 0; i < count; i++) out.push(base + (rest-- > 0 ? 1 : 0));
    return out;
  }
  let left = total;
  for (let n = count; n > 1; n--) {
    const max = Math.max(1, Math.min(left - (n - 1), Math.floor((left / n) * 2)));
    const a = 1 + randomInt(max);
    out.push(Math.min(a, left - (n - 1)));
    left -= out[out.length - 1];
  }
  out.push(left);
  for (let i = out.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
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
