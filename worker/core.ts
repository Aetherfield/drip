// All money-moving SQL lives here. Each operation is one statement (one round trip),
// so it is atomic without an explicit transaction.
import type { Sql } from 'postgres';
import { isBanned } from './blocks.ts';
import { split, newCode, type Rule } from './money.ts';
import { draw } from './draw.ts';
import type { Page } from './page.ts';

/** Array literal as text, so it works with fetch_types: false (Workers). */
export const pgArray = (xs: (number | string)[]) => `{${xs.join(',')}}`;

export type User = { id: number; username: string; name: string | null; avatar: string | null; trust_level: number };

export async function upsertUser(sql: Sql, u: User) {
  await sql`
    with u as (
      insert into users (id, username, name, avatar, trust_level)
      values (${u.id}, ${u.username}, ${u.name}, ${u.avatar}, ${u.trust_level})
      on conflict (id) do update set username = excluded.username, name = excluded.name,
        avatar = excluded.avatar, trust_level = excluded.trust_level, seen_at = now()
      returning id
    )
    insert into wallets (user_id) select id from u on conflict do nothing`;
}

/** Run a transaction again when it was the one given up in a deadlock: nothing of it happened. */
export async function again<T>(f: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) try { return await f(); } catch (e: any) { if (e?.code !== '40P01' || i >= 3) throw e; }
}

export async function balanceOf(sql: Sql, userId: number): Promise<number> {
  const [r] = await sql`select balance from wallets where user_id = ${userId}`;
  return r ? Number(r.balance) : 0;
}

export type NewPacket = {
  senderId: number;
  /** 'code': 比代码 (contest.ts). 'riddle': 判定器 (riddle.ts), one free share, the pool: what somebody is paid is taken off it. Those bring their own shares. */
  kind: 'lucky' | 'equal' | 'code' | 'riddle';
  rule?: Rule; // lucky only
  title: string;
  total: number; // 分
  count: number;
  passwords: string[]; // sha-256 hex; any of them opens it. [] = no 口令
  hint?: string | null;
  public: boolean;
  openAt: Date | null;
  ttlHours: number;
  topicId?: number | null;
  /** Lowest LINUX DO trust level that may grab, 0 = anyone. */
  minLevel?: number;
  /** false = not with a 个人令牌. */
  tokensOk?: boolean;
  /** 人机验证 to pass, all of them (human.ts). */
  checks?: readonly string[];
  /** Set by sendPacket (tokens.ts). */
  requestId?: string | null;
  requestHash?: string | null;
  tokenId?: string | null;
  cover?: string;
  /** The end of its link, if the sender chose it. Taken already: LinkTaken. */
  link?: string | null;
  /** Its id, where that had to be known before. */
  id?: string;
  /** false = only the sender may add to it (raise.ts). 判定器 keep their own word for it. */
  openRaise?: boolean;
  /** 附带网页 (page.ts). */
  page?: Page;
};

/** The shares of a new 红包. `kept`: what `draws` keeps of a 拼手气. `step`: the smallest amount. */
export async function sharesOf(p: NewPacket, id: string, step = 1) {
  if (p.kind !== 'lucky') return { amounts: split(p.total / step, p.count, 'equal').map((n) => n * step), kept: null };
  const { amounts, seed, seal } = await draw({ packet: id, n: 0, total: p.total, count: p.count, step, rule: p.rule ?? { name: 'double' } });
  return { amounts, kept: { seed, seal } };
}
export class LinkTaken extends Error {}

