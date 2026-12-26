// 三方积分: 红包 in another site's points. That site keeps them; Drip asks it, with a key of the sender's, to move them to whoever
// won some. The protocol is lafish's (docs/third-party-points-design.md in LeUKi/hb, version 1); open.ts is its other side.
import type { Sql } from 'postgres';

export type Points = { id: string; name: string; unit: string; /** The smallest amount, in 0.01. */ step: number; url: string };
/** What a packet's row brings along (joined as below) to write its amounts. */
export type Money = { currency: string; unit?: string | null; step?: unknown; points_name?: string | null; points_url?: string | null };
export const pointsCols = (sql: Sql) => sql`pt.name as points_name, pt.unit, pt.step, pt.url as points_url`;

const decimals = (step: number) => (step % 100 === 0 ? 0 : step % 10 === 0 ? 1 : 2);
/** In cents: "12.50", and for points with as many decimals as their smallest amount has. */
export function shownAmount(cents: number | bigint | string, m: Money = { currency: 'drip' }): string {
  const n = BigInt(cents), a = n < 0n ? -n : n, d = m.currency === 'points' ? decimals(Number(m.step ?? 1)) : 2;
  return `${n < 0n ? '-' : ''}${a / 100n}${d ? `.${(a % 100n).toString().padStart(2, '0').slice(0, d)}` : ''}`;
}
export const stepText = (step: number) => shownAmount(step, { currency: 'points', step });
/** For the pages. */
export const aboutPoints = (m: Money) => (m.currency === 'points' && m.unit ? { name: m.points_name!, unit: m.unit, step: Number(m.step), host: new URL(m.points_url!).host } : null);

