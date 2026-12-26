// 💧 for other sites.
//  - 密钥: a site holding a user's key moves that user's 💧 to other Drip users (lafish 三方积分, protocol 1).
//  - 收款应用: a site sends its visitor here to pay 💧 to the app's owner, epay style.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Sql } from 'postgres';
import { epaySign, epayVerify, today } from './credit.ts';
import { formatAmount, parseAmount } from './money.ts';
import { heldFor } from './trace.ts';
import { draw, lockWallets, readPromo, room } from './promo.ts';

const hex = () => crypto.randomUUID().replaceAll('-', '');
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Run a money transaction again when it lost a race: a deadlock, or the same number arriving twice at once. */
async function settled<T>(sql: Sql, f: (t: Sql) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return (await sql.begin((tx) => f(tx as unknown as Sql))) as T; }
    catch (e: any) { if (i >= 3 || !['40P01', '23505'].includes(e?.code)) throw e; }
  }
}

type Move = { from: number; to: number; amount: number; via: 'points' | 'pay' | 'refund' | 'promo' | 'send'; remark: string; keyId?: string; outTradeNo?: string; /** The transfer this one gives back. */ undoes?: string };
/** Move 💧 inside a transaction: wallets in id order, two ledger rows, one transfer. To oneself: the record alone. */
async function move(t: Sql, m: Move): Promise<{ ok: true; id: string } | { ok: false; reason: 'balance' | 'held' | 'frozen' | 'no_recipient' }> {
  const ws = await t`select user_id, balance, owed from wallets where user_id = ${m.from} or user_id = ${m.to} order by user_id for update`;
  const from = ws.find((w) => Number(w.user_id) === m.from);
  if (!ws.some((w) => Number(w.user_id) === m.to)) return { ok: false, reason: 'no_recipient' };
  if (!from || Number(from.owed) > 0) return { ok: false, reason: 'frozen' };
  if (BigInt(from.balance) < BigInt(m.amount)) return { ok: false, reason: 'balance' };
  // Frozen 💧 stays, unless it goes back to the very person whose dispute froze it.
  if (m.from !== m.to && BigInt(from.balance) < BigInt(m.amount + (await heldFor(t, m.from, { to: m.to, undoes: m.undoes })))) return { ok: false, reason: 'held' };
  const id = `drip_t_${hex()}`;
  await t`insert into transfers (id, from_id, to_id, amount, via, key_id, out_trade_no, remark, undoes)
    values (${id}, ${m.from}, ${m.to}, ${m.amount}, ${m.via}, ${m.keyId ?? null}, ${m.outTradeNo ?? null}, ${m.remark}, ${m.undoes ?? null})`;
  if (m.from !== m.to) await t`
    with a as (update wallets set balance = balance - ${m.amount} where user_id = ${m.from} returning user_id, balance),
         b as (update wallets set balance = balance + ${m.amount} where user_id = ${m.to} returning user_id, balance)
    insert into ledger (user_id, delta, balance_after, kind, ref)
    select user_id, ${-m.amount}::bigint, balance, 'transfer_out', ${id} from a
    union all select user_id, ${m.amount}::bigint, balance, 'transfer_in', ${id} from b`;
  return { ok: true, id };
}

// ---------- 密钥 ----------
export const MAX_KEYS = 10;
export async function createKey(sql: Sql, userId: number, name: string, dailyLimit: number | null): Promise<string | null> {
  const key = `drip_${hex()}${hex()}`;
  const rows = await sql`
    insert into api_keys (user_id, hash, tail, name, daily_limit)
    select ${userId}, ${sha256(key)}, ${key.slice(-4)}, ${name}, ${dailyLimit}::bigint
    where (select count(*) from api_keys where user_id = ${userId} and revoked_at is null) < ${MAX_KEYS} returning id`;
  return rows.length ? key : null;
}

