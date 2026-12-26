// Where did disputed 💧 go?
// A 转入 is spent, then disputed at Credit. What the payer's wallet could not give back (`owed`) is
// followed through the ledger to whoever holds it now, and frozen there: it cannot be sent, paid or
// 转出 until the payer pays it back, withdraws the dispute, or the owner refuses it at Credit.
// Nothing is stored: the freeze is worked out from the ledger whenever 💧 is about to leave a wallet.
// All open disputes are followed together, so 💧 that left a wallet once is counted for one of them only.
import type { Sql } from 'postgres';
import { pgArray } from './core.ts';

/** Somebody who got less than 0.10 in all is not followed, and neither is anyone past the first MAX_PEOPLE. */
const DUST = 10;
const MAX_PEOPLE = 1500;
/** Rows read one by one: for each person, and in all. What is beyond comes summed up by who got it. */
const ROWS_EACH = 1000, MAX_ROWS = 6000;

/** Where a holder's part came from, so they know whom to ask and what to switch off. */
export type Source = { from: number; amount: number; ref: string | null };
export type Holder = { userId: number; here: number; gone: number; held: number; path: number[]; sources: Source[]; /** Of `here`, by the transfer it came with. */ by: Map<string, number> };
export type Case = { userId: number; disputed: number; owed: number; crumbs: number; cut: boolean; holders: Holder[]; sales: string[] };

type Start = { id: number; order: string; payer: number; amount: number; disputedAt: number };
/** 💧 by the disputed 转入 it came from: an index into the starts. */
type Parts = Map<number, number>;
type Arrive = { id: number; user: number; parts: Parts; from: number; ref: string | null };
type Leave = { id: number; user: number; amount: number; after: number; at: number; kind: string; ref: string | null; to: number | null; via: string | null; undoes: string | null };
/** One person's side of one payer's case. */
type Side = { from: number; gone: number; sources: Source[] };

const sum = (p: Parts | undefined) => { let n = 0; for (const v of p?.values() ?? []) n += v; return n; };
const get = <K, V>(m: Map<K, V>, k: K, make: () => V): V => { let v = m.get(k); if (v === undefined) m.set(k, (v = make())); return v; };

/** Smallest ledger id first. */
class Queue<T extends { id: number }> {
  private a: T[] = [];
  get size() { return this.a.length; }
  push(x: T) {
    const a = this.a; let i = a.push(x) - 1;
    while (i) { const p = (i - 1) >> 1; if (a[p].id <= a[i].id) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop(): T {
    const a = this.a, top = a[0], last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        let k = 2 * i + 1;
        if (k >= a.length) break;
        if (k + 1 < a.length && a[k + 1].id < a[k].id) k++;
        if (a[i].id <= a[k].id) break;
        [a[k], a[i]] = [a[i], a[k]]; i = k;
      }
    }
    return top;
  }
}

