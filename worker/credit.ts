// LINUX DO Credit: 转入 (the user pays our Credit app) and 转出 (our app distributes to the user).
// Money rule: 💧 is credited only for what really reaches the merchant account, and a 转出 is
// refunded only once Credit itself says the order does not exist.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Sql } from 'postgres';
import { again } from './core.ts';
import { formatAmount, parseAmount } from './money.ts';
import { heldFor, traceDisputes } from './trace.ts';

const BASE = 'https://credit.linux.do';
export const SUBMIT_URL = `${BASE}/epay/pay/submit.php`;

export type Merchant = {
  pid: string | null; secretEnc: string | null; feeIn: number; feeOut: number;
  dailyOut: number; minAmount: number; depositOn: boolean; withdrawOn: boolean;
};

export async function getMerchant(sql: Sql): Promise<Merchant> {
  const [m] = await sql`select * from merchant`;
  return {
    pid: m.pid, secretEnc: m.secret_enc, feeIn: m.fee_in, feeOut: m.fee_out,
    dailyOut: Number(m.daily_out), minAmount: Number(m.min_amount), depositOn: m.deposit_on, withdrawOn: m.withdraw_on,
  };
}

/** Credit's fee: amount × rate, rounded half up to 分, taken from the receiver. */
export const feeOf = (cents: number, percent: number) => Math.floor((cents * percent + 50) / 100);

// ---------- the app secret, encrypted at rest ----------
async function aesKey(sessionSecret: string) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(sessionSecret), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: new TextEncoder().encode('drip/merchant-secret/v1') },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function sealSecret(sessionSecret: string, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(sessionSecret), new TextEncoder().encode(plain));
  return `${Buffer.from(iv).toString('base64')}.${Buffer.from(ct).toString('base64')}`;
}
export async function openSecret(sessionSecret: string, sealed: string): Promise<string> {
  const [iv, ct] = sealed.split('.').map((s) => Buffer.from(s, 'base64'));
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(sessionSecret), ct));
}

// ---------- epay signature ----------
export function epaySign(params: Record<string, string>, secret: string): string {
  const s = Object.keys(params).filter((k) => k !== 'sign' && k !== 'sign_type' && params[k] !== '').sort()
    .map((k) => `${k}=${params[k]}`).join('&');
  return createHash('md5').update(s + secret).digest('hex');
}
export function epayVerify(params: Record<string, string>, secret: string): boolean {
  const a = Buffer.from(epaySign(params, secret)), b = Buffer.from((params.sign ?? '').toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Opens a sealed secret. */
type Open = (sealed: string) => Promise<string>;
/** Orders from before `pid` was written belong to the current app. */
const appOfOrder = (sql: Sql) => sql`credit_apps a on a.pid = coalesce(o.pid, (select pid from merchant))`;
/** The app an order was made with, which may not be the one in use now. */
export async function orderApp(sql: Sql, id: string): Promise<{ pid: string; secretEnc: string } | null> {
  const [r] = await sql`select a.pid, a.secret_enc from credit_orders o join ${appOfOrder(sql)} where o.id = ${id}`;
  return r ? { pid: r.pid, secretEnc: r.secret_enc } : null;
}
/** Keep an app's key for as long as its orders may be asked about. */
export async function rememberApp(sql: Sql) {
  await sql`
    insert into credit_apps (pid, secret_enc) select pid, secret_enc from merchant where pid is not null and secret_enc is not null
    on conflict (pid) do update set secret_enc = excluded.secret_enc, updated_at = now()`;
}

const newOrderId = (dir: 'in' | 'out') => `drip_${dir}_${crypto.randomUUID().replaceAll('-', '')}`;

// ---------- 转入 ----------
/** null = too many unpaid ones open. */
export async function createDeposit(sql: Sql, m: Merchant, secret: string, userId: number, gross: number, origin: string, /** The order it is to pay, see cashier.ts. */ payFor: string | null = null) {
  const id = newOrderId('in');
  const net = gross - feeOf(gross, m.feeIn);
  // Counted while the person's row is held, so a burst cannot open more than the limit.
  const ok = await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    await t`select 1 from users where id = ${userId} for update`;
    if (await unpaidDeposits(t, userId) >= MAX_UNPAID) return false;
    await t`insert into credit_orders (id, user_id, dir, gross, net, pid, pay_for, waiting) values (${id}, ${userId}, 'in', ${gross}, ${net}, ${m.pid}, ${payFor}, ${payFor !== null})`;
    return true;
  });
  if (!ok) return null;
  const fields: Record<string, string> = {
    pid: m.pid!, type: 'epay', out_trade_no: id, name: 'Drip 雨额转入', money: formatAmount(gross),
    notify_url: `${origin}/api/credit/notify`, return_url: payFor ? `${origin}/pay/${payFor}` : `${origin}/wallet`,
  };
  fields.sign = epaySign(fields, secret);
  fields.sign_type = 'MD5';
  return { id, action: SUBMIT_URL, fields };
}