type Key = { id: string; userId: number; username: string; available: bigint };
/** The key's account and what it may still send: the balance, or less when the key has a daily limit. Nothing for a banned account. */
async function readKey(t: Sql, key: string): Promise<Key | null> {
  if (!/^drip_[0-9a-f]{64}$/.test(key)) return null;
  const [k] = await t`
    select k.id, k.user_id, k.daily_limit, u.username, u.banned_at is not null as banned, w.balance, w.owed,
      case when k.daily_limit is null then 0 else
        (select coalesce(sum(amount), 0) from transfers where key_id = k.id and to_id <> from_id and created_at >= ${today(t)}) end::bigint as used
    from api_keys k join users u on u.id = k.user_id join wallets w on w.user_id = k.user_id
    where k.hash = ${sha256(key)} and k.revoked_at is null`;
  if (!k) return null;
  let available = Number(k.owed) > 0 || k.banned ? 0n : BigInt(k.balance) - BigInt(await heldFor(t, Number(k.user_id)));
  if (available < 0n) available = 0n;
  if (k.daily_limit !== null) {
    const left = BigInt(k.daily_limit) - BigInt(k.used);
    if (left < available) available = left > 0n ? left : 0n;
  }
  return { id: k.id, userId: Number(k.user_id), username: k.username, available };
}

const OUT_NO = /^[A-Za-z0-9_-]{1,64}$/;
const readId = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : null;
};
const readCents = (v: unknown) => {
  const n = typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) ? Number(v) : NaN;
  return Number.isSafeInteger(n) ? n : null;
};
const answer = (x: any) => ({ result: 'ok', trade_no: x.id, amount: String(x.amount), to: { id: Number(x.to_id) } });

export async function pointsBalance(sql: Sql, key: string) {
  const k = await readKey(sql, key);
  if (!k) return { result: 'key_invalid' };
  return { result: 'ok', account: { id: k.userId, username: k.username }, available: String(k.available) };
}

export async function pointsQuery(sql: Sql, key: string, b: any) {
  const k = await readKey(sql, key);
  if (!k) return { result: 'key_invalid' };
  if (typeof b?.out_trade_no !== 'string') return { result: 'bad_request' };
  const [x] = await sql`select id, amount, to_id from transfers where from_id = ${k.userId} and out_trade_no = ${b.out_trade_no} and via = 'points'`;
  return x ? answer(x) : { result: 'not_found' };
}

/** Every answer but ok means nothing was moved and no transfer exists: the caller relies on it. */
export async function pointsTransfer(sql: Sql, key: string, b: any): Promise<Record<string, unknown>> {
  const to = readId(b?.to?.id), amount = readCents(b?.amount), no = b?.out_trade_no;
  return settled(sql, async (t) => {
    // Hold the key's row, then read: the day's sum must be taken after the wait, or two at once both fit under the limit.
    await t`select 1 from api_keys where hash = ${sha256(key)} for update`;
    const k = await readKey(t, key);
    if (!k) return { result: 'key_invalid' };
    if (!to || !amount || typeof no !== 'string' || !OUT_NO.test(no)) return { result: 'bad_request' };
    const [x] = await t`select id, amount, to_id from transfers where from_id = ${k.userId} and out_trade_no = ${no} and via = 'points'`;
    if (x) return Number(x.amount) === amount && Number(x.to_id) === to ? answer(x) : { result: 'conflict' };
    const [r] = await t`select 1 from wallets where user_id = ${to}`;
    if (!r) return { result: 'no_recipient' };
    if (k.available < BigInt(amount)) return { result: 'insufficient' };
    const remark = typeof b.remark === 'string' ? [...b.remark.replace(/[\s\0]+/g, ' ').trim()].slice(0, 60).join('') : '';
    const m = await move(t, { from: k.userId, to, amount, via: 'points', remark, keyId: k.id, outTradeNo: no });
    if (!m.ok) return { result: m.reason === 'no_recipient' ? 'no_recipient' : 'insufficient' };
    await t`update api_keys set used_at = now() where id = ${k.id}`;
    return answer({ id: m.id, amount, to_id: to });
  });
}