/** Debit the sender and create the packet with its shares. null = not enough 💧, the account owes some, or is banned. `held`: frozen 💧 that must stay. */
export async function createPacket(sql: Sql, p: NewPacket, held = 0, prizes?: number[]): Promise<{ id: string; code: string } | null> {
  if ((p.kind === 'code' || p.kind === 'riddle') !== !!prizes) throw new Error('prizes');
  const id = p.id ?? crypto.randomUUID(), { amounts, kept } = prizes ? { amounts: prizes, kept: null } : await sharesOf(p, id);
  const idx = amounts.map((_, i) => i);
  const code = p.link ?? newCode();
  const rows = await sql`
    with debit as (
      update wallets set balance = balance - ${p.total}
      where user_id = ${p.senderId} and balance >= ${p.total + held} and owed = 0 and not ${isBanned(sql, p.senderId)}
      returning balance
    ), pk as (
      insert into packets (id, code, sender_id, kind, title, total, count, passwords, hint, public, open_at, expires_at, topic_id, rule, spread, request_id, request_hash, token_id, min_level, tokens_ok, checks, cover, open_raise, page_url, page_auto)
      select ${id}::uuid, ${code}, ${p.senderId}, ${p.kind}, ${p.title}, ${p.total}, ${p.count},
             ${p.passwords.length ? pgArray(p.passwords) : null}::text[], ${p.hint ?? null}, ${p.public},
             coalesce(${p.openAt}::timestamptz, now()),
             coalesce(${p.openAt}::timestamptz, now()) + make_interval(hours => ${p.ttlHours}),
             ${p.topicId ?? null}::bigint, ${p.rule?.name ?? null}, ${p.rule?.name === 'band' ? p.rule.spread : null}::int,
             ${p.requestId ?? null}, ${p.requestHash ?? null}, ${p.tokenId ?? null}::uuid, ${p.minLevel ?? 0}::int, ${p.tokensOk ?? true}::boolean, ${pgArray([...(p.checks ?? [])])}::text[], ${p.cover ?? 'red'}, ${p.openRaise ?? true}::boolean, ${p.page?.url ?? null}, ${p.page?.auto ?? null}::boolean
      from debit
      returning id
    ), sh as (
      insert into shares (packet_id, idx, amount)
      select pk.id, s.idx, s.amount from pk,
        unnest(${pgArray(idx)}::int[], ${pgArray(amounts)}::bigint[]) as s(idx, amount)
    ), dr as (
      insert into draws (packet_id, n, first, count, total, seed, seal) select pk.id, 0, 0, ${p.count}, ${p.total}, ${kept?.seed ?? null}, ${kept?.seal ?? null} from pk where ${kept !== null}::boolean
    ), led as (
      insert into ledger (user_id, delta, balance_after, kind, ref)
      select ${p.senderId}, ${-p.total}, debit.balance, 'send', pk.id::text from debit, pk
    )
    select pk.id from pk`.catch((e) => { if (p.link && e?.code === '23505' && e.constraint_name === 'packets_code_key') throw new LinkTaken(); throw e; });
  return rows.length ? { id: rows[0].id, code } : null;
}

export type GrabResult =
  | { ok: true; amount: number; balance: number; left: number; ms: number } // ms: how long after opening
  | { ok: false; reason: 'gone' | 'already' | 'not_open' | 'expired' | 'missing' | 'password' | 'level' | 'token' | 'banned' | 'blocked' };

/** What the sender asks of whoever grabs, as SQL on `packets`. */
export const letIn = (sql: Sql, userId: number, tokenId: string | null) =>
  sql`min_level <= (select trust_level from users where id = ${userId}) and (tokens_ok or ${tokenId}::uuid is null)
    and not ${isBanned(sql, userId)} and not exists (select 1 from blocks b where b.owner_id = packets.sender_id and b.user_id = ${userId})`;

/**
 * Take one free share: lock it with SKIP LOCKED, give it to the user, credit the wallet,
 * write the ledger row. One statement.
 */
