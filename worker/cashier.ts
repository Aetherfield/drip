// 收银台: the two ways to pay an order that go by way of Credit.
//  - LDC: a Credit order of the seller's own app. The LDC never touches the 站长's account; Drip only sends the buyer
//    there and passes the news on.
//  - 换成雨额: a 转入 of just what is missing, which pays the order once it is in.
import type { Sql } from 'postgres';
import { createDeposit, epaySign, feeOf, queryOrder, refundAtCredit, SUBMIT_URL, type Merchant } from './credit.ts';
import { formatAmount } from './money.ts';
import { payOrder } from './open.ts';
import { usualDevice } from './promo.ts';

type Open = (sealed: string) => Promise<string>;
export type Form = { id: string; action: string; fields: Record<string, string> };
const MAX_LEGS = 10;

export type LegResult = Form | 'missing' | 'done' | 'expired' | 'off' | 'own' | 'too_many';
/** Send the buyer to Credit. Pressed twice at once it is the same Credit order; later a new one, as Credit's run out. */
export async function startLdc(sql: Sql, open: Open, id: string, userId: number | null, origin: string): Promise<LegResult> {
  const r = await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [o] = await t`
      select o.status, o.name, o.amount, (o.expires_at <= now() or o.cancelled_at is not null) as expired, a.owner_id, a.ldc, a.closed_at, m.pid, m.secret_enc, u.banned_at is not null as banned
      from pay_orders o join pay_apps a on a.pid = o.pid join users u on u.id = a.owner_id left join user_merchants m on m.user_id = a.owner_id
      where o.id = ${id} for update of o`;
    if (!o || o.closed_at) return 'missing' as const;
    if (o.status !== 'unpaid') return 'done' as const;
    if (o.expired) return 'expired' as const;
    if (!o.ldc || !o.pid || o.banned) return 'off' as const;
    if (userId !== null && Number(o.owner_id) === userId) return 'own' as const; // Credit refuses that
    let [leg] = await t`select id from pay_legs where order_id = ${id} and pid = ${o.pid} and status = 'pending' and user_id is not distinct from ${userId}::bigint and created_at > now() - interval '3 minutes' order by created_at desc limit 1`;
    if (!leg) {
      [leg] = await t`
        insert into pay_legs (id, order_id, user_id, pid, secret_enc, amount)
        select ${`drip_c_${crypto.randomUUID().replaceAll('-', '')}`}, ${id}, ${userId}, ${o.pid}, ${o.secret_enc}, ${o.amount}
        where (select count(*) from pay_legs where order_id = ${id}) < ${MAX_LEGS} returning id`;
      if (!leg) return 'too_many' as const;
    }
    return { leg: leg.id as string, pid: o.pid as string, sealed: o.secret_enc as string, name: o.name as string, amount: Number(o.amount) };
  });
  if (typeof r === 'string') return r;
  const fields: Record<string, string> = {
    pid: r.pid, type: 'epay', out_trade_no: r.leg, name: r.name, money: formatAmount(r.amount),
    notify_url: `${origin}/api/credit/notify`, return_url: `${origin}/pay/${id}`,
  };
  fields.sign = epaySign(fields, await open(r.sealed)); fields.sign_type = 'MD5';
  return { id: r.leg, action: SUBMIT_URL, fields };
}

export async function legOf(sql: Sql, id: string): Promise<{ pid: string; secretEnc: string | null; status: string; amount: number; order: string } | null> {
  const [l] = await sql`select pid, secret_enc, status, amount, order_id from pay_legs where id = ${id}`;
  return l ? { pid: l.pid, secretEnc: l.secret_enc, status: l.status, amount: Number(l.amount), order: l.order_id } : null;
}

/** Credit says it is paid. Counts once. An order that ran out meanwhile is paid all the same; one paid already is not paid twice. */
export async function settleLeg(sql: Sql, id: string, paid: number, tradeNo: string): Promise<'done' | 'extra' | null> {
  return sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    // The order first, as everybody who pays it does.
    const [o] = await t`select id, status from pay_orders where id = (select order_id from pay_legs where id = ${id}) for update`;
    if (!o) return null;
    const how = o.status === 'unpaid' ? 'done' : 'extra';
    const [l] = await t`
      update pay_legs set status = ${how}, trade_no = ${tradeNo}, done_at = now(), checked_at = null, secret_enc = case when ${how === 'extra'} then secret_enc end
      where id = ${id} and status in ('pending', 'dead') and amount = ${paid} returning user_id`;
    if (!l) return null;
    if (how === 'done') await t`update pay_orders set status = 'paid', via = 'ldc', payer_id = ${l.user_id}, cancelled_at = null, paid_at = now(), notify_next = now() where id = ${o.id}`;
    return how;
  }) as Promise<'done' | 'extra' | null>;
}