/** Straight from one person to another, on the site. The same `no` twice is one transfer. */
export async function sendTo(sql: Sql, from: number, to: number, amount: number, remark: string, no: string): Promise<'ok' | 'conflict' | 'balance' | 'held' | 'frozen' | 'missing' | 'self'> {
  if (from === to) return 'self';
  return settled(sql, async (t) => {
    const [x] = await t`select amount, to_id from transfers where from_id = ${from} and out_trade_no = ${no} and via = 'send'`;
    if (x) return Number(x.amount) === amount && Number(x.to_id) === to ? 'ok' : 'conflict';
    const m = await move(t, { from, to, amount, via: 'send', remark, outTradeNo: no });
    return m.ok ? 'ok' : m.reason === 'no_recipient' ? 'missing' : m.reason;
  });
}

// ---------- 收款应用 ----------
export const MAX_APPS = 5;
const ORDER_MINUTES = 30;
/** After the first try: 10 min, 30 min, 2 h, 6 h, 24 h, then give up. */
const NOTIFY_WAITS = [600, 1800, 7200, 21600, 86400];

/** http(s), no login in it, and not this site. */
export function readUrl(v: unknown, self: string): string | null {
  if (typeof v !== 'string' || !v.trim() || v.length > 300) return null;
  try {
    const u = new URL(v.trim());
    // A real domain name: no bare IP, no localhost, no trailing dot.
    const named = /^(?:[a-z0-9_-]+\.)+(?!local(?:host)?$|internal$)[a-z][a-z0-9-]*$/.test(u.hostname);
    return /^https?:$/.test(u.protocol) && !u.username && !u.password && named && u.hostname !== new URL(self).hostname ? u.toString() : null;
  } catch { return null; }
}

export const newPid = () => `d${hex().slice(0, 19)}`;
export const newSecret = () => hex() + hex().slice(0, 16);

type Open = (sealed: string) => Promise<string>;
export type Submit = { ok: true; id: string } | { ok: false; msg: string };

/** Another site's signed order. The same out_trade_no with the same amount is the same order. */
export async function submitOrder(sql: Sql, open: Open, q: Record<string, string>, self: string): Promise<Submit> {
  const no = (msg: string) => ({ ok: false, msg }) as const;
  const [app] = await sql`select pid, notify_url, return_url, secret_enc from pay_apps where pid = ${q.pid ?? ''} and closed_at is null`;
  if (!app) return no('应用不存在');
  if (!epayVerify(q, await open(app.secret_enc))) return no('签名不对');
  // The signature joins values without escaping them, so one that holds "&money=" could be read two ways.
  if (Object.entries(q).some(([k, v]) => k !== 'notify_url' && k !== 'return_url' && /&\w+=/.test(v))) return no('参数里不能带 &名字= 这样的内容');
  const amount = parseAmount(q.money ?? '');
  const name = (q.name ?? '').trim();
  if (!amount) return no('money 要大于 0，最多两位小数');
  if (!name || [...name].length > 64) return no('name 要 1 到 64 个字');
  if ((q.out_trade_no ?? '').length > 64) return no('out_trade_no 最多 64 个字符');
  const notify = q.notify_url ? readUrl(q.notify_url, self) : app.notify_url, back = q.return_url ? readUrl(q.return_url, self) : app.return_url;
  if (!notify || !back) return no('notify_url 或 return_url 不是能用的网址');
  const id = `drip_p_${hex()}`, type = /^[\w-]{1,20}$/.test(q.type ?? '') ? q.type : 'epay';
  const [o] = await sql`
    insert into pay_orders (id, pid, out_trade_no, name, amount, type, notify_url, return_url, expires_at)
    values (${id}, ${app.pid}, ${q.out_trade_no || id}, ${name}, ${amount}, ${type}, ${notify}, ${back}, now() + make_interval(mins => ${ORDER_MINUTES}))
    on conflict (pid, out_trade_no) do update
      set expires_at = case when pay_orders.status = 'unpaid' then excluded.expires_at else pay_orders.expires_at end, cancelled_at = null
      where pay_orders.amount = excluded.amount
    returning id`;
  return o ? { ok: true, id: o.id } : no('这个 out_trade_no 用过了，数量不一样');
}