async function follow(sql: Sql, starts: Start[]) {
  const here = new Map<number, Parts>();
  /** user → transfer → the parts that came with it, for refunds and for sales the buyer disputes too. */
  const came = new Map<number, Map<string, Parts>>();
  const sides = new Map<number, Map<number, Side>>(); // payer → user
  const sales = new Map<number, Set<string>>(), crumbs = new Map<number, number>();
  const small = new Map<number, Arrive[]>();
  const takers = new Map<string, { id: number; user: number; amount: number }[]>();
  /** What went into a 红包: more than its sender's, where others added to it (加注). */
  const pools = new Map<string, number>();
  const events = new Queue<Arrive | Leave>();
  let cut = false, rowsRead = 0;
  const payerOf = (k: number) => starts[k].payer;
  const side = (k: number, user: number, from: number) => get(get(sides, payerOf(k), () => new Map()), user, () => ({ from, gone: 0, sources: [] }));

  // Everything these people sent out after `id`. Left out, because it never left: a failed 转出, a 红包 that came
  // back whole, and what a dispute took before it was withdrawn.
  const known = new Set<number>();
  const watch = async (users: number[], id: number) => {
    const fresh = [...new Set(users)].filter((u) => !known.has(u)).slice(0, Math.max(0, MAX_PEOPLE - known.size));
    if (!fresh.length) return;
    for (const u of fresh) known.add(u);
    const each = Math.min(ROWS_EACH, Math.floor(Math.max(0, MAX_ROWS - rowsRead) / fresh.length));
    const out = sql`
      select l.id, l.user_id, -l.delta as amount, l.balance_after, l.created_at, l.kind, l.ref, row_number() over (partition by l.user_id order by l.id) as rn
      from ledger l left join credit_orders o on o.id = l.ref and l.kind = 'withdraw'
      where l.user_id = any(${pgArray(fresh)}::bigint[]) and l.id > ${id} and l.delta < 0 and o.status is distinct from 'failed'
        and not (l.kind = 'send' and exists (select 1 from ledger b where b.ref = l.ref and b.kind = 'refund' and b.delta = -l.delta and b.user_id = l.user_id)
          and not exists (select 1 from ledger b where b.ref = l.ref and (b.kind = 'grab' or (b.kind = 'send' and b.id <> l.id))))
        and not (l.kind = 'dispute' and l.ref is not null and exists (select 1 from ledger b where b.ref = l.ref and b.kind = 'dispute' and b.user_id = l.user_id and b.delta > 0 and b.id > l.id))`;
    const rows = await sql`
      with r as (${out}) select r.*, t.to_id, t.via, t.undoes from r left join transfers t on t.id = r.ref where rn <= ${each + 1} order by r.id`;
    rowsRead += rows.length;
    const over = rows.some((r) => Number(r.rn) > each);
    const add = (r: any) => events.push({
      id: Number(r.id), user: Number(r.user_id), amount: Number(r.amount), after: Number(r.balance_after), at: +new Date(r.created_at),
      kind: r.kind, ref: r.ref ?? null, to: r.to_id == null ? null : Number(r.to_id), via: r.via ?? null, undoes: r.undoes ?? null,
    });
    const shown = rows.filter((r) => Number(r.rn) <= each);
    shown.forEach(add);
    // Who got the 红包 among them; what nobody took goes back to the sender.
    const refs = shown.filter((r) => r.kind === 'send' && r.ref).map((r) => r.ref as string);
    const fresh_ = refs.filter((r) => !pools.has(r));
    if (fresh_.length) for (const g of await sql`select id, user_id, delta, ref, kind from ledger where ref = any(${pgArray([...new Set(fresh_)])}::text[]) and kind in ('send', 'grab', 'refund') order by id`)
      if (g.kind === 'send') pools.set(g.ref, (pools.get(g.ref) ?? 0) - Number(g.delta)); else get(takers, g.ref, () => []).push({ id: Number(g.id), user: Number(g.user_id), amount: Number(g.delta) });
    // The long tail: one sum for each person it went to, as if it had all left at the first of them.
    if (over) for (const r of await sql`
      with r as (${out}), rest as (select * from r where rn > ${each})
      select min(r.id) as id, r.user_id, sum(r.amount)::bigint as amount, min(r.balance_after) as balance_after, min(r.created_at) as created_at, 'transfer_out' as kind, t.to_id
        from rest r join transfers t on t.id = r.ref where r.kind = 'transfer_out' group by r.user_id, t.to_id
      union all
      select min(r.id), r.user_id, sum(g.delta * r.amount / (select -sum(s.delta) from ledger s where s.ref = r.ref and s.kind = 'send'))::bigint, min(r.balance_after), min(r.created_at), 'transfer_out', g.user_id
        from rest r join ledger g on g.ref = r.ref and g.kind = 'grab' where r.kind = 'send' and g.user_id <> r.user_id group by r.user_id, g.user_id
      union all
      select min(r.id), r.user_id, sum(r.amount)::bigint, min(r.balance_after), min(r.created_at), r.kind, null
        from rest r where r.kind not in ('transfer_out', 'send') group by r.user_id, r.kind`) add(r);
  };

  const settle = (e: Arrive) => {
    const h = get(here, e.user, () => new Map()), c = e.ref ? get(get(came, e.user, () => new Map<string, Parts>()), e.ref, () => new Map()) : null;
    const per = new Map<number, number>();
    for (const [k, v] of e.parts) {
      if (!v) continue;
      h.set(k, (h.get(k) ?? 0) + v); c?.set(k, (c.get(k) ?? 0) + v);
      if (payerOf(k) !== e.user) { side(k, e.user, e.from); per.set(payerOf(k), (per.get(payerOf(k)) ?? 0) + v); }
    }
    for (const [p, amount] of per) { const s = sides.get(p)!.get(e.user)!.sources; if (s.length < 50) s.push({ from: e.from, amount, ref: e.ref }); }
  };
  const drop = (e: Arrive) => { for (const [k, v] of e.parts) crumbs.set(payerOf(k), (crumbs.get(payerOf(k)) ?? 0) + v); };

  starts.forEach((s, i) => events.push({ id: s.id, user: s.payer, parts: new Map([[i, s.amount]]), from: s.payer, ref: null }));
  await watch(starts.map((s) => s.payer), starts[0].id);

  while (events.size) {
    const e = events.pop();
    if ('parts' in e) {
      if (known.has(e.user)) { settle(e); continue; }
      // Small arrivals wait until they add up to something.
      const w = get(small, e.user, () => []);
      w.push(e);
      if (w.reduce((n, x) => n + sum(x.parts), 0) < DUST) continue;
      small.delete(e.user);
      await watch([e.user], e.id);
      if (known.has(e.user)) w.forEach(settle); else { cut = true; w.forEach(drop); }
      continue;
    }

    const h = here.get(e.user);
    const all = sum(h);
    if (!h || !all) continue;
    let left = e.amount;
    const moved: Parts = new Map();
    const take = (keys: number[], max: number) => {
      max = Math.min(max, left);
      for (const k of keys) {
        const v = Math.min(h.get(k)!, max);
        if (v > 0) { h.set(k, h.get(k)! - v); moved.set(k, (moved.get(k) ?? 0) + v); max -= v; left -= v; }
      }
    };
    const keys = [...h.keys()];
    if (e.undoes) {
      // A refund carries back what came with the payment it undoes.
      for (const [k, v] of came.get(e.user)?.get(e.undoes) ?? []) take([k], v);
    }
    if (e.kind === 'dispute') {
      // Taken back or paid off: the order's own 💧 first, then the rest of what this person paid in.
      take(keys.filter((k) => starts[k].order === e.ref), Infinity);
      take(keys.filter((k) => payerOf(k) === e.user), Infinity);
      take(keys, all - sum(moved) - e.after);
    } else {
      // Before the dispute a person's traced 💧 is the first to be passed on. Once an order is disputed its 💧 is
      // frozen, so later spending was the person's own: the frozen part moves only if the wallet cannot hold it.
      // A 转出 always counts this way; otherwise each small one would shrink the freeze.
      // Giving it back to the payer is the frozen 💧 itself going home.
      const isFrozen = (k: number) => e.kind === 'withdraw' || (e.to !== payerOf(k) && e.at > starts[k].disputedAt && e.kind !== 'adjust' && e.user !== payerOf(k));
      take(keys.filter((k) => !isFrozen(k)), Infinity);
      take(keys.filter(isFrozen), all - sum(moved) - e.after);
    }
    if (!sum(moved)) continue;
    if (e.kind === 'withdraw') {
      for (const [k, v] of moved) if (payerOf(k) !== e.user) side(k, e.user, e.user).gone += v;
    } else if (e.kind === 'transfer_out' && e.to !== null) {
      if (e.via === 'pay' && e.ref) for (const k of moved.keys()) get(sales, payerOf(k), () => new Set()).add(e.ref);
      events.push({ id: e.id, user: e.to, parts: moved, from: e.user, ref: e.ref });
    } else if (e.kind === 'send' && e.ref) {
      // Everyone who took a share got the same mix. Rounded on the running total, so no 分 is lost on the way.
      const rows = takers.get(e.ref) ?? [], pool = Math.max(e.amount, pools.get(e.ref) ?? 0);
      const wait = new Map<number, number>();
      let before = 0;
      const arrivals = rows.map((r) => {
        const parts: Parts = new Map([...moved].map(([k, v]) => [k, Math.floor((v * (before + r.amount)) / pool) - Math.floor((v * before) / pool)]));
        before += r.amount;
        wait.set(r.user, (wait.get(r.user) ?? 0) + sum(parts));
        return { id: r.id, user: r.user, parts, from: e.user, ref: e.ref };
      }).filter((a) => sum(a.parts));
      // One question for all of them instead of one each.
      await watch([...wait].filter(([, n]) => n >= DUST).map(([u]) => u), e.id);
      arrivals.forEach((a) => events.push(a));
    }
    // 'dispute' and a 站长 deduction: already taken back, nothing left to follow.
  }
  for (const w of small.values()) w.forEach(drop);
  return { here, came, sides, sales, crumbs, cut };
}

