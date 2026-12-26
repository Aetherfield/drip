// 卡 and 邀请. The number is public, like an address. The CVV on the back is what pays, so everything about it is here:
// who may see it, how often it may be guessed, and how much it can spend.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Sql } from 'postgres';
import { payOrder, type PayResult } from './open.ts';
import { usualDevice } from './promo.ts';

export type Tier = 'drip' | 'pro' | 'max';
export type Look = Exclude<Tier, 'drip'> | 'staff';
const RANK: Record<Tier, number> = { drip: 0, pro: 1, max: 2 };

/** Evenly spread, unlike a remainder of a random number. */
function digits(n: number): string {
  let s = '';
  while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 250 && s.length < n) s += b % 10;
  return s;
}
const letters = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => 'abcdefghjkmnpqrstuvwxyz234567890'[b & 31]).join('');

// ---------- the card ----------
export async function cardOf(sql: Sql, uid: number) {
  for (let i = 0; i < 5; i++) {
    const [c] = await sql`
      select c.number, c.tier, c.given, c.face, c.sign, g.at as signed_at, c.greeted_at, c.cvv_enc is not null as cvv, case when c.locked_until > now() then c.locked_until end as locked, i.username as inviter, u.created_at as since
      from cards c join users u on u.id = c.user_id left join users i on i.id = c.inviter_id left join signs g on g.user_id = c.user_id where c.user_id = ${uid}`;
    if (c) return { number: c.number as string, tier: c.tier as Tier, face: (c.face ?? null) as string | null, /** Where the picture is; or the lines of one of the first. */ sign: (c.signed_at ? `/api/card/sign?v=${+new Date(c.signed_at)}` : c.sign ?? null) as string | null, given: c.given as Tier, greeted: !!c.greeted_at, cvv: c.cvv as boolean, locked: (c.locked ?? null) as string | null, inviter: (c.inviter ?? null) as string | null, since: c.since as string };
    // Taken by somebody else's: drawn again.
    await sql`insert into cards (user_id, number) values (${uid}, ${`0254${digits(8)}`}) on conflict do nothing`;
  }
  throw new Error('no free card number');
}
export const greeted = (sql: Sql, uid: number) => sql`update cards set greeted_at = coalesce(greeted_at, now()) where user_id = ${uid}`;

/** Down, or back up to what they were once given. */
export async function setTier(sql: Sql, uid: number, tier: Tier): Promise<boolean> {
  // A 卡面 goes with a tier; back down, the card looks as it did.
  const may = (Object.keys(RANK) as Tier[]).filter((x) => RANK[x] >= RANK[tier]);
  return (await sql`update cards set tier = ${tier}, face = null where user_id = ${uid} and given = any(${`{${may.join()}}`}::text[]) returning 1`).length > 0;
}

export const setFace = (sql: Sql, uid: number, face: string | null) => sql`update cards set face = ${face} where user_id = ${uid}`;

// 签名: a picture of ink. It is only for its owner to look at; nothing is paid by it.
export const MAX_SIGN = 262_144;
/** A PNG of sane size, by its own header. Nobody but its owner is ever sent it. */
export function readSign(s: string): Uint8Array | null {
  if (s.length > (MAX_SIGN / 3) * 4 + 4 || !/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(s)) return null;
  const b = Buffer.from(s, 'base64');
  if (b.length < 60 || b.length > MAX_SIGN || b.toString('latin1', 12, 16) !== 'IHDR' || b.toString('latin1', b.length - 8, b.length - 4) !== 'IEND') return null;
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  return w > 0 && h > 0 && w <= 2400 && h <= 1200 ? b : null;
}
export const signOf = async (sql: Sql, uid: number): Promise<Uint8Array | null> => (await sql`select png from signs where user_id = ${uid}`)[0]?.png ?? null;
export async function setSign(sql: Sql, uid: number, png: Uint8Array | null): Promise<void> {
  await sql.begin(async (t) => {
    if (png) await t`insert into signs (user_id, png) values (${uid}, ${png}) on conflict (user_id) do update set png = excluded.png, at = clock_timestamp()`;
    else await t`delete from signs where user_id = ${uid}`;
    await t`update cards set sign = null where user_id = ${uid} and sign is not null`;
  });
}

