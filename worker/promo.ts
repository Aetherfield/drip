// 随机立减. The buyer pays the full price as ever; in the same transaction the 站长 gives them part of it back. So the
// shop, refunds, disputes and the tracing all see an ordinary payment.
import type { Sql } from 'postgres';
import { pgArray } from './core.ts';
import { today } from './credit.ts';

export type Promo = { payer_id: string | null; days: number[]; min_off: string; max_off: string; min_order: string; day_total: string; shop_total: string; today: boolean };

export async function readPromo(sql: Sql, lock = false): Promise<Promo> {
  const [p] = await sql`select *, to_json(days) as days, extract(isodow from now() at time zone 'Asia/Shanghai')::int = any(days) as today from promo ${lock ? sql`for update` : sql``}`;
  return p as unknown as Promo;
}

/** What the buyer may be told: it is about them or the rules, and helps nobody to cheat. */
export type Say = 'sponsor' | 'seller' | 'had' | 'small' | 'level' | 'spent';
type Room = { ok: true; max: number } | { ok: false; /** Looked like cheating: kept for the 站长 to see. Nobody else is told. */ why?: string; say?: Say };
/** May this person get something off at this shop now, and at most how much. The order is not theirs yet. */
export async function room(sql: Sql, p: Promo, o: { pid: string; owner: number; amount: number }, buyer: number, device: string | null): Promise<Room> {
  if (!p.payer_id || !p.today) return { ok: false };
  const [r] = await sql`
    with mine as (select browser_id, fp, hw, net, city, system from devices where user_id = ${buyer} and browser_id is not null),
      -- They themselves, and every account that was used
      me as (select ${buyer}::bigint as id
        union select d.user_id from devices d join mine m on d.browser_id = m.browser_id          -- in the same browser
        union select d.user_id from devices d join mine m on d.net = m.net and d.hw = m.hw        -- on the same machine, whatever the browser
        union select d.user_id from devices d join mine m on d.net = m.net and d.fp = m.fp        -- (a screen may have been changed)
        -- Elsewhere too, for computers. Phones of one model all look alike, so for them it takes the network.
        union select d.user_id from devices d join mine m on d.fp = m.fp and d.city = m.city and m.system in ('Windows', 'Mac', 'Linux')),
      day as (select o.payer_id, o.off, a.owner_id from pay_orders o join pay_apps a on a.pid = o.pid where o.off > 0 and o.paid_at >= ${today(sql)})
    select a.promo or s.promo as promo,
      u.trust_level < 1 as newcomer, -- at LINUX DO
      u.banned_at is not null or s.banned_at is not null as banned,
      exists (select 1 from me where id = a.owner_id) as own,
      not exists (select 1 from devices where id = ${device} and user_id = ${buyer} and browser_id is not null and fp is not null) as blank,
      -- refunded or not: a discount is used up
      exists (select 1 from day where payer_id in (select id from me)) as had,
      exists (select 1 from day where payer_id = ${buyer}) as had_self,
      exists (select 1 from pay_orders o join pay_apps b on b.pid = o.pid where o.off > 0 and o.payer_id = a.owner_id and b.owner_id in (select id from me) and o.paid_at > now() - interval '30 days') as swap,
      (select coalesce(sum(off), 0) from day)::bigint as spent, (select coalesce(sum(off), 0) from day where owner_id = a.owner_id)::bigint as shop
    from pay_apps a join users s on s.id = a.owner_id, users u where a.pid = ${o.pid} and u.id = ${buyer}`;
  if (!r || !r.promo || r.banned) return { ok: false };
  if (o.owner === buyer) return { ok: false, say: 'seller' };
  if (Number(p.payer_id) === buyer) return { ok: false, say: 'sponsor' };
  if (r.had_self) return { ok: false, say: 'had' };
  if (r.own) return { ok: false, why: 'own' };     // a second account buys at one's own shop
  if (r.had) return { ok: false, why: 'again' };   // a second account of somebody who had theirs today
  if (r.swap) return { ok: false, why: 'swap' };   // two people buy at each other's shops
  if (r.blank) return { ok: false, why: 'blank' }; // no real browser behind it, or one that hides
  if (r.newcomer) return { ok: false, say: 'level' };
  if (o.amount < Number(p.min_order) || Math.floor(o.amount / 2) < Number(p.min_off)) return { ok: false, say: 'small' };
  // Never more than half the price, nor than what is left for today.
  const max = Math.min(Number(p.max_off), Math.floor(o.amount / 2), Number(p.day_total) - Number(r.spent), Number(p.shop_total) - Number(r.shop));
  return max >= Number(p.min_off) ? { ok: true, max } : { ok: false, say: 'spent' };
}

/** Mostly small, now and then big: the cube of an even draw. Averages a quarter of the way up. */
export function draw(min: number, max: number, r = crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32): number {
  return Math.min(max, min + Math.floor((max - min + 1) * r ** 3));
}

/** Paid without being logged in (with the card, or by a 转入 that came in): the browser this person used last counts, if there is a
    real one. Everything room() looks at goes by the person, so another place does not make another buyer. */
export async function usualDevice(sql: Sql, uid: number): Promise<string | null> {
  const [d] = await sql`select id from devices where user_id = ${uid} and browser_id is not null and fp is not null and seen_at > now() - interval '30 days' order by seen_at desc limit 1`;
  return d?.id ?? null;
}

/** Lock the wallets of all three in the order that move() uses, so that two payments cannot wait for each other. */
export const lockWallets = (t: Sql, ids: number[]) => t`select 1 from wallets where user_id = any(${pgArray(ids)}::bigint[]) order by user_id for update`;
