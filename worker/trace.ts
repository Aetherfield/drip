// Where did disputed 💧 go?
// A 转入 is spent, then disputed at Credit. What the payer's wallet could not give back (`owed`) is
// followed through the ledger to whoever holds it now. Disputed 💧 counts as the first to leave a wallet, except in a 转出.
// Holders of a large part cannot 转出 that part while the debt stands. Nothing is taken from them:
// they may be ordinary people who grabbed a 红包 or sold something.
import type { Sql } from 'postgres';
import { pgArray } from './core.ts';

/** Below this share of the disputed 💧 a holder is left alone, */
export const HOLD_PERCENT = 20;
/** and below this one hop is not followed at all: scattered 💧 would lead to everybody. */
const DUST_PERCENT = 2;
const MAX_PEOPLE = 60;

export type Holder = { userId: number; here: number; gone: number; held: number; path: number[] };
export type Case = { userId: number; disputed: number; owed: number; scattered: number; cut: boolean; holders: Holder[] };

type Arrive = { id: number; user: number; amount: number; from: number };
type Leave = { id: number; user: number; amount: number; after: number; kind: string; ref: string | null; to: number | null };

/** Follow one payer's disputed 转入. `starts`: the ledger rows that credited them. */
async function follow(sql: Sql, payer: number, starts: Arrive[]) {
  const total = starts.reduce((a, s) => a + s.amount, 0);
  const dust = Math.max(10, (total * DUST_PERCENT) / 100);
  const here = new Map<number, number>(), gone = new Map<number, number>(), from = new Map<number, number>();
  const add = (m: Map<number, number>, k: number, v: number) => m.set(k, (m.get(k) ?? 0) + v);
  const events: (Arrive | Leave)[] = [...starts];
  let scattered = 0, cut = false;

  while (events.length) {
    let k = 0;
    for (let i = 1; i < events.length; i++) if (events[i].id < events[k].id) k = i;
    const [e] = events.splice(k, 1);

    if ('from' in e) {
      if (e.user !== payer && e.amount < dust) { scattered += e.amount; continue; }
      if (!here.has(e.user)) {
        if (here.size >= MAX_PEOPLE) { cut = true; scattered += e.amount; continue; }
        if (e.user !== payer) from.set(e.user, e.from);
        // First time here: everything this person sent out afterwards. A failed 转出 came back, so it never left.
        const rows = await sql`
          select l.id, -l.delta as amount, l.balance_after, l.kind, l.ref, t.to_id
          from ledger l left join transfers t on t.id = l.ref left join credit_orders o on o.id = l.ref and l.kind = 'withdraw'
          where l.user_id = ${e.user} and l.id > ${e.id} and l.delta < 0 and o.status is distinct from 'failed'
          order by l.id limit 500`;
        if (rows.length === 500) cut = true;
        for (const r of rows) events.push({ id: Number(r.id), user: e.user, amount: Number(r.amount), after: Number(r.balance_after), kind: r.kind, ref: r.ref, to: r.to_id === null ? null : Number(r.to_id) });
      }
      add(here, e.user, e.amount);
      continue;
    }

    // A 转出 takes the person's own 💧 first: the disputed part has left only if the wallet can no longer hold it.
    // Counted the other way, each small 转出 would shrink the hold until all of it was out.
    const has = here.get(e.user) ?? 0;
    const moved = e.kind === 'withdraw' ? Math.max(0, has - e.after) : Math.min(has, e.amount);
    if (!moved) continue;
    add(here, e.user, -moved);
    if (e.kind === 'withdraw') add(gone, e.user, moved);
    else if (e.kind === 'transfer_out' && e.to !== null) events.push({ id: e.id, user: e.to, amount: moved, from: e.user });
    else if (e.kind === 'send' && e.ref) {
      // Everyone who took a share got the same mix; what nobody took goes back to the sender.
      const rows = await sql`select id, user_id, delta from ledger where ref = ${e.ref} and kind in ('grab', 'refund')`;
      for (const r of rows) {
        const part = Math.floor((moved * Number(r.delta)) / e.amount);
        if (part) events.push({ id: Number(r.id), user: Number(r.user_id), amount: part, from: e.user });
      }
    }
    // 'dispute' and a 站长 deduction: already taken back, nothing left to follow.
  }
  return { total, here, gone, from, scattered, cut };
}

/** Every payer whose dispute left a debt, and who has their 💧 now. No debts: one cheap query. */
export async function traceDisputes(sql: Sql): Promise<Case[]> {
  const rows = await sql`
    select l.id, l.user_id, l.delta, w.owed
    from wallets w join credit_orders o on o.user_id = w.user_id join ledger l on l.ref = o.id and l.kind = 'deposit'
    where w.owed > 0 and o.dir = 'in' and o.status = 'disputed' and o.released_at is null order by l.id`;
  const by = new Map<number, { owed: number; starts: Arrive[] }>();
  for (const r of rows) {
    const u = Number(r.user_id), c = by.get(u) ?? { owed: Number(r.owed), starts: [] };
    c.starts.push({ id: Number(r.id), user: u, amount: Number(r.delta), from: u });
    by.set(u, c);
  }
  const out: Case[] = [];
  for (const [payer, c] of by) {
    const t = await follow(sql, payer, c.starts);
    const users = [...new Set([...t.here.keys(), ...t.gone.keys()])].filter((u) => u !== payer);
    const got = (u: number) => (t.here.get(u) ?? 0) + (t.gone.get(u) ?? 0);
    // Whatever the payer has paid off since no longer needs holding.
    const left = Math.min(1, c.owed / Math.max(1, users.reduce((a, u) => a + got(u), 0)));
    const holders = users.filter((u) => got(u) > 0).map((u) => {
      const path = [u];
      for (let p = t.from.get(u); p !== undefined && !path.includes(p); p = t.from.get(p)) path.unshift(p);
      const here = t.here.get(u) ?? 0;
      return { userId: u, here, gone: t.gone.get(u) ?? 0, held: got(u) * 100 >= t.total * HOLD_PERCENT ? Math.floor(here * left) : 0, path };
    }).sort((a, b) => b.here + b.gone - a.here - a.gone);
    out.push({ userId: payer, disputed: t.total, owed: c.owed, scattered: t.scattered, cut: t.cut, holders });
  }
  return out;
}

/** 💧 this person cannot 转出 for now. */
export async function heldFor(sql: Sql, userId: number): Promise<number> {
  return (await traceDisputes(sql)).reduce((a, c) => a + (c.holders.find((h) => h.userId === userId)?.held ?? 0), 0);
}

export async function namesOf(sql: Sql, ids: number[]): Promise<Map<number, string>> {
  const rows = ids.length ? await sql`select id, username from users where id = any(${pgArray(ids)}::bigint[])` : [];
  return new Map(rows.map((r) => [Number(r.id), r.username as string]));
}