export async function grab(sql: Sql, code: string, userId: number, passwordHash: string | null = null, tokenId: string | null = null, tries = 3): Promise<GrabResult> {
  try {
    const rows = await sql`
      with p as (
        select id, open_at from packets
        where code = ${code} and currency = 'drip' and kind in ('lucky', 'equal') and refunded_at is null and open_at <= now() and expires_at > now()
          and (passwords is null or ${passwordHash}::text = any(passwords)) and ${letIn(sql, userId, tokenId)}
        for key share -- a grab and the refund of what is left never overlap (refundExpired)
      ), s as (
        select sh.packet_id, sh.idx from shares sh, p
        where sh.packet_id = p.id and sh.taker_id is null
          -- someone who has one already must not hold another free share while failing
          and not exists (select 1 from shares x where x.packet_id = p.id and x.taker_id = ${userId}) and exists (select 1 from wallets where user_id = ${userId})
        order by sh.idx limit 1
        for update of sh skip locked
      ), t as (
        update shares sh set taker_id = ${userId}, taken_at = now(), token_id = ${tokenId}::uuid from s
        where sh.packet_id = s.packet_id and sh.idx = s.idx
        returning sh.amount
      ), w as (
        update wallets set balance = balance + (select amount from t)
        where user_id = ${userId} and exists (select 1 from t)
        returning balance
      ), l as (
        insert into ledger (user_id, delta, balance_after, kind, ref)
        select ${userId}, t.amount, w.balance, 'grab', (select id::text from p) from t, w
      )
      -- left is counted on the statement's snapshot, so it can lag concurrent grabs a little; display only.
      select t.amount, w.balance,
        greatest((select count(*) from shares, p where packet_id = p.id and taker_id is null) - 1, 0)::int as left,
        (select greatest(0, extract(epoch from now() - open_at) * 1000)::float8 from p) as ms
      from t, w`;
    if (rows.length) {
      return { ok: true, amount: Number(rows[0].amount), balance: Number(rows[0].balance), left: rows[0].left, ms: Math.round(Number(rows[0].ms)) };
    }
  } catch (e: any) {
    if (e?.code === '23505') return { ok: false, reason: 'already' };
    throw e;
  }
  // Nothing taken: work out why (cheap, rare path).
  const [p] = await sql`
    select open_at > now() as early, expires_at <= now() or refunded_at is not null as over,
      passwords is not null and not coalesce(${passwordHash}::text = any(passwords), false) as badpw,
      ${isBanned(sql, userId)} as banned, exists (select 1 from blocks b where b.owner_id = packets.sender_id and b.user_id = ${userId}) as blocked,
      min_level > (select trust_level from users where id = ${userId}) as low, not tokens_ok and ${tokenId}::uuid is not null as notoken,
      exists (select 1 from shares where packet_id = packets.id and taker_id = ${userId}) as mine,
      exists (select 1 from shares where packet_id = packets.id and taker_id is null) as some_left
    from packets where code = ${code}`;
  if (!p) return { ok: false, reason: 'missing' };
  if (p.mine) return { ok: false, reason: 'already' };
  if (p.over) return { ok: false, reason: 'expired' };
  if (p.banned) return { ok: false, reason: 'banned' };
  if (p.blocked) return { ok: false, reason: 'blocked' };
  if (p.low) return { ok: false, reason: 'level' };
  if (p.notoken) return { ok: false, reason: 'token' };
  if (p.badpw) return { ok: false, reason: 'password' };
  if (p.early) return { ok: false, reason: 'not_open' };
  // A share is free after all: it was in the hands of a grab that then failed.
  if (p.some_left && tries > 1) { await new Promise((ok) => setTimeout(ok, 20)); return grab(sql, code, userId, passwordHash, tokenId, tries - 1); }
  return { ok: false, reason: 'gone' };
}

/** Who has a share, once every one of them is taken; null while one is free. 💧 only: what was taken there stays taken. */
export async function takersOf(sql: Sql, code: string): Promise<Set<number> | null> {
  const rows = await sql`select s.taker_id from shares s join packets p on p.id = s.packet_id where p.code = ${code} and p.currency = 'drip' and p.kind in ('lucky', 'equal')`;
  return rows.length && rows.every((r) => r.taker_id !== null) ? new Set(rows.map((r) => Number(r.taker_id))) : null;
}