/** Every payer whose dispute left a debt, and who has their 💧 now. No debts: one cheap query. */
export async function traceDisputes(sql: Sql): Promise<Case[]> {
  const rows = await sql`
    select l.id, l.user_id, l.delta, l.ref, o.disputed_at, w.owed
    from wallets w join credit_orders o on o.user_id = w.user_id join ledger l on l.ref = o.id and l.kind = 'deposit'
    where w.owed > 0 and o.dir = 'in' and o.status = 'disputed' and o.released_at is null order by l.id`;
  if (!rows.length) return [];
  const starts: Start[] = rows.map((r) => ({ id: Number(r.id), order: r.ref, payer: Number(r.user_id), amount: Number(r.delta), disputedAt: +new Date(r.disputed_at) }));
  const owed = new Map(rows.map((r) => [Number(r.user_id), Number(r.owed)]));
  const t = await follow(sql, starts);
  return [...owed].map(([payer, debt]) => {
    const mine = (p: Parts | undefined) => { let n = 0; for (const [k, v] of p ?? []) if (starts[k].payer === payer) n += v; return n; };
    const users = [...(t.sides.get(payer)?.entries() ?? [])];
    // Never freeze more than is still owed.
    const share = Math.min(1, debt / Math.max(1, users.reduce((a, [u]) => a + mine(t.here.get(u)), 0)));
    const holders = users.map(([u, s]) => {
      const path = [u];
      for (let p: number | undefined = s.from; p !== undefined && !path.includes(p); p = t.sides.get(payer)!.get(p)?.from) path.unshift(p);
      const here = mine(t.here.get(u));
      const by = new Map([...t.came.get(u) ?? []].map(([ref, p]) => [ref, mine(p)] as const).filter(([, n]) => n));
      return { userId: u, here, gone: s.gone, held: Math.floor(here * share), path, sources: s.sources, by };
    }).filter((h) => h.here + h.gone > 0).sort((a, b) => b.here + b.gone - a.here - a.gone);
    return {
      userId: payer, disputed: starts.reduce((a, s) => a + (s.payer === payer ? s.amount : 0), 0), owed: debt,
      crumbs: t.crumbs.get(payer) ?? 0, cut: t.cut, holders, sales: [...t.sales.get(payer) ?? []],
    };
  });
}

