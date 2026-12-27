// 个人令牌: what a person's own programs may do as them. It opens the few routes in ALLOWED and nothing else.
import { createHash } from 'node:crypto';
import type { Sql } from 'postgres';
import { createPacket, type NewPacket } from './core.ts';
import { today } from './credit.ts';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const hex = () => crypto.randomUUID().replaceAll('-', '');

export const MAX_TOKENS = 10;
export type Token = { id: string; userId: number; name: string; dailyLimit: number | null };

/** dailyLimit null = may look and grab, not send. */
export async function createToken(sql: Sql, userId: number, name: string, dailyLimit: number | null): Promise<string | null> {
  const token = `drip_pat_${hex()}${hex()}`;
  const rows = await sql`
    insert into tokens (user_id, hash, tail, name, daily_limit)
    select ${userId}, ${sha256(token)}, ${token.slice(-4)}, ${name}, ${dailyLimit}::bigint
    where (select count(*) from tokens where user_id = ${userId} and revoked_at is null) < ${MAX_TOKENS} returning id`;
  return rows.length ? token : null;
}

export async function readToken(sql: Sql, token: string): Promise<Token | null> {
  if (!/^drip_pat_[0-9a-f]{64}$/.test(token)) return null;
  const [t] = await sql`select id, user_id, name, daily_limit, used_at is null or used_at < now() - interval '5 minutes' as stale from tokens where hash = ${sha256(token)} and revoked_at is null`;
  if (!t) return null;
  if (t.stale) await sql`update tokens set used_at = now() where id = ${t.id}`;
  return { id: t.id, userId: Number(t.user_id), name: t.name, dailyLimit: t.daily_limit === null ? null : Number(t.daily_limit) };
}

const ALLOWED: [string, RegExp][] = [
  ['GET', /^\/api\/me$/],
  ['GET', /^\/api\/square$/],
  ['GET', /^\/api\/topic\/\d+$/],
  ['GET', /^\/api\/packets\/[^/]+$/],
  ['POST', /^\/api\/lookup$/],
  ['POST', /^\/api\/packets$/],
  ['POST', /^\/api\/packets\/[^/]+\/grab$/],
];
export const allowed = (method: string, path: string) => ALLOWED.some(([m, re]) => m === method && re.test(path));

/** What a token has sent in 红包 today. What came back later still counts. */
export async function sentToday(sql: Sql, tokenId: string): Promise<number> {
  // What was added since (加注) was not sent by the token.
  const [r] = await sql`select coalesce(sum(total - (select coalesce(sum(amount), 0) from raises where packet_id = packets.id)), 0)::bigint as n from packets where token_id = ${tokenId} and created_at >= ${today(sql)}`;
  return Number(r.n);
}

export type Sent = { ok: true; code: string; again: boolean } | { ok: false; reason: 'balance' | 'limit' | 'conflict' | 'no_token' };
type Make = (sql: Sql, p: NewPacket) => Promise<{ code: string } | null>;

/**
 * Send a 红包 once per requestId: the same one again answers with the 红包 it made the first time.
 * With a token the day's limit is checked while its row is held, so two at once cannot both fit under it.
 */
export async function sendPacket(sql: Sql, p: NewPacket, opt: { request?: { id: string; body: unknown } | null; token?: Token | null; /** Frozen 💧, asked once the wallet is locked. */ held?: (t: Sql) => Promise<number>; make?: Make }): Promise<Sent> {
  const { request, token } = opt;
  const hash = request ? sha256(JSON.stringify(request.body)) : null;
  const make: Make = opt.make ?? (async (t, x) => {
    if (!opt.held) return createPacket(t, x);
    // Lock, then look, then take: otherwise frozen 💧 could arrive between the look and the debit and go out with it.
    await t`select 1 from wallets where user_id = ${p.senderId} for update`;
    return createPacket(t, x, await opt.held(t));
  });
  const inTx: Make = async (s, x) => (await s.begin((t) => make(t as unknown as Sql, x))) as { code: string } | null
  const before = async (): Promise<Sent | null> => {
    if (!request) return null;
    const [r] = await sql`select code, request_hash from packets where sender_id = ${p.senderId} and request_id = ${request.id}`;
    return r ? (r.request_hash === hash ? { ok: true, code: r.code, again: true } : { ok: false, reason: 'conflict' }) : null;
  };
  const full = { ...p, requestId: request?.id ?? null, requestHash: hash, tokenId: token?.id ?? null };
  const old = await before();
  if (old) return old;
  let no: Sent = { ok: false, reason: 'balance' };
  try {
    const made = !token ? await inTx(sql, full) : ((await sql.begin(async (tx) => {
      const t = tx as unknown as Sql;
      const [k] = await t`select daily_limit from tokens where id = ${token.id} and revoked_at is null for update`;
      if (!k || k.daily_limit === null) { no = { ok: false, reason: 'no_token' }; return null; }
      if ((await sentToday(t, token.id)) + p.total > Number(k.daily_limit)) { no = { ok: false, reason: 'limit' }; return null; }
      return make(t, full);
    })) as { code: string } | null);
    if (made) return { ok: true, code: made.code, again: false };
  } catch (e: any) {
    if (e?.code !== '23505') throw e;
    // The same requestId got in between: answer with that one.
    const won = await before();
    if (won) return won;
    throw e;
  }
  // The twin of this request may have taken the balance or the limit.
  return (await before()) ?? no;
}