/**
 * Give back every untaken share of expired packets to their senders. Returns packets refunded.
 * Two statements on purpose. A grab that began before the packet expired may still be finishing; locking the packet
 * waits it out (or leaves the packet for the next run), and only then does a fresh look count what is left. In one
 * statement the count would come from before the lock, and that last share would be paid twice.
 */
export async function refundExpired(sql: Sql): Promise<number> {
  return sql.begin(async (tx) => {
  const t = tx as unknown as Sql;
  const due = await t`
    select id from packets
    where refunded_at is null and expires_at <= now() and (kind in ('lucky', 'equal') -- a contest waits for its judging (contest.ts)
      -- What was handed in before the end is still looked at, unless no machine comes back for a day.
      or (kind = 'riddle' and (expires_at < now() - interval '24 hours' or not exists (select 1 from tries where packet_id = packets.id and state <> 'done'))))
    order by expires_at limit 200
    for update skip locked`;
  if (!due.length) return 0;
  return closeLocked(t, due.map((r) => r.id));
  }) as Promise<number>;
}

/** The sender ends a 红包 early: nobody can grab any more and what is left comes back at once. */
export async function closePacket(sql: Sql, code: string, senderId: number): Promise<'ok' | 'missing' | 'over' | 'entered'> {
  return again(() => sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [p] = await t`select id, kind, refunded_at is not null as over from packets where code = ${code} and sender_id = ${senderId} for update`;
    if (!p) return 'missing';
    if (p.over) return 'over';
    // Once somebody has worked for it, it stays until the end.
    if (p.kind === 'code' && (await t`select 1 from entries where packet_id = ${p.id} and user_id <> ${senderId} limit 1`).length) return 'entered';
    if (p.kind === 'riddle' && (await t`select 1 from tries where packet_id = ${p.id} and user_id <> ${senderId} and state <> 'done' limit 1`).length) return 'entered';
    await t`update packets set expires_at = least(expires_at, now()) where id = ${p.id}`;
    await closeLocked(t, [p.id]);
    return 'ok';
  }) as Promise<'ok' | 'missing' | 'over' | 'entered'>);
}

/**
 * 判定器: pay these people (null: everybody) what they have together, once and for all. The 红包 is locked by the caller, so
 * nobody else moves its pool. The sender plays for nothing, and so does who was banned since: theirs stays in the pool.
 */
