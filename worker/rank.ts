// 排行榜: who gave most and who got most. Only what really changed hands counts: what somebody took of their own 红包, what came
// back and LDC that Credit has not confirmed do not. 加注 counts for whoever added it: of everything taken, each giver has the
// part they put in. 三方积分 are no money of ours and stay out.
import type { Sql } from 'postgres';

export type Place = { id: number; username: string; avatar: string | null; hidden: boolean; amount: number; n: number };
export async function rankOf(sql: Sql, days: number | null): Promise<{ sent: Place[]; got: Place[] }> {
  const rows = await sql`
    with took as (
      select s.packet_id, s.taker_id as uid, sum(s.amount) as amount from shares s join packets p on p.id = s.packet_id
      where s.taker_id is not null and p.currency in ('drip', 'ldc') and (${days}::int is null or s.taken_at > now() - make_interval(days => ${days}::int))
        and (p.currency = 'drip' or exists (select 1 from payouts o where o.packet_id = s.packet_id and o.idx = s.idx and o.user_id = s.taker_id and o.status = 'done'))
      group by 1, 2
    ), here as (select packet_id, sum(amount) as amount from took group by 1
    ), gave as (
      select h.packet_id, x.uid, x.amount, p.total from here h join packets p on p.id = h.packet_id cross join lateral (
        select uid, sum(amount) as amount from (
          select p.sender_id as uid, p.total - (select coalesce(sum(amount), 0) from raises where packet_id = p.id) as amount union all select user_id, amount from raises where packet_id = p.id) y group by uid) x
    ), sent as (
      select g.uid, g.packet_id, (h.amount - coalesce(o.amount, 0)) * g.amount / g.total as amount from gave g join here h on h.packet_id = g.packet_id left join took o on o.packet_id = g.packet_id and o.uid = g.uid
    ), got as (
      select o.uid, o.packet_id, o.amount * (1 - coalesce(g.amount, 0)::numeric / p.total) as amount from took o join packets p on p.id = o.packet_id left join gave g on g.packet_id = o.packet_id and g.uid = o.uid
    ), sums as (
      select 'sent' as side, uid, round(sum(amount))::bigint as amount, (count(*) filter (where amount > 0))::int as n from sent group by uid
      union all select 'got', uid, round(sum(amount))::bigint, (count(*) filter (where amount > 0))::int from got group by uid
    )
    select s.*, u.username, u.avatar, u.rank_hidden from sums s join users u on u.id = s.uid where s.amount > 0 and u.banned_at is null order by s.amount desc, s.n desc, s.uid`;
  const side = (k: string) => rows.filter((r) => r.side === k).map((r) => ({ id: Number(r.uid), username: r.username, avatar: r.avatar, hidden: r.rank_hidden, amount: Number(r.amount), n: r.n }));
  return { sent: side('sent'), got: side('got') };
}
