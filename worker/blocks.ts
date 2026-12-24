// Who may not take part: one sender's 黑名单, and the 站长's 封禁. Enforced in letIn, createPacket and readKey.
import type { Sql } from 'postgres';

export const MAX_BLOCKS = 200;

export const isBanned = (sql: Sql, userId: number) => sql`exists (select 1 from users where id = ${userId}::bigint and banned_at is not null)`;

export async function banOf(sql: Sql, userId: number): Promise<{ reason: string } | null> {
  const [u] = await sql`select ban_reason from users where id = ${userId} and banned_at is not null`;
  return u ? { reason: u.ban_reason ?? '' } : null;
}

/** By name, the way people know each other. Only somebody who has logged in here can be found, and only they could grab. */
export async function block(sql: Sql, ownerId: number, username: string): Promise<'ok' | 'missing' | 'self' | 'too_many'> {
  // A name can have passed to somebody else since: whoever was here last under it is meant.
  const [u] = await sql`select id from users where lower(username) = lower(${username}) order by seen_at desc limit 1`;
  if (!u) return 'missing';
  if (Number(u.id) === ownerId) return 'self';
  const [n] = await sql`select count(*)::int as n from blocks where owner_id = ${ownerId} and user_id <> ${u.id}`;
  if (n.n >= MAX_BLOCKS) return 'too_many';
  await sql`insert into blocks (owner_id, user_id) values (${ownerId}, ${u.id}) on conflict do nothing`;
  return 'ok';
}
export async function unblock(sql: Sql, ownerId: number, userId: number) {
  await sql`delete from blocks where owner_id = ${ownerId} and user_id = ${userId}`;
}
export const blocksOf = (sql: Sql, ownerId: number) =>
  sql`select u.id, u.username, u.avatar, b.created_at from blocks b join users u on u.id = b.user_id where b.owner_id = ${ownerId} order by b.created_at desc`;

/** reason null lifts it. false = nobody by that id. */
export async function ban(sql: Sql, userId: number, reason: string | null): Promise<boolean> {
  return (await sql`
    update users set banned_at = case when ${reason}::text is null then null else coalesce(banned_at, now()) end, ban_reason = ${reason}
    where id = ${userId} returning id`).length > 0;
}