export async function settlePlayers(t: Sql, id: string, who: number[] | null): Promise<{ id: number; amount: number }[]> {
  const rows = await t`
    update players pl set settled_at = now() from packets p, users u
    where pl.packet_id = ${id} and p.id = pl.packet_id and u.id = pl.user_id and pl.settled_at is null and (${who === null}::boolean or pl.user_id = any(${pgArray(who ?? [])}::bigint[]))
    returning pl.user_id, case when pl.user_id = p.sender_id or u.banned_at is not null then 0 else pl.pending end as amount`;
  const all = rows.map((r) => ({ id: Number(r.user_id), amount: Number(r.amount) })), paid = all.filter((r) => r.amount > 0).sort((a, b) => a.id - b.id);
  if (!paid.length) return all;
  const [pool] = await t`select idx, amount, (select max(idx) from shares where packet_id = ${id}) as last, (select currency from packets where id = ${id}) as currency from shares where packet_id = ${id} and taker_id is null for update`;
  const left = Number(pool?.amount ?? 0) - paid.reduce((n, r) => n + r.amount, 0);
  if (!pool || left < 0) throw new Error('pool'); // never: pending is only what the pool still had (riddle.ts)
  // A share is never nothing: when the pool is used up, the last of them gets the pool itself.
  const own = left === 0 ? paid.slice(0, -1) : paid, end = left === 0 ? paid[paid.length - 1] : null;
  await t`update shares set amount = ${end?.amount ?? left}, taker_id = ${end?.id ?? null}, taken_at = case when ${!!end}::boolean then now() end where packet_id = ${id} and idx = ${pool.idx}`;
  if (own.length) await t`insert into shares (packet_id, idx, amount, taker_id, taken_at) select ${id}, ${pool.last} + x.n, x.amount, x.uid, now() from unnest(${pgArray(own.map((r) => r.id))}::bigint[], ${pgArray(own.map((r) => r.amount))}::bigint[]) with ordinality as x(uid, amount, n)`;
  if (pool.currency !== 'drip') {
    // Paid by the sender's account elsewhere (ldc.ts, retryPayouts), once this is written down. Due at once.
    await t`insert into payouts (id, packet_id, idx, user_id, amount, tried_at) select 'drip_hb_' || replace(gen_random_uuid()::text, '-', ''), packet_id, idx, taker_id, amount, now() - interval '1 day' from shares s where packet_id = ${id} and taker_id = any(${pgArray(paid.map((r) => r.id))}::bigint[])`;
    return all;
  }
  await t`
    with x as (select * from unnest(${pgArray(paid.map((r) => r.id))}::bigint[], ${pgArray(paid.map((r) => r.amount))}::bigint[]) as x(uid, amount)),
      held as (select user_id from wallets where user_id in (select uid from x) order by user_id for update),
      w as (update wallets set balance = balance + x.amount from x where user_id = x.uid and exists (select 1 from held where held.user_id = x.uid) returning user_id, balance)
    insert into ledger (user_id, delta, balance_after, kind, ref) select x.uid, x.amount, w.balance, 'grab', ${id} from x join w on w.user_id = x.uid`;
  return all;
}

/** The packets are locked by the statement before this one, so what is left cannot change any more. */
export async function closeLocked(t: Sql, ids: string[]): Promise<number> {
  // Whoever has something together in a 判定器 gets it now. What is left of the pool goes back, like any share nobody took.
  for (const r of await t`select id from packets where id = any(${pgArray(ids)}::uuid[]) and kind = 'riddle' order by id`) await settlePlayers(t, r.id, null);
  const rows = await t`
    with late as (
      update tries set state = 'done', why = 'broke', judged_at = now() where packet_id = any(${pgArray(ids)}::uuid[]) and state <> 'done'
    ), marked as (
      update packets p set refunded_at = now() where p.id = any(${pgArray(ids)}::uuid[]) returning p.id, p.sender_id, p.currency
    ), left_ as (
      select m.id, m.sender_id, coalesce(sum(s.amount), 0)::bigint as amount
      from marked m left join shares s on s.packet_id = m.id and s.taker_id is null
      where m.currency = 'drip' -- nothing was ever taken from the wallet for an LDC 红包
      group by m.id, m.sender_id
    ), per_user as (
      select sender_id, sum(amount)::bigint as amount from left_ where amount > 0 group by sender_id
    ), w as (
      update wallets set balance = balance + per_user.amount from per_user
      where wallets.user_id = per_user.sender_id
      returning wallets.user_id, wallets.balance
    ), l as (
      -- several refunds for one user in one run: balance_after is the final balance for each row
      insert into ledger (user_id, delta, balance_after, kind, ref)
      select left_.sender_id, left_.amount, w.balance, 'refund', left_.id::text
      from left_ join w on w.user_id = left_.sender_id where left_.amount > 0
    )
    select count(*)::int as n from marked`;
  // The sender's 密钥 have no use any more.
  await t`update riddles set vault = null where packet_id = any(${pgArray(ids)}::uuid[]) and vault is not null`;
  return rows[0].n as number;
}

/** Test-environment only: create 💧 out of nothing. Guarded by env in the route. */
export async function mint(sql: Sql, userId: number, amount: number) {
  await sql`
    with w as (
      update wallets set balance = balance + ${amount} where user_id = ${userId} returning balance
    )
    insert into ledger (user_id, delta, balance_after, kind, ref)
    select ${userId}, ${amount}, balance, 'mint', 'test' from w`;
}