/**
 * 💧 this person cannot use for now: from someone's disputed 转入, or paid by a buyer who disputes the sale. 💧 that is
 * both counts once. `to`: giving it back to that payer is always allowed. `undoes`: so is sending a payment back.
 */
export async function heldFor(sql: Sql, userId: number, go: { to?: number; undoes?: string } = {}, cases?: Case[]): Promise<number> {
  const sales = await sql`
    select o.amount, o.transfer_id from pay_orders o join pay_apps a on a.pid = o.pid
    where a.owner_id = ${userId} and o.dispute_at is not null and o.dispute_end is null and o.payer_id <> ${go.to ?? 0} and o.payer_id <> ${userId}`;
  let traced = 0;
  const by = new Map<string, number>();
  for (const c of cases ?? await traceDisputes(sql)) {
    const h = c.userId === go.to ? undefined : c.holders.find((x) => x.userId === userId);
    if (!h) continue;
    traced += h.held;
    for (const [ref, n] of h.by) by.set(ref, (by.get(ref) ?? 0) + n);
  }
  // What came with a payment and is still here: it cannot be more than all that is traced here.
  const with_ = (ref: string) => Math.min(traced, by.get(ref) ?? 0);
  if (go.undoes) traced -= with_(go.undoes);
  const claimed = sales.reduce((a, s) => a + Number(s.amount), 0);
  const both = Math.min(traced, sales.reduce((a, s) => a + Math.min(Number(s.amount), with_(s.transfer_id)), 0));
  return traced + claimed - both;
}

/** What to tell someone: who disputed, how much of theirs is frozen, what it came from, and which sales to undo. */
export async function noticesFor(sql: Sql, userId: number, cases?: Case[]) {
  cases ??= await traceDisputes(sql);
  if (!cases.length) return [];
  const out = [];
  for (const c of cases) {
    const h = c.holders.find((x) => x.userId === userId);
    // Sales count even when the seller has passed the 💧 on: the service is still theirs to stop.
    const orders = c.sales.length ? await sql`
      select o.id, o.pid, o.out_trade_no, o.name, o.amount, a.name as app, u.username as buyer
      from pay_orders o join pay_apps a on a.pid = o.pid join users u on u.id = o.payer_id
      where o.transfer_id = any(${pgArray(c.sales)}::text[]) and a.owner_id = ${userId} and o.status = 'paid' order by o.paid_at` : [];
    if (!h?.held && !orders.length) continue;
    const refs = [...new Set((h?.sources ?? []).map((s) => s.ref).filter((r) => r !== null))];
    const packets = refs.length ? await sql`select code, title from packets where id::text = any(${pgArray(refs)}::text[]) limit 5` : [];
    const names = await namesOf(sql, [c.userId, ...(h?.sources ?? []).slice(0, 5).map((s) => s.from)]);
    out.push({
      payer: names.get(c.userId)!, held: h?.held ?? 0, via: [...new Set((h?.sources ?? []).slice(0, 5).map((s) => names.get(s.from)!))],
      packets: packets.map((p) => ({ code: p.code as string, title: p.title as string })),
      orders: orders.map((o) => ({ id: o.id as string, pid: o.pid as string, no: o.out_trade_no as string, name: o.name as string, app: o.app as string, buyer: o.buyer as string, amount: Number(o.amount) })),
    });
  }
  return out;
}

export async function namesOf(sql: Sql, ids: number[]): Promise<Map<number, string>> {
  const rows = ids.length ? await sql`select id, username from users where id = any(${pgArray(ids)}::bigint[])` : [];
  return new Map(rows.map((r) => [Number(r.id), r.username as string]));
}