/** Unpaid 转入 cost a lookup each, so one person keeps only a few open. */
export const MAX_UNPAID = 5;
export async function unpaidDeposits(sql: Sql, userId: number): Promise<number> {
  const [r] = await sql`select count(*)::int as n from credit_orders where user_id = ${userId} and dir = 'in' and status = 'pending' and created_at > now() - interval '1 hour'`;
  return r.n;
}

/** Credit a paid 转入 exactly once. True when this call did it. */
export async function settleDeposit(sql: Sql, id: string, paid: number, tradeNo: string): Promise<boolean> {
  const rows = await sql`
    with o as (
      update credit_orders set status = 'done', done_at = now(), trade_no = ${tradeNo}
      where id = ${id} and dir = 'in' and status = 'pending' and gross = ${paid}
      returning user_id, net
    ), w as (
      update wallets set balance = balance + o.net from o where wallets.user_id = o.user_id
      returning wallets.user_id, wallets.balance
    )
    insert into ledger (user_id, delta, balance_after, kind, ref)
    select o.user_id, o.net, w.balance, 'deposit', ${id} from o, w returning id`;
  return rows.length > 0;
}

// ---------- 转出 ----------
/** Credit counts the day in Beijing time. */
export const today = (sql: Sql) => sql`(date_trunc('day', now() at time zone 'Asia/Shanghai') at time zone 'Asia/Shanghai')`;

export async function withdrawnToday(sql: Sql): Promise<number> {
  const [r] = await sql`
    select (
      (select coalesce(sum(gross), 0) from credit_orders where dir = 'out' and status <> 'failed' and created_at >= ${today(sql)})
      -- LDC 红包 paid from the same app use up the same daily limit
      + (select coalesce(sum(o.amount), 0) from payouts o join packets p on p.id = o.packet_id
         where o.status in ('pending', 'done') and o.created_at >= ${today(sql)} and p.pid = (select pid from merchant))
    )::bigint as n`;
  return Number(r.n);
}

export type WithdrawStart = { ok: true; id: string; net: number } | { ok: false; reason: 'off' | 'min' | 'daily' | 'balance' | 'frozen' | 'held' | 'retry' };

/** Take the 💧 and record the order. Locking the merchant row makes the daily cap exact. */
/**
 * Frozen 💧 stays in the wallet (trace.ts). It is asked for once the wallet is locked, so none can arrive in between.
 * `pid`: the app that will pay. If the owner has switched since, nothing starts: an order must be looked up at the app that paid it.
 */
export async function startWithdraw(sql: Sql, userId: number, gross: number, pid?: string): Promise<WithdrawStart> {
  const id = newOrderId('out');
  return sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [m] = await t`select pid, fee_out, daily_out, min_amount, withdraw_on from merchant for update`;
    if (!m.withdraw_on) return { ok: false, reason: 'off' } as const;
    if (pid !== undefined && m.pid !== pid) return { ok: false, reason: 'retry' } as const;
    const net = gross - feeOf(gross, m.fee_out);
    if (gross < Number(m.min_amount) || net < 1) return { ok: false, reason: 'min' } as const;
    if (await withdrawnToday(t) + gross > Number(m.daily_out)) return { ok: false, reason: 'daily' } as const;
    const [mine] = await t`select owed from wallets where user_id = ${userId} for update`;
    const held = await heldFor(t, userId);
    if (Number(mine?.owed) > 0) return { ok: false, reason: 'frozen' } as const;
    const [w] = await t`update wallets set balance = balance - ${gross} where user_id = ${userId} and balance >= ${gross + held} and owed = 0 returning balance`;
    if (!w) {
      const [b] = await t`select balance >= ${gross} as enough, owed > 0 as owes from wallets where user_id = ${userId}`;
      return { ok: false, reason: b?.owes ? 'frozen' : b?.enough ? 'held' : 'balance' } as const;
    }
    await t`insert into credit_orders (id, user_id, dir, gross, net, pid) values (${id}, ${userId}, 'out', ${gross}, ${net}, ${m.pid})`;
    await t`insert into ledger (user_id, delta, balance_after, kind, ref) values (${userId}, ${-gross}, ${w.balance}, 'withdraw', ${id})`;
    return { ok: true, id, net } as const;
  }) as Promise<WithdrawStart>;
}