type Seal = (s: string) => Promise<string>;
type Open = (s: string) => Promise<string>;
/** The one it has, or a first one. `fresh`: a new one, and with it an end to the lock. */
export async function readCvv(sql: Sql, uid: number, seal: Seal, open: Open, fresh: boolean): Promise<string> {
  return (await sql.begin(async (t) => {
    const [c] = await t`select cvv_enc from cards where user_id = ${uid} for update`;
    // Not to be read any more after SESSION_SECRET changed: then a new one.
    const old = c?.cvv_enc && !fresh ? await open(c.cvv_enc).catch(() => null) : null;
    if (old) return old;
    const cvv = digits(6);
    await t`update cards set cvv_enc = ${await seal(cvv)}, tries = 0, locked_until = null where user_id = ${uid}`;
    return cvv;
  })) as string;
}

// ---------- 用卡付 ----------
/** 分. Above either: log in. */
export const CARD_ONCE = 20_00, CARD_DAY = 50_00;
export const CARD_TRIES = 5;

const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
export const numberOf = (s: string) => { const n = s.replace(/[\s-]/g, ''); return /^0254\d{8}$/.test(n) ? n : null; };

/** Whose card this is, if the CVV is right. Every way of being wrong answers alike. A wrong one is counted before the answer goes out. */
export async function checkCvv(sql: Sql, open: Open, who: string, cvv: string): Promise<number | null> {
  const number = numberOf(who), name = who.trim().replace(/^@/, '');
  return (await sql.begin(async (t) => {
    const [u] = number
      ? await t`select user_id as id from cards where number = ${number}`
      : await t`select id from users where lower(username) = lower(${name}) order by seen_at desc limit 1`; // see blocks.ts
    if (!u) return null;
    const [c] = await t`
      select c.cvv_enc, c.locked_until > now() as locked, c.locked_until is not null as was, u.banned_at is not null as banned
      from cards c join users u on u.id = c.user_id where c.user_id = ${u.id} for update of c`;
    if (!c?.cvv_enc || c.locked || c.banned) return null;
    if (same(await open(c.cvv_enc).catch(() => ''), cvv)) { await t`update cards set tries = 0, locked_until = null where user_id = ${u.id}`; return Number(u.id); }
    // An hour is over: counted anew.
    await t`
      update cards set tries = case when ${c.was} then 1 else tries + 1 end,
        locked_until = case when not ${c.was} and tries + 1 >= ${CARD_TRIES} then now() + interval '1 hour' end
      where user_id = ${u.id}`;
    return null;
  })) as number | null;
}

export type CardPay = { r: PayResult | 'card' | 'card_once' | 'card_day'; uid?: number };
export async function payByCard(sql: Sql, open: Open, id: string, who: string, cvv: string): Promise<CardPay> {
  const [o] = await sql`select o.status, o.amount, (o.expires_at <= now() or o.cancelled_at is not null) as expired, a.closed_at from pay_orders o join pay_apps a on a.pid = o.pid where o.id = ${id}`;
  // Said before the CVV is looked at, so that these answers say nothing about it.
  if (!o || o.closed_at) return { r: 'missing' };
  if (o.status !== 'unpaid') return { r: 'done' };
  if (o.expired) return { r: 'expired' };
  if (Number(o.amount) > CARD_ONCE) return { r: 'card_once' };
  const uid = await checkCvv(sql, open, who, cvv);
  if (!uid) return { r: 'card' };
  return { r: await payOrder(sql, id, uid, await usualDevice(sql, uid), undefined, CARD_DAY), uid };
}