/** Where such a site may be: https, a real name, not ours and not LINUX DO's. */
export function readUrl(s: unknown, own: string): string | null {
  if (typeof s !== 'string' || s.length > 200) return null;
  let u: URL;
  try { u = new URL(s.trim()); } catch { return null; }
  const h = u.hostname;
  if (u.protocol !== 'https:' || u.port || u.username || u.password || u.search || u.hash || /^[\d.]+$/.test(h) || h.startsWith('[') || !h.includes('.') || h.endsWith('.') || /(^|\.)(localhost|local|internal|linux\.do)$/.test(h) || h === own) return null;
  return `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
}

type Said = { result: string; [k: string]: any };
/** One call. null: no answer that can be read, so nobody knows whether anything happened. */
export async function ask(url: string, key: string, what: 'balance' | 'transfer' | 'query', body: object, f: typeof fetch = fetch): Promise<Said | null> {
  try {
    const r = await f(`${url}/${what}`, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json', 'Hb-Points-Protocol': '1', 'User-Agent': 'drip.abnt.it' }, body: JSON.stringify(body) });
    if (r.status >= 300 && r.status < 400) { await r.body?.cancel(); return null; }
    const text = await upTo(r, 65_536), d = text === null ? null : JSON.parse(new TextDecoder().decode(text));
    return d && typeof d === 'object' && typeof d.result === 'string' ? d : null;
  } catch { return null; }
}
/** The body, or null if it is longer. */
export async function upTo(r: Response, most: number): Promise<Uint8Array | null> {
  const reader = r.body?.getReader(), parts: Uint8Array[] = [];
  let n = 0;
  if (!reader) return new Uint8Array(0);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((n += value.length) > most) { await reader.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const p of parts) { all.set(p, at); at += p.length; }
  return all;
}
const cents = (v: unknown) => (typeof v === 'string' && /^\d{1,30}$/.test(v) ? Math.min(Number(v), Number.MAX_SAFE_INTEGER) : null);
/** Whose key it is and what can be spent with it. */
export async function balanceAt(url: string, key: string, f?: typeof fetch): Promise<{ id: number; username: string; available: number } | 'key' | null> {
  const r = await ask(url, key, 'balance', {}, f);
  if (r?.result === 'key_invalid') return 'key';
  const available = cents(r?.available), id = Number(r?.account?.id);
  if (r?.result !== 'ok' || available === null || !Number.isSafeInteger(id)) return null;
  return { id, username: String(r.account.username ?? id).replace(/[\0-\x1f]/g, '').slice(0, 60), available };
}

type Sent = { state: 'paid'; tradeNo: string } | { state: 'no'; why: string } | { state: 'unknown'; why: string };
/** These words are also what LDC 红包 know of (ldc.ts): the first two are about the sender. */
const WHY: Record<string, string> = { insufficient: '余额不足', key_invalid: '认证失败', no_recipient: '收款人不存在', not_allowed: '对方网站不允许', bad_request: '对方网站说参数不对', conflict: '对方网站说单号重复了' };
export async function transferAt(url: string, key: string, o: { id: string; userId: number; username: string; amount: number; remark: string }, f?: typeof fetch): Promise<Sent> {
  const right = (r: Said | null) => r?.result === 'ok' && String(r.amount) === String(o.amount) && Number(r.to?.id) === o.userId;
  const r = await ask(url, key, 'transfer', { out_trade_no: o.id, to: { id: o.userId, username: o.username }, amount: String(o.amount), remark: o.remark }, f);
  if (right(r)) return { state: 'paid', tradeNo: String(r!.trade_no ?? '').slice(0, 100) };
  if (r && r.result !== 'ok') return Object.hasOwn(WHY, r.result) ? { state: 'no', why: WHY[r.result] } : { state: 'unknown', why: '对方网站的回答看不懂' };
  const q = await ask(url, key, 'query', { out_trade_no: o.id }, f);
  if (right(q)) return { state: 'paid', tradeNo: String(q!.trade_no ?? '').slice(0, 100) };
  return { state: 'unknown', why: '对方网站没回答' };
}

export type Step = { name: string; ok: boolean; said: string };
/** 接口测试: what lafish asks of such a site too. It really costs one smallest amount. Stops at the first that is wrong. */
export async function testPoints(url: string, key: string, step: number, to: number, f?: typeof fetch): Promise<Step[]> {
  const out: Step[] = [], no = () => `drip_test_${crypto.randomUUID().replaceAll('-', '')}`, first = no();
  const go = async (name: string, what: Parameters<typeof ask>[2], body: object, good: (r: Said) => boolean, k = key) => {
    const r = await ask(url, k, what, body, f), ok = !!r && good(r);
    out.push({ name, ok, said: r ? JSON.stringify(r).slice(0, 300) : '没回答' });
    return ok ? r : null;
  };
  const move = (id: string, amount: number, who = to) => ({ out_trade_no: id, to: { id: who, username: 'test' }, amount: String(amount), remark: 'Drip 接口测试' });
  const fits = (r: Said) => r.result === 'ok' && String(r.amount) === String(step) && Number(r.to?.id) === to;
  if (!(await go('错的密钥要被认出来', 'balance', {}, (r) => r.result === 'key_invalid', `${no()}`))) return out;
  const had = await go('查余额', 'balance', {}, (r) => r.result === 'ok' && cents(r.available) !== null && Number.isSafeInteger(Number(r.account?.id)));
  if (!had) return out;
  if (!(await go('没发过的单查不到', 'query', { out_trade_no: no() }, (r) => r.result === 'not_found'))) return out;
  const sent = await go('发一个最小单位', 'transfer', move(first, step), (r) => fits(r) && !!r.trade_no);
  if (!sent) return out;
  if (!(await go('查得到这一笔', 'query', { out_trade_no: first }, (r) => fits(r) && String(r.trade_no) === String(sent.trade_no)))) return out;
  if (!(await go('同一单再发，不会转两次', 'transfer', move(first, step), (r) => fits(r) && String(r.trade_no) === String(sent.trade_no)))) return out;
  // To oneself nothing changes.
  const less = Number(had.account.id) === to ? 0 : step;
  if (!(await go('余额正好少一个最小单位', 'balance', {}, (r) => r.result === 'ok' && cents(r.available) === cents(had.available)! - less))) return out;
  if (!(await go('同一单换个数量要被拒绝', 'transfer', move(first, step * 2), (r) => r.result === 'conflict'))) return out;
  const nobody = no();
  if (!(await go('没有这个收款人', 'transfer', move(nobody, step, 9_000_000_000_000 + Math.floor(Math.random() * 1e9)), (r) => r.result === 'no_recipient'))) return out;
  if (!(await go('那一笔没有建单', 'query', { out_trade_no: nobody }, (r) => r.result === 'not_found'))) return out;
  const huge = no(), most = Math.floor(Number.MAX_SAFE_INTEGER / step) * step;
  if (!(await go('余额不够要被拒绝', 'transfer', move(huge, most), (r) => r.result === 'insufficient' || r.result === 'bad_request'))) return out;
  if (!(await go('那一笔也没有建单', 'query', { out_trade_no: huge }, (r) => r.result === 'not_found'))) return out;
  if (step > 1) await go('不是最小单位的倍数要被拒绝', 'transfer', move(no(), step + 1), (r) => r.result === 'bad_request');
  return out;
}

export const pointsOf = async (sql: Sql, id: string): Promise<Points | null> => {
  const [p] = /^[0-9a-f-]{36}$/.test(id) ? await sql`select id, name, unit, step, url from points where id = ${id} and on_` : [];
  return p ? { id: p.id, name: p.name, unit: p.unit, step: Number(p.step), url: p.url } : null;
};
/** What this person's 红包 in these points may still have to pay. */
export async function promised(sql: Sql, uid: number, points: string): Promise<number> {
  const [r] = await sql`
    select (select coalesce(sum(s.amount), 0) from shares s join packets p on p.id = s.packet_id where p.sender_id = ${uid} and p.points_id = ${points} and p.refunded_at is null and s.taker_id is null)
      + (select coalesce(sum(o.amount), 0) from payouts o join packets p on p.id = o.packet_id where p.sender_id = ${uid} and p.points_id = ${points} and o.status in ('pending', 'failed') and p.secret_enc is not null) as n`;
  return Number(r.n);
}