/** Admin: add (or, with a negative amount, take back) 💧. null if it would go below zero. */
export async function adjust(sql: Sql, userId: number, amount: number, reason: string): Promise<number | null> {
  const rows = await sql`
    with w as (
      update wallets set balance = balance + ${amount}
      where user_id = ${userId} and balance + ${amount} >= 0
      returning balance
    ), l as (
      insert into ledger (user_id, delta, balance_after, kind, ref)
      select ${userId}, ${amount}, balance, 'adjust', ${reason} from w
    )
    select balance from w`;
  return rows.length ? Number(rows[0].balance) : null;
}

export const MAX_PASSWORDS = 32;

/** The sender adds more 口令 to a live 口令红包. Returns how many it has now, or null if not allowed. */
export async function addPasswords(sql: Sql, code: string, senderId: number, hashes: string[]): Promise<number | null> {
  // Everything is read from the row being updated, so two at once both count.
  const all = sql`array(select distinct x from unnest(passwords || ${pgArray(hashes)}::text[]) x)`;
  const rows = await sql`
    update packets set passwords = ${all}
    where code = ${code} and sender_id = ${senderId} and passwords is not null and refunded_at is null and expires_at > now()
      and cardinality(${all}) <= ${MAX_PASSWORDS}
    returning cardinality(passwords) as n`;
  return rows.length ? rows[0].n : null;
}

export type King = { username: string; avatar: string | null; amount: number; ms: number };
export type Titles = { fastest: King | null; luckiest: King | null; unluckiest: King | null; slowest: King | null; twins: string[] };
/**
 * 手速王: the first to take a share. 手气王: the biggest share so far (earliest wins a tie), only for
 * 拼手气; it changes hands until the 红包 is finished. 手气亡: the smallest, once three have taken.
 * 手速亡, the last one, and `twins`, the biggest amount that exactly two people got, only when it is finished.
 */
export async function kings(sql: Sql, packetId: string, lucky: boolean, final = false): Promise<Titles> {
  // The sender's own share is not in the running: a crown for oneself is no crown.
  const rows = await sql`
    with t as (
      select s.amount, u.username, u.avatar,
        greatest(0, extract(epoch from s.taken_at - p.open_at) * 1000)::float8 as ms,
        row_number() over (order by s.taken_at, s.idx) as speed,
        row_number() over (order by s.amount desc, s.taken_at, s.idx) as luck,
        row_number() over (order by s.amount, s.taken_at, s.idx) as bad,
        row_number() over (order by s.taken_at desc, s.idx desc) as slow,
        count(*) over () as n, count(*) over (partition by s.amount) as same
      from shares s join packets p on p.id = s.packet_id join users u on u.id = s.taker_id
      where s.packet_id = ${packetId} and s.taker_id is not null and s.taker_id <> p.sender_id
    ), twins as (select max(amount) as amount from t where same = 2)
    select t.*, t.amount is not distinct from twins.amount as twin from t, twins
    where speed = 1 or luck = 1 or bad = 1 or slow = 1 or t.amount = twins.amount order by speed`;
  const pick = (r: any): King | null => (r ? { username: r.username, avatar: r.avatar, amount: Number(r.amount), ms: Math.round(Number(r.ms)) } : null);
  const first = (k: 'speed' | 'luck' | 'bad' | 'slow') => rows.find((r) => Number(r[k]) === 1);
  const enough = rows.length > 0 && Number(rows[0].n) >= 3;
  const luckiest = lucky ? pick(first('luck')) : null, worst = lucky && enough ? pick(first('bad')) : null;
  return {
    fastest: pick(first('speed')), luckiest,
    // All shares alike: nobody was unlucky.
    unluckiest: worst && worst.amount < luckiest!.amount ? worst : null,
    slowest: final && enough ? pick(first('slow')) : null,
    twins: lucky && final && enough ? rows.filter((r) => r.twin).map((r) => r.username as string) : [],
  };
}