export async function finishWithdraw(sql: Sql, id: string, tradeNo: string) {
  await sql`update credit_orders set status = 'done', done_at = now(), trade_no = ${tradeNo} where id = ${id} and dir = 'out' and status = 'pending'`;
}

/** Give the 💧 back, once. */
export async function failWithdraw(sql: Sql, id: string, note: string) {
  await sql`
    with o as (
      update credit_orders set status = 'failed', done_at = now(), note = ${note.slice(0, 200)}
      where id = ${id} and dir = 'out' and status = 'pending' returning user_id, gross
    ), w as (
      update wallets set balance = balance + o.gross from o where wallets.user_id = o.user_id
      returning wallets.user_id, wallets.balance
    )
    insert into ledger (user_id, delta, balance_after, kind, ref)
    select o.user_id, o.gross, w.balance, 'withdraw', ${id} from o, w`;
}

// ---------- 争议 ----------
/**
 * A paid 转入 is no longer "paid" at Credit: disputed or refunded. Credit takes the full amount back
 * from the merchant, fee included, so the user gives back `gross`, not the smaller `net` they got.
 */
export async function takeBack(sql: Sql, id: string): Promise<boolean> {
  return again(() => sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [o] = await t`
      update credit_orders set status = 'disputed', disputed_at = now(), checked_at = now()
      where id = ${id} and dir = 'in' and status = 'done' and rejected_at is null returning user_id, gross`;
    if (!o) return false;
    // 红包 before the wallet, the order in which closing one locks them.
    await t`select 1 from packets where sender_id = ${o.user_id} and currency = 'drip' and refunded_at is null and expires_at > now() order by id for update`;
    const [w] = await t`select balance from wallets where user_id = ${o.user_id} for update`;
    // 💧 frozen here for somebody else's dispute is not theirs to pay with.
    const gross = Number(o.gross), take = Math.min(Math.max(0, Number(w.balance) - await heldFor(t, Number(o.user_id))), gross);
    await t`update wallets set balance = balance - ${take}, owed = owed + ${gross - take} where user_id = ${o.user_id}`;
    if (take) await t`insert into ledger (user_id, delta, balance_after, kind, ref) values (${o.user_id}, ${-take}, ${Number(w.balance) - take}, 'dispute', ${id})`;
    // Shares nobody took yet come back to pay the debt (the refund cron returns them).
    if (gross > take) await t`update packets set expires_at = now() where sender_id = ${o.user_id} and currency = 'drip' and refunded_at is null and expires_at > now()`;
    return true;
  }) as Promise<boolean>);
}

/** The payer withdrew the dispute and the order is paid again, or the owner refused it (`rejected`): undo takeBack. */
export async function giveBack(sql: Sql, id: string, rejected = false): Promise<boolean> {
  return sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [o] = await t`
      update credit_orders set status = 'done', disputed_at = null, released_at = null, checked_at = now(), rejected_at = case when ${rejected} then now() end
      where id = ${id} and dir = 'in' and status = 'disputed' returning user_id, gross`;
    if (!o) return false;
    const [w] = await t`select balance, owed from wallets where user_id = ${o.user_id} for update`;
    const off = Math.min(Number(w.owed), Number(o.gross)), back = Number(o.gross) - off;
    await t`update wallets set balance = balance + ${back}, owed = owed - ${off} where user_id = ${o.user_id}`;
    if (back) await t`insert into ledger (user_id, delta, balance_after, kind, ref) values (${o.user_id}, ${back}, ${Number(w.balance) + back}, 'dispute', ${id})`;
    return true;
  }) as Promise<boolean>;
}

/** Whatever has come in since pays off what is owed, except 💧 that is frozen here for somebody else. */
export async function collectOwed(sql: Sql) {
  const debtors = await sql`select user_id from wallets where owed > 0 and balance > 0 order by user_id`;
  if (!debtors.length) return;
  const cases = await traceDisputes(sql);
  for (const { user_id } of debtors) await again(() => sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [w] = await t`select balance, owed from wallets where user_id = ${user_id} for update`;
    const take = Math.min(Number(w.owed), Number(w.balance) - await heldFor(t, Number(user_id), {}, cases));
    if (take <= 0) return;
    await t`update wallets set balance = balance - ${take}, owed = owed - ${take} where user_id = ${user_id}`;
    await t`insert into ledger (user_id, delta, balance_after, kind, ref) values (${user_id}, ${-take}, ${Number(w.balance) - take}, 'dispute', null)`;
  }));
}