export type PayResult = 'ok' | 'missing' | 'expired' | 'done' | 'balance' | 'held' | 'frozen' | 'card_day';
/** `device`: where the payer is logged in. Without one there is no 随机立减. `cardDay`: paid with the card, which may spend this much a day. */
export async function payOrder(sql: Sql, id: string, payer: number, device: string | null = null, pick: typeof draw = draw, cardDay: number | null = null): Promise<PayResult> {
  return settled(sql, async (t) => {
    const [o] = await t`
      select o.status, o.name, o.amount, (o.expires_at <= now() or o.cancelled_at is not null) as expired, o.pid, a.owner_id, a.name as app, a.closed_at
      from pay_orders o join pay_apps a on a.pid = o.pid where o.id = ${id} for update of o`;
    if (!o || o.closed_at) return 'missing';
    if (o.status !== 'unpaid') return 'done';
    if (o.expired) return 'expired';
    if (cardDay !== null) {
      // The card's row is held to the end, so that two at once do not both fit under the day's sum.
      await t`select 1 from cards where user_id = ${payer} for update`;
      const [d] = await t`select coalesce(sum(amount), 0)::bigint as n from pay_orders where payer_id = ${payer} and by_card and paid_at >= ${today(t)}`;
      if (Number(d.n) + Number(o.amount) > cardDay) return 'card_day';
    }
    // 随机立减: its row stays locked until the end, so that the day's sum cannot be passed by two at once.
    let promo = device ? await readPromo(t) : null;
    if (promo?.payer_id && promo.today) promo = await readPromo(t, true); else promo = null;
    const may = promo ? await room(t, promo, { pid: o.pid, owner: Number(o.owner_id), amount: Number(o.amount) }, payer, device) : null;
    if (may?.ok) await lockWallets(t, [payer, Number(o.owner_id), Number(promo!.payer_id)]);
    const m = await move(t, { from: payer, to: Number(o.owner_id), amount: Number(o.amount), via: 'pay', remark: `${cardDay === null ? '' : '用卡付 · '}${o.app} · ${o.name}` });
    if (!m.ok) return m.reason === 'no_recipient' ? 'missing' : m.reason;
    await t`update pay_orders set status = 'paid', payer_id = ${payer}, transfer_id = ${m.id}, paid_at = now(), notify_next = now(), by_card = ${cardDay !== null}, off_why = ${may && !may.ok ? may.why ?? null : null}, off_say = ${may && !may.ok ? may.say ?? null : null}, cancelled_at = null where id = ${id}`;
    if (may?.ok) {
      const off = pick(Number(promo!.min_off), may.max);
      // The 站长 has too little: the payment stands, only without it.
      const g = await move(t, { from: Number(promo!.payer_id), to: payer, amount: off, via: 'promo', remark: `随机立减 · ${o.app}` });
      if (g.ok) await t`update pay_orders set off = ${off}, off_transfer_id = ${g.id} where id = ${id}`;
    }
    return 'ok';
  });
}

/** The buyer does not want it after all. Nothing was paid, so whoever holds the link may, just as they may pay. `undo` takes that back
 *  while there is still time. LDC already on its way at Credit pays the order all the same (settleLeg). */
export async function cancelOrder(sql: Sql, id: string, undo = false): Promise<'ok' | 'missing' | 'done' | 'expired'> {
  const [r] = await sql`update pay_orders set cancelled_at = ${undo ? null : sql`coalesce(cancelled_at, now())`} where id = ${id} and status = 'unpaid' and expires_at > now() returning id`;
  if (r) return 'ok';
  const [o] = await sql`select status from pay_orders where id = ${id}`;
  return !o ? 'missing' : o.status === 'unpaid' ? 'expired' : 'done';
}

