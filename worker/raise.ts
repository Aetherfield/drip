// 加注: somebody adds to a 红包 that is out. It is a gift: it changes nobody's chances of what is there, and what is left at the
// end goes to the sender with the rest.
//  - 拼手气, 均分: new shares behind those that are there. The others stay as they are, and one that was empty has some again.
//  - 比代码: every prize grows by its part.   - 判定器: the pool grows, if its code can take that (meta.raise).
// LDC and 三方积分 are paid by the sender's own account elsewhere, so there only the sender can add, and nothing is taken here.
import type { Sql } from 'postgres';
import { isBanned } from './blocks.ts';
import { prizes } from './contest.ts';
import { again, pgArray } from './core.ts';
import { draw } from './draw.ts';
import { MAX_TOTAL, type Rule } from './money.ts';

export const LEAST = 100, EACH = 10, ALL = 100, SHARES = 1000;
type No = 'missing' | 'expired' | 'off' | 'closed' | 'banned' | 'blocked' | 'many' | 'most' | 'balance' | 'held' | 'frozen' | 'conflict' | 'count' | 'paused';
export type Raised = { ok: true; kind: string; n: number; total: number; again: boolean } | { ok: false; reason: No };
/** `count`: how many shares it makes; only 拼手气 and 均分 have any. */
export async function raise(sql: Sql, code: string, uid: number, amount: number, request: string, held: (t: Sql) => Promise<number>, count: number | null = null): Promise<Raised> {
  const no = (reason: No) => ({ ok: false, reason }) as const;
  return again(() => sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    // The 红包 first, as everybody who moves its pool does.
    const [p] = await t`
      select p.id, p.kind, p.total, p.count, p.rule, p.spread, p.sender_id, p.currency, p.paused is not null as paused, p.refunded_at is not null or p.expires_at <= now() as over,
        coalesce(r.open_raise, p.open_raise) as open, r.packet_id is null or (v.decl::json ->> 'raise')::boolean as takes, coalesce((select step from points where id = p.points_id), 1) as step,
        ${isBanned(sql, uid)} as banned, exists (select 1 from blocks b where b.owner_id = p.sender_id and b.user_id = ${uid}) as blocked
      from packets p left join riddles r on r.packet_id = p.id left join referee_versions v on v.referee_id = r.referee_id and v.n = r.n where p.code = ${code} for update of p`;
    if (!p) return no('missing');
    const [x] = await t`select packet_id, n, amount, count from raises where user_id = ${uid} and request_id = ${request}`;
    if (x) return x.packet_id === p.id && Number(x.amount) === amount && x.count === count ? { ok: true, kind: p.kind, n: x.n, total: Number(p.total), again: true } as const : no('conflict');
    const own = Number(p.sender_id) === uid, mine = p.currency === 'drip', parts = p.kind === 'lucky' || p.kind === 'equal', step = Number(p.step);
    if (!p.takes || (!mine && !parts)) return no('off');
    if (p.over) return no('expired');
    if (p.banned) return no('banned');
    if (!own) { if (!p.open || !mine) return no('closed'); if (p.blocked) return no('blocked'); }
    if (p.paused) return no('paused');
    if (parts !== (count !== null)) return no('count');
    if ((Number(p.total) + amount) / step > MAX_TOTAL) return no('most');
    const [c] = await t`select count(*)::int as n, (count(*) filter (where user_id = ${uid}))::int as mine from raises where packet_id = ${p.id}`;
    if (c.n >= ALL || c.mine >= EACH) return no('many');
    const n = c.n + 1;
    if (mine) {
      const [w] = await t`select balance, owed from wallets where user_id = ${uid} for update`;
      if (!w || Number(w.owed) > 0) return no('frozen');
      if (Number(w.balance) < amount) return no('balance');
      if (Number(w.balance) < amount + (await held(t))) return no('held');
    }
    // Everything that can be refused is refused before anything is written: a `no` does not undo.
    if (count !== null) {
      if (amount % step || amount / step < count) return no('count');
      const [s] = await t`select count(*)::int as n, max(idx) as last, min(amount) as least from shares where packet_id = ${p.id}`;
      if (s.n + count > SHARES) return no('most');
      let amounts: number[];
      if (p.kind === 'equal') {
        // As much each as the others have. (A remainder made the first ones of some 0.01 bigger.)
        if (amount !== Number(s.least) * count) return no('count');
        amounts = Array.from({ length: count }, () => Number(s.least));
      } else {
        const rule = (p.rule === 'band' ? { name: 'band', spread: p.spread } : { name: p.rule ?? 'double' }) as Rule, d = await draw({ packet: p.id, n, total: amount, count, step, rule });
        amounts = d.amounts;
        await t`insert into draws (packet_id, n, first, count, total, step, seed, seal) values (${p.id}, ${n}, ${s.last + 1}, ${count}, ${amount}, ${step}, ${d.seed}, ${d.seal})`;
      }
      await t`insert into shares (packet_id, idx, amount) select ${p.id}, ${s.last}::int + x.i, x.amount from unnest(${pgArray(amounts)}::bigint[]) with ordinality as x(amount, i)`;
    } else if (p.kind === 'code') {
      const now = (await t`select amount from shares where packet_id = ${p.id} order by idx`).map((r) => Number(r.amount)), add = prizes(amount, now.length, now[0] - now[now.length - 1] <= 1 || now[0] * 2 < now[now.length - 1] * 3); // the same for each, but for what rounding gave the first
      await t`update shares s set amount = s.amount + x.amount from unnest(${pgArray(add)}::bigint[]) with ordinality as x(amount, i) where s.packet_id = ${p.id} and s.idx = x.i - 1`;
    } else {
      const [pool] = await t`update shares set amount = amount + ${amount} where packet_id = ${p.id} and taker_id is null returning idx`;
      if (!pool) return no('expired');
    }
    if (mine) await t`with w as (update wallets set balance = balance - ${amount} where user_id = ${uid} returning balance)
      insert into ledger (user_id, delta, balance_after, kind, ref) select ${uid}, ${-amount}, balance, 'send', ${p.id} from w`;
    const [{ total }] = await t`update packets set total = total + ${amount}, count = count + ${count ?? 0} where id = ${p.id} returning total`;
    await t`insert into raises (packet_id, n, user_id, amount, count, request_id) values (${p.id}, ${n}, ${uid}, ${amount}, ${count}, ${request})`;
    return { ok: true, kind: p.kind, n, total: Number(total), again: false } as const;
  }) as Promise<Raised>);
}
export async function raisesOf(sql: Sql, packet: string) {
  const rows = await sql`select r.n, r.amount, r.count, r.at, u.username, u.avatar, sum(r.amount) over ()::bigint as sum from raises r join users u on u.id = r.user_id where r.packet_id = ${packet} order by r.n desc limit 20`;
  return { raised: Number(rows[0]?.sum ?? 0), list: rows.map((r) => ({ n: r.n as number, amount: Number(r.amount), count: r.count as number | null, at: r.at as Date, username: r.username as string, avatar: r.avatar as string | null })) };
}