/** Look at paid 转入 again. Credit reports 1 only while an order is paid, so 0 means disputed or refunded. */
export async function watchDeposits(sql: Sql, open: Open, opt: { userId?: number; limit: number }, f: typeof fetch = fetch) {
  const rows = await sql`
    select o.id, o.status, a.pid, a.secret_enc from credit_orders o join ${appOfOrder(sql)}
    where o.dir = 'in' and o.status in ('done', 'disputed') and o.rejected_at is null and o.done_at > now() - interval '15 days'
      and (${opt.userId ?? null}::bigint is null or o.user_id = ${opt.userId ?? null})
    order by o.checked_at nulls first limit ${opt.limit}`;
  await Promise.all(rows.map(async (o) => {
    const q = await queryOrder(o.pid, await open(o.secret_enc), o.id, f);
    if (q.state === 'unpaid' && o.status === 'done') await takeBack(sql, o.id);
    else if (q.state === 'paid' && o.status === 'disputed') await giveBack(sql, o.id);
    else await sql`update credit_orders set checked_at = now() where id = ${o.id}`;
  }));
}

/**
 * How much LDC the merchant account must hold. Every 💧 can be asked for, and Credit takes exactly
 * that much per 转出; a disputed order can still be pulled back in full for some days.
 */
export async function reserve(sql: Sql) {
  const [r] = await sql`
    select (select coalesce(sum(balance), 0) from wallets)::bigint as wallets,
      (select coalesce(sum(s.amount), 0) from shares s join packets p on p.id = s.packet_id where s.taker_id is null and p.refunded_at is null and p.currency = 'drip')::bigint as packets,
      (select coalesce(sum(gross), 0) from credit_orders where dir = 'out' and status = 'pending')::bigint as sending,
      (select coalesce(sum(gross), 0) from credit_orders where status = 'disputed' and disputed_at > now() - interval '8 days')::bigint as disputed,
      (select coalesce(sum(owed), 0) from wallets)::bigint as owed,
      (select daily_out from merchant)::bigint as cap`;
  const n = { wallets: Number(r.wallets), packets: Number(r.packets), sending: Number(r.sending), disputed: Number(r.disputed), owed: Number(r.owed) };
  const total = n.wallets + n.packets + n.sending + n.disputed;
  // Today's 转出 come out of 可用 only; a refund does too.
  const out = Math.min(n.wallets + n.packets, Math.max(0, Number(r.cap) - await withdrawnToday(sql)));
  return { ...n, total, available: out + n.sending + n.disputed };
}

// ---------- talking to Credit ----------
export type Remote = { state: 'paid'; money: number; tradeNo: string } | { state: 'unpaid' } | { state: 'missing' } | { state: 'unknown'; why: string };