/** Whole refunds only, from the owner back to the payer. `silent`: only if the buyer's dispute is still open and overdue by now. */
export async function refundOrder(sql: Sql, pid: string, tradeNo: string, amount: number | null, silent = false): Promise<'ok' | 'missing' | 'amount' | 'balance'> {
  return settled(sql, async (t) => {
    const [o] = await t`
      select o.status, o.via, o.name, o.amount, o.payer_id, o.transfer_id, o.off, o.off_transfer_id, a.owner_id, (select from_id from transfers where id = o.off_transfer_id) as sponsor, o.dispute_end is null and o.dispute_at <= now() - make_interval(days => ${DISPUTE_DAYS}) as due, a.name as app from pay_orders o join pay_apps a on a.pid = o.pid
      where o.id = ${tradeNo} and o.pid = ${pid} for update of o`;
    if (!o || o.status === 'unpaid' || o.via !== 'drip' || (silent && !o.due)) return 'missing';
    if (amount !== Number(o.amount)) return 'amount';
    if (o.status === 'refunded') return 'ok';
    if (Number(o.off)) await lockWallets(t, [Number(o.owner_id), Number(o.payer_id), Number(o.sponsor)]);
    const m = await move(t, { from: Number(o.owner_id), to: Number(o.payer_id), amount, via: 'refund', remark: `${o.app} 退款 · ${o.name}`, undoes: o.transfer_id });
    if (!m.ok) return 'balance';
    // What was taken off goes back too: the buyer ends with what they really paid. In debt, they keep it; the refund counts more.
    if (Number(o.off)) await move(t, { from: Number(o.payer_id), to: Number(o.sponsor), amount: Number(o.off), via: 'refund', remark: `收回随机立减 · ${o.app}`, undoes: o.off_transfer_id });
    await t`update pay_orders set status = 'refunded', refunded_at = now(), notify_next = null,
      dispute_end = case when dispute_at is not null then 'refunded' end where id = ${tradeNo}`;
    return 'ok';
  });
}

/** Days to open a dispute after paying, and days the seller has to answer. The same as Credit's. */
export const DISPUTE_DAYS = 7;

/** The buyer says something is wrong. Once per order, unless they withdrew it themselves. */
export async function openDispute(sql: Sql, id: string, payer: number, reason: string): Promise<boolean> {
  const r = await sql`
    update pay_orders o set dispute_at = now(), dispute_reason = ${reason}, dispute_end = null, dispute_reply = null
    from pay_apps a where a.pid = o.pid and o.id = ${id} and o.payer_id = ${payer} and a.owner_id <> ${payer} and o.status = 'paid' and o.via = 'drip' -- LDC is disputed at Credit
      and o.paid_at > now() - make_interval(days => ${DISPUTE_DAYS}) and (o.dispute_at is null or o.dispute_end = 'withdrawn')
    returning o.id`;
  return r.length > 0;
}
export async function withdrawDispute(sql: Sql, id: string, payer: number): Promise<boolean> {
  return (await sql`update pay_orders set dispute_end = 'withdrawn' where id = ${id} and payer_id = ${payer} and dispute_at is not null and dispute_end is null returning id`).length > 0;
}
export async function refuseDispute(sql: Sql, id: string, owner: number, reply: string): Promise<boolean> {
  return (await sql`
    update pay_orders o set dispute_end = 'refused', dispute_reply = ${reply} from pay_apps a
    where a.pid = o.pid and a.owner_id = ${owner} and o.id = ${id} and o.dispute_at is not null and o.dispute_end is null returning o.id`).length > 0;
}
/** Cron: the seller said nothing for 7 days. One who has too little 💧 stays frozen and is tried again. */
export async function refundSilent(sql: Sql, limit: number): Promise<number> {
  const rows = await sql`
    select o.id, o.pid, o.amount from pay_orders o join pay_apps a on a.pid = o.pid join wallets w on w.user_id = a.owner_id
    where o.dispute_at is not null and o.dispute_end is null and o.dispute_at <= now() - make_interval(days => ${DISPUTE_DAYS})
      and w.owed = 0 and w.balance >= o.amount -- the others would only take up the places
    order by row_number() over (partition by a.owner_id order by random()), random() limit ${limit}`;
  let n = 0;
  for (const o of rows) if ((await refundOrder(sql, o.pid, o.id, Number(o.amount), true)) === 'ok') n++;
  return n;
}