/** 拼手气: what has been sealed, and the seed of each batch that nobody can take from any more, with its shares in order. */
export async function proofOf(sql: Sql, code: string) {
  const [p] = await sql`select id, rule, spread, refunded_at is not null as over from packets where code = ${code} and kind = 'lucky'`;
  if (!p) return null;
  const rows = await sql`
    select d.n, d.first, d.count, d.total, d.step, d.seal, case when o.open then d.seed end as seed,
      case when o.open then (select json_agg(json_build_object('amount', s.amount, 'who', u.username) order by s.idx) from shares s left join users u on u.id = s.taker_id where s.packet_id = d.packet_id and s.idx >= d.first and s.idx < d.first + d.count) end as shares
    from draws d cross join lateral (select ${p.over}::boolean or not exists (select 1 from shares s where s.packet_id = d.packet_id and s.idx >= d.first and s.idx < d.first + d.count and s.taker_id is null) as open) o
    where d.packet_id = ${p.id} order by d.n`;
  return { id: p.id as string, rule: p.rule as string | null, spread: p.spread as number | null, batches: rows.map((r) => ({ n: r.n as number, total: Number(r.total), count: r.count as number, step: Number(r.step), seal: r.seal as string, seed: r.seed as string | null, shares: r.shares as { amount: number; who: string | null }[] | null })) };
}
