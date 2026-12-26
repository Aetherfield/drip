// 加注: somebody adds to the pool of a 判定器 that is running. It is a gift: it changes nobody's chances, and what is left at the end
// goes to the sender with the rest (docs/raise-design.md in LeUKi/hb).
import type { Sql } from 'postgres';
import { isBanned } from './blocks.ts';
import { again } from './core.ts';
import { MAX_TOTAL } from './money.ts';

export const LEAST = 100, EACH = 10, ALL = 100;
export type Raised = { ok: true; n: number; total: number; again: boolean } | { ok: false; reason: 'missing' | 'expired' | 'off' | 'closed' | 'banned' | 'blocked' | 'many' | 'most' | 'balance' | 'held' | 'frozen' | 'conflict' };
export async function raise(sql: Sql, code: string, uid: number, amount: number, request: string, held: (t: Sql) => Promise<number>): Promise<Raised> {
  const no = (reason: Extract<Raised, { ok: false }>['reason']) => ({ ok: false, reason }) as const;
  return again(() => sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    // The 红包 first, as everybody who moves its pool does.
    const [p] = await t`
      select p.id, p.total, p.sender_id, p.currency, p.refunded_at is not null or p.expires_at <= now() as over, p.open_at > now() as early, r.open_raise, (v.decl::json ->> 'raise')::boolean as takes,
        ${isBanned(sql, uid)} as banned, exists (select 1 from blocks b where b.owner_id = p.sender_id and b.user_id = ${uid}) as blocked
      from packets p join riddles r on r.packet_id = p.id join referee_versions v on v.referee_id = r.referee_id and v.n = r.n where p.code = ${code} for update of p`;
    if (!p) return no('missing');
    const [x] = await t`select packet_id, n, amount from raises where user_id = ${uid} and request_id = ${request}`;
    if (x) return x.packet_id === p.id && Number(x.amount) === amount ? { ok: true, n: x.n, total: Number(p.total), again: true } as const : no('conflict');
    if (!p.takes || p.currency !== 'drip') return no('off');
    if (p.over || p.early) return no('expired');
    if (p.banned) return no('banned');
    if (Number(p.sender_id) !== uid) { if (!p.open_raise) return no('closed'); if (p.blocked) return no('blocked'); }
    if (Number(p.total) + amount > MAX_TOTAL) return no('most');
    const [c] = await t`select count(*)::int as n, (count(*) filter (where user_id = ${uid}))::int as mine from raises where packet_id = ${p.id}`;
    if (c.n >= ALL || c.mine >= EACH) return no('many');
    const [pool] = await t`select idx from shares where packet_id = ${p.id} and taker_id is null for update`;
    if (!pool) return no('expired');
    const [w] = await t`select balance, owed from wallets where user_id = ${uid} for update`;
    if (!w || Number(w.owed) > 0) return no('frozen');
    if (Number(w.balance) < amount) return no('balance');
    if (Number(w.balance) < amount + (await held(t))) return no('held');
    await t`with w as (update wallets set balance = balance - ${amount} where user_id = ${uid} returning balance)
      insert into ledger (user_id, delta, balance_after, kind, ref) select ${uid}, ${-amount}, balance, 'send', ${p.id} from w`;
    await t`update shares set amount = amount + ${amount} where packet_id = ${p.id} and idx = ${pool.idx}`;
    const [{ total }] = await t`update packets set total = total + ${amount} where id = ${p.id} returning total`;
    await t`insert into raises (packet_id, n, user_id, amount, request_id) values (${p.id}, ${c.n + 1}, ${uid}, ${amount}, ${request})`;
    return { ok: true, n: c.n + 1, total: Number(total), again: false } as const;
  }) as Promise<Raised>);
}
export async function raisesOf(sql: Sql, packet: string) {
  const rows = await sql`select r.n, r.amount, r.at, u.username, u.avatar, sum(r.amount) over ()::bigint as sum from raises r join users u on u.id = r.user_id where r.packet_id = ${packet} order by r.n desc limit 20`;
  return { raised: Number(rows[0]?.sum ?? 0), list: rows.map((r) => ({ n: r.n as number, amount: Number(r.amount), at: r.at as Date, username: r.username as string, avatar: r.avatar as string | null })) };
}