/** pid + key, as the query and refund calls carry them. */
export async function appOf(sql: Sql, open: Open, pid: string, key: string): Promise<string | null> {
  const [a] = await sql`select pid, secret_enc from pay_apps where pid = ${pid} and closed_at is null`;
  if (!a) return null;
  const x = Buffer.from(await open(a.secret_enc)), y = Buffer.from(key);
  return x.length === y.length && timingSafeEqual(x, y) ? a.pid : null;
}

/** The signed "paid" message, for the notify call and for the way back. */
function paidQuery(url: string, o: any, secret: string): string {
  const p: Record<string, string> = {
    pid: o.pid, trade_no: o.id, out_trade_no: o.out_trade_no, type: o.type, name: o.name, money: formatAmount(o.amount), trade_status: 'TRADE_SUCCESS',
  };
  const u = new URL(url);
  for (const [k, v] of Object.entries({ ...p, sign: epaySign(p, secret), sign_type: 'MD5' })) u.searchParams.set(k, v);
  return u.toString();
}
/** For the one who paid: known by login, or by the number of their own Credit order (`leg`). */
export async function wayBack(sql: Sql, open: Open, id: string, payer: number | null, leg: string | null = null): Promise<string | null> {
  const [o] = await sql`select o.*, a.secret_enc from pay_orders o join pay_apps a on a.pid = o.pid where o.id = ${id} and (o.payer_id = ${payer} or exists (select 1 from pay_legs l where l.id = ${leg} and l.order_id = o.id and l.status = 'done')) and o.status = 'paid'`;
  return o ? paidQuery(o.return_url, o, await open(o.secret_enc)) : null;
}

/** Tell the sites about paid orders. Done when they answer 200 "success". `id`: that one, now. */
export async function sendNotifies(sql: Sql, open: Open, opt: { id?: string; limit: number }, f: typeof fetch = fetch) {
  const rows = await sql`
    with c as (
      select id from pay_orders where status = 'paid' and
        ${opt.id ? sql`id = ${opt.id}` : sql`notify_next <= now()`}
      order by notify_next limit ${opt.limit} for update skip locked
    )
    update pay_orders o set notify_tries = notify_tries + 1, notify_next = now() + interval '5 minutes' -- ours for now
    from c, pay_apps a where o.id = c.id and a.pid = o.pid
    returning o.*, a.secret_enc`;
  await Promise.all(rows.map(async (o) => {
    let note: string | null = null;
    try {
      const r = await f(paidQuery(o.notify_url, o, await open(o.secret_enc)), { redirect: 'manual', signal: AbortSignal.timeout(10_000) });
      // "success" is all we need: never read a long page.
      let raw = '';
      const rd = r.body?.getReader(), dec = new TextDecoder();
      while (rd && raw.length < 500) { const x = await rd.read(); if (x.done) break; raw += dec.decode(x.value, { stream: true }); }
      rd?.cancel().catch(() => {});
      const text = raw.trim();
      if (r.status !== 200 || text.toLowerCase() !== 'success') note = r.status === 200 ? '对方没回 success' : `对方回了 ${r.status}`;
    } catch (e: any) { note = e?.name === 'TimeoutError' ? '10 秒没回复' : '连不上'; }
    if (note === null) {
      await sql`update pay_orders set notified_at = now(), notify_next = null, notify_note = null where id = ${o.id}`;
    } else {
      const wait = NOTIFY_WAITS[o.notify_tries - 1] ?? null;
      await sql`update pay_orders set notify_note = ${note}, notify_next = now() + make_interval(secs => ${wait}::int) where id = ${o.id} and status = 'paid'`;
    }
  }));
  return rows.length;
}