/** Wrong CVVs from one place, and from everywhere together: the count on a card does not see somebody who tries a few on each. */
export class Guesses {
  #at = new Map<string, number[]>();
  static readonly PLACE = 10; static readonly ALL = 100; static readonly MS = 3600_000;
  #left(key: string, now: number) { const l = (this.#at.get(key) ?? []).filter((x) => x > now - Guesses.MS); l.length ? this.#at.set(key, l) : this.#at.delete(key); return l; }
  blocked(place: string, now = Date.now()) { return this.#left(place, now).length >= Guesses.PLACE || this.#left('*', now).length >= Guesses.ALL; }
  /** It was not a wrong one after all. */
  right(place: string) { for (const k of [place, '*']) this.#at.get(k)?.pop(); }
  wrong(place: string, now = Date.now()) { for (const k of [place, '*']) this.#at.set(k, [...this.#left(k, now), now]); }
}

// ---------- admins ----------
export const adminsOf = async (sql: Sql) => new Set((await sql`select user_id from admins where ended_at is null`).map((r) => Number(r.user_id)));
/** Not one any more. What they had sent out to make others admins ends with it. */
export async function endAdmin(sql: Sql, uid: number): Promise<boolean> {
  return (await sql.begin(async (t) => {
    const rows = await t`update admins set ended_at = now() where user_id = ${uid} and ended_at is null returning 1`;
    if (rows.length) await t`update invites set ended_at = now() where by_id = ${uid} and look = 'staff' and ended_at is null`;
    return rows.length > 0;
  })) as boolean;
}

// ---------- 邀请 ----------
/** How many somebody may bring in. Null: as many as they like. */
export const QUOTA: Record<Tier, Partial<Record<Look, number>>> = { drip: {}, pro: { pro: 3 }, max: { pro: 10, max: 2 } };
export const YEAR = 365 * 1440;

/** Used up: who came, and the seats that are still open. An invitation that ended gives its empty seats back. */
async function used(t: Sql, uid: number, look: Look): Promise<number> {
  const [r] = await t`select coalesce(sum(case when ended_at is null and ends_at > now() then most else taken end), 0)::int as n from invites where by_id = ${uid} and look = ${look}`;
  return r.n;
}
export async function rights(sql: Sql, uid: number, admin: boolean): Promise<{ look: Look; left: number | null }[]> {
  if (admin) return (['pro', 'max', 'staff'] as const).map((look) => ({ look, left: null }));
  const { tier } = await cardOf(sql, uid);
  return Promise.all((Object.entries(QUOTA[tier]) as [Look, number][]).map(async ([look, n]) => ({ look, left: Math.max(0, n - (await used(sql, uid, look))) })));
}

const view = (x: any, takers: any[] = []) => ({
  id: x.id as string, look: x.look as Look, who: x.who as string | null, most: x.most as number, endsAt: +new Date(x.ends_at), ended: !!x.ended_at, code: x.code as string,
  taken: takers.filter((k) => k.invite_id === x.id).map((k) => ({ name: k.username as string, at: +new Date(k.at) })),
});
export async function invitesOf(sql: Sql, uid: number) {
  const rows = await sql`select * from invites where by_id = ${uid} order by created_at desc limit 100`;
  if (!rows.length) return [];
  const takers = await sql`select k.invite_id, k.at, u.username from invite_takes k join invites i on i.id = k.invite_id join users u on u.id = k.user_id where i.by_id = ${uid} order by k.at`;
  return rows.map((x) => view(x, takers));
}

export type Asked = { look: Look; who: string | null; most: number; minutes: number };
export async function invite(sql: Sql, uid: number, admin: boolean, a: Asked): Promise<ReturnType<typeof view> | 'not_yours' | 'quota' | 'missing' | 'self'> {
  return (await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [me] = await t`select tier from cards where user_id = ${uid} for update`; // two at once would both see the same seats
    const n = admin ? null : QUOTA[(me?.tier ?? 'drip') as Tier][a.look];
    if (n === undefined) return 'not_yours';
    if (n !== null && (await used(t, uid, a.look)) + a.most > n) return 'quota';
    const [u] = a.who ? await t`select id, username from users where lower(username) = lower(${a.who}) order by seen_at desc limit 1` : [];
    if (u && Number(u.id) === uid) return 'self';
    if (a.look === 'staff' && !u) return 'missing';
    const [x] = await t`
      insert into invites (code, by_id, look, who, who_id, most, ends_at)
      values (${letters(16)}, ${uid}, ${a.look}, ${u?.username ?? a.who}, ${u?.id ?? null}, ${a.most}, now() + make_interval(mins => ${a.minutes})) returning *`;
    return view(x);
  })) as any;
}
/** Only while it is open: one that is over gave its seats back. */
export const moveInvite = async (sql: Sql, uid: number, id: string, minutes: number) =>
  (await sql`update invites set ends_at = now() + make_interval(mins => ${minutes}) where id = ${id} and by_id = ${uid} and ended_at is null and ends_at > now() and taken < most returning 1`).length > 0;
export const endInvite = async (sql: Sql, uid: number, id: string) =>
  (await sql`update invites set ended_at = now() where id = ${id} and by_id = ${uid} and ended_at is null returning 1`).length > 0;

export type Stand = 'ok' | 'taken' | 'have' | 'other' | 'self' | 'full' | 'over';
/** What this invitation is for this person, now. */
async function stand(t: Sql, x: any, uid: number, isAdmin: (uid: number) => boolean): Promise<Stand> {
  const [k] = await t`select 1 from invite_takes where invite_id = ${x.id} and user_id = ${uid}`;
  if (k) return 'taken';
  if (Number(x.by_id) === uid) return 'self';
  const [me] = await t`select u.username, c.given from users u left join cards c on c.user_id = u.id where u.id = ${uid}`;
  if (x.who !== null && (x.who_id !== null ? Number(x.who_id) !== uid : me.username.toLowerCase() !== x.who.toLowerCase())) return 'other';
  if (x.taken >= x.most) return 'full';
  // Who sent it must still be allowed to.
  const [by] = await t`select c.tier, u.banned_at is not null as banned from users u left join cards c on c.user_id = u.id where u.id = ${x.by_id}`;
  const may = !by.banned && (isAdmin(Number(x.by_id)) || (x.look !== 'staff' && QUOTA[(by.tier ?? 'drip') as Tier][x.look as Look] !== undefined));
  if (x.ended_at || +new Date(x.ends_at) <= Date.now() || !may) return 'over';
  if (x.look === 'staff' ? isAdmin(uid) : RANK[(me.given ?? 'drip') as Tier] >= RANK[x.look as Tier]) return 'have';
  return 'ok';
}
export async function readInvite(sql: Sql, code: string, uid: number | null, isAdmin: (uid: number) => boolean) {
  const [x] = await sql`select i.*, u.username as by from invites i join users u on u.id = i.by_id where i.code = ${code}`;
  if (!x) return null;
  return { look: x.look as Look, by: x.by as string, stand: uid ? await stand(sql, x, uid, isAdmin) : null };
}
export async function acceptInvite(sql: Sql, code: string, uid: number, isAdmin: (uid: number) => boolean): Promise<Stand | 'missing'> {
  await cardOf(sql, uid);
  return (await sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [x] = await t`select * from invites where code = ${code} for update`;
    if (!x) return 'missing';
    const s = await stand(t, x, uid, isAdmin);
    if (s !== 'ok') return s;
    await t`insert into invite_takes (invite_id, user_id) values (${x.id}, ${uid})`;
    await t`update invites set taken = taken + 1 where id = ${x.id}`;
    if (x.look === 'staff') await t`insert into admins (user_id, by_id) values (${uid}, ${x.by_id}) on conflict (user_id) do update set by_id = excluded.by_id, since = now(), ended_at = null`;
    else await t`update cards set tier = ${x.look}, given = ${x.look}, inviter_id = ${x.by_id}, greeted_at = coalesce(greeted_at, now()) where user_id = ${uid}`;
    return 'ok';
  })) as Stand | 'missing';
}