/** Ask Credit about tries that are still open, of one order or (cron) of all, and give back what was paid twice. */
export async function askLegs(sql: Sql, open: Open, opt: { order?: string; limit: number }, f: typeof fetch = fetch): Promise<void> {
  await sql`update pay_legs set status = 'dead', secret_enc = null where status = 'pending' and created_at < now() - interval '1 day'`;
  const rows = await sql`
    with c as (
      select id from pay_legs where status in ('pending', 'extra') and secret_enc is not null
        and (checked_at is null or checked_at < now() - make_interval(secs => ${opt.order ? 2 : 240}))
        and ${opt.order ? sql`order_id = ${opt.order}` : sql`(status = 'extra' or created_at < now() - interval '2 minutes')`}
      order by checked_at nulls first, created_at desc limit ${opt.limit} for update skip locked
    )
    update pay_legs l set checked_at = now() from c where l.id = c.id returning l.*`;
  await Promise.all(rows.map(async (l) => {
    const secret = await open(l.secret_enc);
    if (l.status === 'pending') {
      const q = await queryOrder(l.pid, secret, l.id, f);
      if (q.state === 'paid' && (await settleLeg(sql, l.id, q.money, q.tradeNo)) !== 'extra') return;
      if (q.state !== 'paid') return;
      l.trade_no = q.tradeNo;
    }
    const r = await refundAtCredit(l.pid, secret, l.trade_no, Number(l.amount), f);
    // No clear answer: an order given back is no longer paid.
    if (r.ok || (await queryOrder(l.pid, secret, l.id, f)).state === 'unpaid') await sql`update pay_legs set status = 'refunded', secret_enc = null, note = null where id = ${l.id} and status = 'extra'`;
    else await sql`update pay_legs set note = ${r.msg.slice(0, 200)} where id = ${l.id}`;
  }));
}

/** The seller gives an LDC order back, at Credit. The buyer gets all of it; Credit's fee is the seller's loss. */
export async function refundLdc(sql: Sql, open: Open, pid: string, id: string, amount: number | null, f: typeof fetch = fetch): Promise<'ok' | 'missing' | 'amount' | 'key' | { msg: string }> {
  const [o] = await sql`
    select o.status, o.amount, l.trade_no, l.id as leg, l.pid as credit, m.secret_enc from pay_orders o join pay_apps a on a.pid = o.pid
    join pay_legs l on l.order_id = o.id and l.status = 'done' left join user_merchants m on m.user_id = a.owner_id and m.pid = l.pid
    where o.id = ${id} and o.pid = ${pid} and o.via = 'ldc' and o.status <> 'unpaid'`;
  if (!o) return 'missing';
  if (amount !== Number(o.amount)) return 'amount';
  if (o.status === 'refunded') return 'ok';
  if (!o.secret_enc) return 'key';
  const r = await refundAtCredit(o.credit, await open(o.secret_enc), o.trade_no, amount, f);
  if (!r.ok) return { msg: r.msg };
  await sql`update pay_orders set status = 'refunded', refunded_at = now(), notify_next = null where id = ${id} and status = 'paid'`;
  return 'ok';
}

// ---------- LDC 换成雨额再付 ----------
/** The least that leaves `net` after Credit's fee. */
export function grossFor(net: number, percent: number): number {
  let g = Math.max(net, Math.floor((net * 100) / (100 - percent)) - 1);
  while (g - feeOf(g, percent) < net) g++;
  return g;
}
export async function startTopUp(sql: Sql, m: Merchant, secret: string, userId: number, id: string, gross: number, origin: string): Promise<Form | null> {
  const d = await createDeposit(sql, m, secret, userId, gross, origin, id);
  // Time enough to pay at Credit.
  if (d) await sql`update pay_orders set expires_at = greatest(expires_at, now() + interval '30 minutes') where id = ${id} and status = 'unpaid'`;
  return d;
}
/** 转入 that came in for an order: pay it, once. If that cannot be done, the 💧 simply stays with the buyer. */
export async function payWaiting(sql: Sql, order?: string): Promise<string[]> {
  const rows = await sql`select id, user_id, pay_for from credit_orders where waiting and status = 'done' and ${order ? sql`pay_for = ${order}` : sql`true`} order by done_at limit 20`;
  const paid: string[] = [];
  for (const d of rows) {
    if ((await payOrder(sql, d.pay_for, Number(d.user_id), await usualDevice(sql, Number(d.user_id)))) === 'ok') paid.push(d.pay_for);
    await sql`update credit_orders set waiting = false where id = ${d.id}`;
  }
  return paid;
}
