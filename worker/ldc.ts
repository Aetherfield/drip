// 红包 that are not paid by Drip: LDC (the sender's own Credit app) and 三方积分 (a key of the sender's at another site) pay every taker; Drip only decides who gets which share.
// A taken share is a promise: it is paid, or retried, or (when the taker cannot receive LDC) given back.
import type { Sql } from 'postgres';
import { newCode } from './money.ts';
import { letIn, LinkTaken, pgArray, sharesOf, type GrabResult, type NewPacket } from './core.ts';
import { isBanned } from './blocks.ts';
import { distribute, queryOrder } from './credit.ts';
import { transferAt, type Points } from './points.ts';

/** null = the sender has no 商户 (or no key for these points) saved, or is banned. `points`: in whole steps of theirs. */
export async function createLdcPacket(sql: Sql, p: NewPacket, points: Points | null = null, pool?: number): Promise<{ id: string; code: string } | null> {
  const k = points?.step ?? 1, id = p.id ?? crypto.randomUUID(), { amounts, kept } = pool ? { amounts: [pool], kept: null } : await sharesOf(p, id, k);
  const code = p.link ?? newCode();
  const rows = await sql`
    with pk as (
      insert into packets (id, code, sender_id, kind, title, total, count, passwords, hint, public, open_at, expires_at, topic_id, rule, spread, request_id, request_hash, min_level, tokens_ok, checks, cover, page_url, page_auto, currency, points_id, pid, secret_enc)
      select ${id}::uuid, ${code}, m.user_id, ${p.kind}, ${p.title}, ${p.total}, ${p.count},
             ${p.passwords.length ? pgArray(p.passwords) : null}::text[], ${p.hint ?? null}, ${p.public},
             coalesce(${p.openAt}::timestamptz, now()),
             coalesce(${p.openAt}::timestamptz, now()) + make_interval(hours => ${p.ttlHours}),
             ${p.topicId ?? null}::bigint, ${p.rule?.name ?? null}, ${p.rule?.name === 'band' ? p.rule.spread : null}::int, ${p.requestId ?? null}, ${p.requestHash ?? null}, ${p.minLevel ?? 0}::int, ${p.tokensOk ?? true}::boolean, ${pgArray([...(p.checks ?? [])])}::text[], ${p.cover ?? 'red'}, ${p.page?.url ?? null}, ${p.page?.auto ?? null}::boolean, ${points ? 'points' : 'ldc'}, ${points?.id ?? null}::uuid, m.pid, m.secret_enc
      from (${points ? sql`select user_id, null::text as pid, key_enc as secret_enc from points_keys where points_id = ${points.id}` : sql`select user_id, pid, secret_enc from user_merchants`}) m where m.user_id = ${p.senderId} and not ${isBanned(sql, p.senderId)}
      returning id
    ), sh as (
      insert into shares (packet_id, idx, amount)
      select pk.id, s.idx, s.amount from pk,
        unnest(${pgArray(amounts.map((_, i) => i))}::int[], ${pgArray(amounts)}::bigint[]) as s(idx, amount)
    ), dr as (
      insert into draws (packet_id, n, first, count, total, step, seed, seal) select pk.id, 0, 0, ${p.count}, ${p.total}, ${k}::bigint, ${kept?.seed ?? null}, ${kept?.seal ?? null} from pk where ${kept !== null}::boolean
    )
    select id from pk`.catch((e) => { if (p.link && e?.code === '23505' && e.constraint_name === 'packets_code_key') throw new LinkTaken(); throw e; });
  return rows.length ? { id: rows[0].id, code } : null;
}

export type LdcGrab =
  | { ok: true; amount: number; left: number; ms: number; payout: string; pid: string; secretEnc: string; title: string; /** 三方积分: where. */ url: string | null }
  | { ok: false; reason: Extract<GrabResult, { ok: false }>['reason'] | 'own' | 'paused' };

