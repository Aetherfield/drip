// Where did disputed 💧 go?
// A 转入 is spent, then disputed at Credit. What the payer's wallet could not give back (`owed`) is
// followed through the ledger to whoever holds it now, and frozen there: it cannot be sent, paid or
// 转出 until the payer pays it back, withdraws the dispute, or the owner refuses it at Credit.
// Nothing is stored: the freeze is worked out from the ledger whenever 💧 is about to leave a wallet.
import type { Sql } from 'postgres';
import { pgArray } from './core.ts';

/** Crumbs under 0.10 are not followed, and neither is anyone past the first MAX_PEOPLE. */
const DUST = 10;
const MAX_PEOPLE = 1500;
const MAX_ROWS = 6000;

/** Where a holder's part came from, so they know whom to ask and what to switch off. */
export type Source = { from: number; amount: number; ref: string | null };
export type Holder = { userId: number; here: number; gone: number; held: number; path: number[]; sources: Source[] };
export type Case = { userId: number; disputed: number; owed: number; crumbs: number; cut: boolean; holders: Holder[]; sales: string[] };

/** 💧 by the disputed order it came from: orders are disputed at different times. */
type Parts = Map<number, number>;
type Arrive = { id: number; user: number; parts: Parts; from: number; ref: string | null };
type Leave = { id: number; user: number; amount: number; after: number; at: number; kind: string; ref: string | null; to: number | null; via: string | null };
type Start = { id: number; amount: number; disputedAt: number };

const sum = (p: Parts | undefined) => { let n = 0; for (const v of p?.values() ?? []) n += v; return n; };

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

async function follow(sql: Sql, payer: number, starts: Start[]) {
  const here = new Map<number, Parts>(), gone = new Map<number, number>(), from = new Map<number, number>();
  const sources = new Map<number, Source[]>(), sales = new Set<string>();
  const events = new Queue<Arrive | Leave>();
  let crumbs = 0, cut = false, rowsRead = 0;

  // Everything these people sent out after `id`. A failed 转出 came back, so it never left.
  const known = new Set<number>();
  const watch = async (users: number[], id: number) => {
    const fresh = [...new Set(users)].filter((u) => !known.has(u)).slice(0, Math.max(0, MAX_PEOPLE - known.size));
    if (!fresh.length) return;
    for (const u of fresh) known.add(u);
    const rows = await sql`
      select l.id, l.user_id, -l.delta as amount, l.balance_after, l.created_at, l.kind, l.ref, t.to_id, t.via
      from ledger l left join transfers t on t.id = l.ref left join credit_orders o on o.id = l.ref and l.kind = 'withdraw'
      where l.user_id = any(${pgArray(fresh)}::bigint[]) and l.id > ${id} and l.delta < 0 and o.status is distinct from 'failed'
      order by l.id limit ${Math.max(0, MAX_ROWS - rowsRead) + 1}`;
    rowsRead += rows.length;
    if (rowsRead > MAX_ROWS) cut = true;
    for (const r of rows) events.push({
      id: Number(r.id), user: Number(r.user_id), amount: Number(r.amount), after: Number(r.balance_after), at: +new Date(r.created_at),
      kind: r.kind, ref: r.ref, to: r.to_id === null ? null : Number(r.to_id), via: r.via,
    });
  };

  starts.forEach((s, i) => events.push({ id: s.id, user: payer, parts: new Map([[i, s.amount]]), from: payer, ref: null }));
  await watch([payer], starts[0].id);

  while (events.size) {
    const e = events.pop();
    if ('parts' in e) {
      const n = sum(e.parts);
      if (e.user !== payer) {
        if (n < DUST) { crumbs += n; continue; }
        await watch([e.user], e.id);
        if (!known.has(e.user)) { cut = true; crumbs += n; continue; }
        if (!from.has(e.user)) from.set(e.user, e.from);
        (sources.get(e.user) ?? sources.set(e.user, []).get(e.user)!).push({ from: e.from, amount: n, ref: e.ref });
      }
      const h = here.get(e.user) ?? here.set(e.user, new Map()).get(e.user)!;
      for (const [k, v] of e.parts) h.set(k, (h.get(k) ?? 0) + v);
      continue;
    }

    const h = here.get(e.user);
    if (!sum(h)) continue;
    // Before the dispute the payer's 💧 is the first to be passed on. Once an order is disputed its 💧 is
    // frozen, so later spending was the person's own: the frozen part moves only if the wallet cannot hold it.
    // A 转出 always counts this way; otherwise each small one would shrink the freeze.
    // Giving it back to the payer is the frozen 💧 itself going home.
    const isFrozen = (k: number) => e.kind === 'withdraw' || (e.to !== payer && e.at > starts[k].disputedAt && e.kind !== 'adjust' && e.user !== payer);
    const moved: Parts = new Map();
    const take = (keys: number[], max: number) => {
      for (const k of keys) { const v = Math.min(h!.get(k)!, max); if (v > 0) { h!.set(k, h!.get(k)! - v); moved.set(k, v); max -= v; } }
    };
    take([...h!.keys()].filter((k) => !isFrozen(k)), e.amount);
    take([...h!.keys()].filter(isFrozen), Math.max(0, sum(h) - e.after));
    const m = sum(moved);
    if (!m) continue;
    if (e.kind === 'withdraw') gone.set(e.user, (gone.get(e.user) ?? 0) + m);
    else if (e.kind === 'transfer_out' && e.to !== null) {
      if (e.via === 'pay' && e.ref) sales.add(e.ref);
      events.push({ id: e.id, user: e.to, parts: moved, from: e.user, ref: e.ref });
    } else if (e.kind === 'send' && e.ref) {
      // Everyone who took a share got the same mix; what nobody took goes back to the sender.
      const rows = await sql`select id, user_id, delta from ledger where ref = ${e.ref} and kind in ('grab', 'refund')`;
      await watch(rows.map((r) => Number(r.user_id)), e.id);
      for (const r of rows) {
        const parts: Parts = new Map([...moved].map(([k, v]) => [k, Math.floor((v * Number(r.delta)) / e.amount)]));
        events.push({ id: Number(r.id), user: Number(r.user_id), parts, from: e.user, ref: e.ref });
      }
    }
    // 'dispute' and a 站长 deduction: already taken back, nothing left to follow.
  }
  return { here, gone, from, sources, sales: [...sales], crumbs, cut };
}