export async function queryOrder(pid: string, secret: string, id: string, f: typeof fetch = fetch): Promise<Remote> {
  try {
    const u = `${BASE}/epay/api.php?${new URLSearchParams({ act: 'order', pid, key: secret, out_trade_no: id })}`;
    const r = await f(u, { redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' } });
    const d = (await r.json().catch(() => null)) as any;
    if (r.status === 404 && d?.code === -1) return { state: 'missing' };
    if (r.status !== 200 || d?.code !== 1 || d.out_trade_no !== id) return { state: 'unknown', why: `HTTP ${r.status} ${typeof d?.msg === 'string' ? d.msg : ''}`.trim() };
    // Taking 💧 back hangs on this: only a plain 0 means not paid.
    if (String(d.status) === '0') return { state: 'unpaid' };
    if (String(d.status) !== '1') return { state: 'unknown', why: 'bad status' };
    const money = parseAmount(String(d.money));
    return money ? { state: 'paid', money, tradeNo: String(d.trade_no) } : { state: 'unknown', why: 'bad money' };
  } catch (e) {
    return { state: 'unknown', why: e instanceof Error ? e.name : 'network' };
  }
}

/** Give a paid order back to its buyer, all of it. */
export async function refundAtCredit(pid: string, secret: string, tradeNo: string, amount: number, f: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; msg: string }> {
  try {
    const r = await f(`${BASE}/epay/api.php`, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' }, body: new URLSearchParams({ act: 'refund', pid, key: secret, trade_no: tradeNo, money: formatAmount(amount) }) });
    const d = (await r.json().catch(() => null)) as any;
    return r.status === 200 && d?.code === 1 ? { ok: true } : { ok: false, msg: typeof d?.msg === 'string' && d.msg ? d.msg : `HTTP ${r.status}` };
  } catch (e) { return { ok: false, msg: e instanceof Error ? e.name : 'network' }; }
}

/** Send a 转出. "sent" needs a trade number; every other answer is checked by queryOrder before any refund. */
export async function distribute(pid: string, secret: string, o: { id: string; userId: number; username: string; gross: number; remark?: string }, f: typeof fetch = fetch)
  : Promise<{ sent: true; tradeNo: string } | { sent: false; answered: boolean; msg: string }> {
  try {
    const r = await f(`${BASE}/lpay/distribute`, {
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Basic ${Buffer.from(`${pid}:${secret}`).toString('base64')}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      // amount as a bare JSON number with two decimals, never a float we computed
      body: `{"user_id":${o.userId},"username":${JSON.stringify(o.username)},"amount":${formatAmount(o.gross)},"out_trade_no":${JSON.stringify(o.id)},"remark":${JSON.stringify(o.remark ?? 'Drip 雨额转出')}}`,
    });
    const d = (await r.json().catch(() => null)) as any;
    if (r.status === 200 && d?.data?.trade_no && d.data.out_trade_no === o.id) return { sent: true, tradeNo: String(d.data.trade_no) };
    // A JSON error with a message is Credit's own refusal: the request is over, nothing is in flight.
    const refused = (r.status === 400 || r.status === 401) && typeof d?.error_msg === 'string' && d.error_msg !== '';
    return { sent: false, answered: refused, msg: refused ? d.error_msg : `HTTP ${r.status}` };
  } catch (e) {
    return { sent: false, answered: false, msg: e instanceof Error ? e.name : 'network' };
  }
}

export type PayoutResult = { status: 'done' | 'failed' | 'pending'; note?: string };

export async function payOut(sql: Sql, pid: string, secret: string, o: { id: string; userId: number; username: string; gross: number }, f: typeof fetch = fetch): Promise<PayoutResult> {
  const r = await distribute(pid, secret, o, f);
  if (r.sent) { await finishWithdraw(sql, o.id, r.tradeNo); return { status: 'done' }; }
  console.error('credit distribute', o.id, r.msg.slice(0, 200));
  const q = await queryOrder(pid, secret, o.id, f);
  if (q.state === 'paid') { await finishWithdraw(sql, o.id, q.tradeNo); return { status: 'done' }; }
  // 401 means the key is wrong, so the query cannot answer either; the refusal itself is the proof.
  if (r.answered && (q.state === 'missing' || r.msg === '认证失败')) { await failWithdraw(sql, o.id, r.msg); return { status: 'failed', note: r.msg }; }
  return { status: 'pending', note: r.msg };
}

/**
 * Cron: ask Credit about orders that never got a clear answer. 转出 go first: that is someone's 💧 on hold,
 * and anybody can pile up 转入 they never pay.
 */
export async function reconcile(sql: Sql, open: Open, f: typeof fetch = fetch) {
  const stuck = (dir: 'in' | 'out', limit: number) => sql`
    select o.id, o.dir, a.pid, a.secret_enc from credit_orders o join ${appOfOrder(sql)}
    where o.status = 'pending' and o.dir = ${dir} and o.created_at < now() - interval '5 minutes'
      and (o.dir = 'out' or o.created_at > now() - interval '1 day')
    -- one of each person's before a second of anybody's, so nobody can fill the queue
    order by row_number() over (partition by o.user_id order by o.checked_at nulls first, o.created_at desc), o.checked_at nulls first, o.created_at limit ${limit}`;
  const out = await stuck('out', 7);
  for (const o of [...out, ...await stuck('in', 10 - out.length)]) {
    const q = await queryOrder(o.pid, await open(o.secret_enc), o.id, f);
    if (q.state === 'paid') o.dir === 'in' ? await settleDeposit(sql, o.id, q.money, q.tradeNo) : await finishWithdraw(sql, o.id, q.tradeNo);
    else if (q.state === 'missing' && o.dir === 'out') await failWithdraw(sql, o.id, 'Credit 没有收到这笔转出');
    else await sql`update credit_orders set checked_at = now() where id = ${o.id}`;
  }
}