export async function grabLdc(sql: Sql, code: string, userId: number, passwordHash: string | null = null, tokenId: string | null = null): Promise<LdcGrab> {
  const payout = `drip_hb_${crypto.randomUUID().replaceAll('-', '')}`;
  try {
    const rows = await sql`
      with p as (
        select id, open_at, pid, secret_enc, title, (select url from points where id = points_id) as url from packets
        where code = ${code} and currency <> 'drip' and kind in ('lucky', 'equal') and paused is null and secret_enc is not null and sender_id <> ${userId}
          and refunded_at is null and open_at <= now() and expires_at > now()
          and (passwords is null or ${passwordHash}::text = any(passwords)) and ${letIn(sql, userId, tokenId)}
        for key share -- so forgetSecrets cannot erase the key under a grab that is still finishing
      ), s as (
        select sh.packet_id, sh.idx from shares sh, p
        where sh.packet_id = p.id and sh.taker_id is null
        order by sh.idx limit 1
        for update of sh skip locked
      ), t as (
        update shares sh set taker_id = ${userId}, taken_at = now(), token_id = ${tokenId}::uuid from s
        where sh.packet_id = s.packet_id and sh.idx = s.idx
        returning sh.packet_id, sh.idx, sh.amount
      ), o as (
        insert into payouts (id, packet_id, idx, user_id, amount) select ${payout}, packet_id, idx, ${userId}, amount from t
      )
      select t.amount, p.pid, p.secret_enc, p.title, p.url,
        greatest((select count(*) from shares where packet_id = p.id and taker_id is null) - 1, 0)::int as left,
        greatest(0, extract(epoch from now() - p.open_at) * 1000)::float8 as ms
      from t, p`;
    if (rows.length) {
      const r = rows[0];
      return { ok: true, amount: Number(r.amount), left: r.left, ms: Math.round(Number(r.ms)), payout, pid: r.pid, secretEnc: r.secret_enc, title: r.title, url: r.url };
    }
  } catch (e: any) {
    if (e?.code === '23505') return { ok: false, reason: 'already' };
    throw e;
  }
  const [p] = await sql`
    select sender_id = ${userId} as own, paused is not null as paused, open_at > now() as early,
      expires_at <= now() or refunded_at is not null as over,
      passwords is not null and not coalesce(${passwordHash}::text = any(passwords), false) as badpw,
      ${isBanned(sql, userId)} as banned, exists (select 1 from blocks b where b.owner_id = packets.sender_id and b.user_id = ${userId}) as blocked,
      min_level > (select trust_level from users where id = ${userId}) as low, not tokens_ok and ${tokenId}::uuid is not null as notoken,
      exists (select 1 from shares where packet_id = packets.id and taker_id = ${userId}) as mine,
      exists (select 1 from shares where packet_id = packets.id and taker_id is null) as some_left
    from packets where code = ${code}`;
  if (!p) return { ok: false, reason: 'missing' };
  if (p.mine) return { ok: false, reason: 'already' };
  if (p.own) return { ok: false, reason: 'own' };
  if (p.over) return { ok: false, reason: 'expired' };
  if (p.banned) return { ok: false, reason: 'banned' };
  if (p.blocked) return { ok: false, reason: 'blocked' };
  if (p.low) return { ok: false, reason: 'level' };
  if (p.notoken) return { ok: false, reason: 'token' };
  if (p.badpw) return { ok: false, reason: 'password' };
  if (p.early) return { ok: false, reason: 'not_open' };
  if (p.paused && p.some_left) return { ok: false, reason: 'paused' };
  return { ok: false, reason: 'gone' };
}

/** Refusals that are about the sender, so nobody else can be paid either. Any other may be about that one taker. */
const SENDER_SIDE = '余额不足|每日限额|认证失败', NOBODY = '收款人不存在';

export type Pay = { id: string; userId: number; username: string; amount: number };
export type PayStatus = 'done' | 'pending' | 'failed' | 'void';

const done = async (sql: Sql, id: string, tradeNo: string) => {
  await sql`update payouts set status = 'done', trade_no = ${tradeNo}, note = null, done_at = now() where id = ${id} and status in ('pending', 'failed')`;
  return 'done' as const;
};

/**
 * Pay one share. Calling it again for the same payout is safe: Credit takes each out_trade_no once.
 *  - The taker has no Credit account: void the payout and put the share back.
 *  - The sender cannot pay (balance, daily limit, bad key): keep the promise, pause the 红包.
 *  - Refused for another reason: keep the promise, and pause only once a second taker is refused as well.
 *  - No clear answer: stay pending; the cron looks it up.
 */
export async function payShare(sql: Sql, pid: string, secret: string, o: Pay, f: typeof fetch = fetch): Promise<{ status: PayStatus; note?: string }> {
  const r = await distribute(pid, secret, { id: o.id, userId: o.userId, username: o.username, gross: o.amount, remark: 'Drip 红包' }, f);
  if (r.sent) return { status: await done(sql, o.id, r.tradeNo) };
  const q = await queryOrder(pid, secret, o.id, f);
  if (q.state === 'paid') return { status: await done(sql, o.id, q.tradeNo) };
  if (!r.answered || (q.state !== 'missing' && r.msg !== '认证失败')) return { status: 'pending', note: r.msg };
  if (r.msg === '收款人不存在') return giveBack(sql, o, r.msg);
  return keepOwing(sql, o, r.msg);
}
/** Nobody there to be paid: the share is free again. */
async function giveBack(sql: Sql, o: Pay, why: string): Promise<{ status: PayStatus; note: string }> {
    await sql`
      with o as (
        update payouts set status = 'void', note = ${why}, done_at = now() where id = ${o.id} and status in ('pending', 'failed')
        returning packet_id, idx, user_id
      )
      update shares s set taker_id = null, taken_at = null, token_id = null from o
      where s.packet_id = o.packet_id and s.idx = o.idx and s.taker_id = o.user_id`;
    return { status: 'void', note: why };
}
/** The promise stays. If it is the sender who cannot pay, or a second taker is refused, the 红包 stops for now. */
async function keepOwing(sql: Sql, o: Pay, why: string): Promise<{ status: PayStatus; note: string }> {
  await sql`
    with o as (
      update payouts set status = 'failed', note = ${why.slice(0, 200)} where id = ${o.id} and status in ('pending', 'failed') returning id, packet_id
    )
    update packets p set paused = ${why.slice(0, 200)} from o where p.id = o.packet_id and p.paused is null
      and (${why} ~ ${SENDER_SIDE} or (${why} <> ${NOBODY} and exists (select 1 from payouts x where x.packet_id = o.packet_id and x.id <> o.id and x.status = 'failed' and x.note <> ${NOBODY})))`;
  return { status: 'failed', note: why };
}
/** The same for 三方积分. In a 判定器 what somebody won stays theirs: they can open an account there and get it then. */
export async function payPoints(sql: Sql, url: string, key: string, o: Pay & { title: string; keep: boolean }, f?: typeof fetch): Promise<{ status: PayStatus; note?: string }> {
  const r = await transferAt(url, key, { ...o, remark: [...`Drip · ${o.title}`].slice(0, 60).join('') }, f);
  if (r.state === 'paid') return { status: await done(sql, o.id, r.tradeNo) };
  if (r.state === 'unknown') return { status: 'pending', note: r.why };
  return r.why === NOBODY && !o.keep ? giveBack(sql, o, r.why) : keepOwing(sql, o, r.why);
}