/** Every payer whose dispute left a debt, and who has their 💧 now. No debts: one cheap query. */
export async function traceDisputes(sql: Sql): Promise<Case[]> {
  const rows = await sql`
    select l.id, l.user_id, l.delta, o.disputed_at, w.owed
    from wallets w join credit_orders o on o.user_id = w.user_id join ledger l on l.ref = o.id and l.kind = 'deposit'
    where w.owed > 0 and o.dir = 'in' and o.status = 'disputed' and o.released_at is null order by l.id`;
  const by = new Map<number, { owed: number; starts: Start[] }>();
  for (const r of rows) {
    const u = Number(r.user_id), c = by.get(u) ?? { owed: Number(r.owed), starts: [] };
    c.starts.push({ id: Number(r.id), amount: Number(r.delta), disputedAt: +new Date(r.disputed_at) });
    by.set(u, c);
  }
  const out: Case[] = [];
  for (const [payer, c] of by) {
    const t = await follow(sql, payer, c.starts);
    const users = [...new Set([...t.here.keys(), ...t.gone.keys()])].filter((u) => u !== payer);
    // Never freeze more than is still owed.
    const left = Math.min(1, c.owed / Math.max(1, users.reduce((a, u) => a + sum(t.here.get(u)), 0)));
    const holders = users.map((u) => {
      const path = [u];
      for (let p = t.from.get(u); p !== undefined && !path.includes(p); p = t.from.get(p)) path.unshift(p);
      const here = sum(t.here.get(u));
      return { userId: u, here, gone: t.gone.get(u) ?? 0, held: Math.floor(here * left), path, sources: t.sources.get(u) ?? [] };
    }).filter((h) => h.here + h.gone > 0).sort((a, b) => b.here + b.gone - a.here - a.gone);
    out.push({ userId: payer, disputed: c.starts.reduce((a, s) => a + s.amount, 0), owed: c.owed, crumbs: t.crumbs, cut: t.cut, holders, sales: t.sales });
  }
  return out;
}

/** 💧 this person cannot use for now: from someone's disputed 转入, or paid by a buyer who disputes the sale. `except`: giving it back to that payer is always allowed. */
export async function heldFor(sql: Sql, userId: number, except?: number): Promise<number> {
  const [s] = await sql`
    select coalesce(sum(o.amount), 0)::bigint as n from pay_orders o join pay_apps a on a.pid = o.pid
    where a.owner_id = ${userId} and o.dispute_at is not null and o.dispute_end is null and o.payer_id <> ${except ?? 0}`;
  return (await traceDisputes(sql)).filter((c) => c.userId !== except)
    .reduce((a, c) => a + (c.holders.find((h) => h.userId === userId)?.held ?? 0), Number(s.n));
}

/** What to tell someone: who disputed, how much of theirs is frozen, what it came from, and which sales to undo. */
export async function noticesFor(sql: Sql, userId: number) {
  const cases = await traceDisputes(sql);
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