/**
 * Pay what is still owed on LDC 红包, oldest try first; a 红包 whose promises are all kept opens again.
 * Claiming a row by moving tried_at keeps two runs from sending the same one side by side. The list takes a while to
 * work through, so each row is claimed once more right before it is sent: another run may have settled it meanwhile.
 */
export async function retryPayouts(sql: Sql, open: (sealed: string) => Promise<string>, opt: { packetId?: string; /** Of one person only. */ userId?: number; limit: number; waitSeconds: number }, f: typeof fetch = fetch): Promise<{ tried: number; done: number; note: string | null }> {
  const rows = await sql`
    with c as (
      select y.id from payouts y where y.status in ('pending', 'failed') and y.tried_at < now() - make_interval(secs => ${opt.waitSeconds}) and y.id in (
        select o.id from payouts o join packets p on p.id = o.packet_id
        where o.status in ('pending', 'failed') and p.secret_enc is not null
          and o.tried_at < now() - make_interval(secs => ${opt.waitSeconds})
          and o.created_at > now() - interval '14 days'
          and (${opt.userId ?? null}::bigint is null or o.user_id = ${opt.userId ?? null}::bigint)
          and (${opt.packetId ?? null}::uuid is null or o.packet_id = ${opt.packetId ?? null}::uuid)
        -- one of each sender's before a second of anybody's
        order by row_number() over (partition by p.sender_id order by o.tried_at), o.tried_at limit ${opt.limit})
      for update skip locked
    )
    update payouts o set tried_at = now() from c, packets p, users u
    where o.id = c.id and p.id = o.packet_id and u.id = o.user_id
    returning o.id, o.user_id, o.amount, o.packet_id, o.tried_at::text as claimed, p.pid, p.secret_enc, p.title, p.kind = 'riddle' as keep, (select url from points where id = p.points_id) as url, u.username`;
  let ok = 0, note: string | null = null;
  const stuck = new Set<string>();
  for (const r of rows) {
    if (stuck.has(r.packet_id)) continue; // the sender still cannot pay: no use asking again for the next one
    const mine = await sql`update payouts set tried_at = clock_timestamp() where id = ${r.id} and status in ('pending', 'failed') and tried_at::text = ${r.claimed} returning id`;
    if (!mine.length) continue;
    const o = { id: r.id, userId: Number(r.user_id), username: r.username, amount: Number(r.amount) }, secret = await open(r.secret_enc);
    const x = r.url ? await payPoints(sql, r.url, secret, { ...o, title: r.title, keep: r.keep }, f) : await payShare(sql, r.pid, secret, o, f);
    if (x.status === 'done') ok++;
    else note = x.note ?? null;
    if (x.status === 'failed' && x.note !== NOBODY) stuck.add(r.packet_id);
  }
  await sql`
    update packets p set paused = null
    where p.paused is not null and not exists (select 1 from payouts o where o.packet_id = p.id and o.status = 'failed' and o.note ~ ${SENDER_SIDE})
      and (select count(*) from payouts o where o.packet_id = p.id and o.status = 'failed' and o.note <> ${NOBODY}) < 2`;
  return { tried: rows.length, done: ok, note };
}

/** Finished and fully paid (or given up after 14 days): the copied secret has no use any more. */
export async function forgetSecrets(sql: Sql) {
  await sql`
    update packets p set secret_enc = null
    where p.currency <> 'drip' and p.secret_enc is not null and p.refunded_at is not null
      and not exists (select 1 from payouts o where o.packet_id = p.id and o.status in ('pending', 'failed') and o.created_at > now() - interval '14 days')`;
}
