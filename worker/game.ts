// 游戏. The sender's program runs on a machine of the 站长's (web/public/judge/games.py) and says who gets what. What it may
// give away, to whom, and that it happens once, is decided here.
import { createHash } from 'node:crypto';
import type { Sql } from 'postgres';
import { isBanned } from './blocks.ts';
import { closeLocked, createPacket, type NewPacket } from './core.ts';

export type Game = { about: string; source: string; page: string; open: boolean };
export const MAX_PLAYERS = 200, GAME_HOURS = [1, 6, 24];
/** At once, on all machines, and of one sender. */
const MOST = 6, OWN = 2;
const size = (s: string) => new TextEncoder().encode(s).length;

export function readGame(v: any): Game | null {
  const s = (k: string) => (typeof v?.[k] === 'string' && !v[k].includes('\0') ? (v[k] as string) : null);
  const about = s('about')?.trim() ?? null, source = s('source'), page = s('page');
  if (about === null || [...about].length > 4000 || !source?.trim() || size(source) > 131072 || page === null || size(page) > 524288) return null;
  return { about, source, page, open: v.open === true };
}

export class Full extends Error {}
/** Inside sendPacket's transaction. `count` is how many may play. */
export async function createGame(t: Sql, p: NewPacket, g: Game, held: number) {
  // One at a time, or two would both see the last free place.
  await t`select pg_advisory_xact_lock(4711)`;
  const [n] = await t`select count(*)::int as all, count(*) filter (where p.sender_id = ${p.senderId})::int as own from games g join packets p on p.id = g.packet_id where g.state <> 'over'`;
  if (n.all >= MOST) throw new Full('full');
  if (n.own >= OWN) throw new Full('own_full');
  const made = await createPacket(t, p, held, [p.total]);
  if (!made) return made;
  const seed = JSON.stringify([...crypto.getRandomValues(new Uint32Array(4))]);
  await t`insert into games (packet_id, about, source, page, open, hash, seed) values (${made.id}, ${g.about}, ${g.source}, ${g.page}, ${g.open}, ${createHash('sha256').update(g.source).digest('hex')}, ${seed})`;
  return made;
}
export const gamesUp = (sql: Sql) => sql`exists (select 1 from judges where ok_at is not null and gone_at is null and games_at > now() - interval '150 seconds')`;

export type Joined = { ok: true; seat: number; name: string } | { ok: false; reason: 'missing' | 'expired' | 'not_open' | 'banned' | 'blocked' | 'level' | 'own' | 'full' };
/** A seat for good: coming back gives the same one. The sender may sit down too, to look; they are never paid. */
export async function join(sql: Sql, code: string, uid: number): Promise<Joined> {
  return sql.begin(async (tx) => {
    const t = tx as unknown as Sql, no = (reason: Exclude<Joined, { ok: true }>['reason']) => ({ ok: false, reason }) as const;
    const [p] = await t`
      select p.id, p.count, p.open_at > now() as early, p.expires_at <= now() or p.refunded_at is not null as over, (select username from users where id = ${uid}) as name,
        ${isBanned(t, uid)} as banned, exists (select 1 from blocks b where b.owner_id = p.sender_id and b.user_id = ${uid}) as blocked, p.min_level > (select trust_level from users where id = ${uid}) as low
      from packets p join games g on g.packet_id = p.id where p.code = ${code} for update of g`;
    if (!p) return no('missing');
    if (p.over) return no('expired');
    if (p.early) return no('not_open');
    if (p.banned) return no('banned');
    if (p.blocked) return no('blocked');
    if (p.low) return no('level');
    const [had] = await t`select seat from game_players where packet_id = ${p.id} and user_id = ${uid}`;
    if (had) return { ok: true, seat: had.seat, name: p.name } as const;
    const [s] = await t`insert into game_players (packet_id, seat, user_id) select ${p.id}, count(*) + 1, ${uid} from game_players where packet_id = ${p.id} having count(*) < ${p.count} returning seat`;
    return s ? ({ ok: true, seat: s.seat, name: p.name } as const) : no('full');
  }) as Promise<Joined>;
}

export type Given = { id: string; code: string; source: string; seed: number[]; pot: number; until: number };
/** A machine says which games it runs and how many more it has room for. It gets those, and hears which are over. */
export async function claimGames(sql: Sql, judge: string, running: string[], room: number): Promise<{ games: Given[]; stop: string[] }> {
  const ids = `{${running.join(',')}}`;
  const rows = await sql`
    with me as (update judges set games_at = now() where id = ${judge}),
      seen as (update games set seen_at = now() where judge_id = ${judge} and state = 'running' and packet_id = any(${ids}::uuid[])),
      n as (select g.packet_id from games g join packets p on p.id = g.packet_id where g.state = 'waiting' and p.refunded_at is null and p.expires_at > now() order by p.created_at limit ${room} for update of g skip locked),
      -- Its own from before too: after a restart it asks for them again.
      mine as (select packet_id from games where judge_id = ${judge} and state = 'running' and not packet_id = any(${ids}::uuid[])),
      got as (update games g set state = 'running', judge_id = ${judge}, seen_at = now() where packet_id in (select packet_id from n union select packet_id from mine) returning g.*)
    select got.packet_id, got.source, got.seed, p.code, p.total, p.expires_at from got join packets p on p.id = got.packet_id`;
  const stop = running.length ? await sql`select x.id from unnest(${ids}::uuid[]) as x(id) left join games g on g.packet_id = x.id and g.judge_id = ${judge} and g.state = 'running' where g.packet_id is null` : [];
  return { games: rows.map((r) => ({ id: r.packet_id, code: r.code, source: r.source, seed: JSON.parse(r.seed), pot: Number(r.total), until: +new Date(r.expires_at) })), stop: stop.map((r) => r.id) };
}

export type Paid = { code: string; paid: { n: number; seat: number; amount: number }[]; over: boolean; left: number };
/** What the program gave away. Whatever is not in the pot, or goes to nobody who may have it, is not paid: `paid` says what was. */
export async function payGame(sql: Sql, judge: string, id: string, pays: { n: number; seat: number; amount: number }[]): Promise<Paid | null> {
  return sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [p] = await t`select p.id, p.code, p.sender_id, p.refunded_at is not null as over from packets p join games g on g.packet_id = p.id where p.id = ${id} and g.judge_id = ${judge} for update of p`;
    if (!p) return null;
    const paid: Paid['paid'] = [];
    for (const x of [...pays].sort((a, b) => a.n - b.n)) {
      const [old] = await t`select seat, amount from game_pays where packet_id = ${id} and n = ${x.n}`;
      if (old) { paid.push({ n: x.n, seat: old.seat, amount: Number(old.amount) }); continue; }
      if (p.over) continue;
      const [u] = await t`select g.user_id from game_players g where g.packet_id = ${id} and g.seat = ${x.seat} and g.user_id <> ${p.sender_id} and not ${isBanned(t, t`g.user_id` as any)}`;
      const [pot] = await t`select amount from shares where packet_id = ${id} and idx = 0 and taker_id is null`;
      if (!u || !pot || Number(pot.amount) < x.amount) continue;
      if (Number(pot.amount) === x.amount) await t`delete from shares where packet_id = ${id} and idx = 0 and taker_id is null`;
      else await t`update shares set amount = amount - ${x.amount} where packet_id = ${id} and idx = 0 and taker_id is null`;
      await t`
        insert into shares (packet_id, idx, amount, taker_id, taken_at) values (${id}, ${x.seat}, ${x.amount}, ${u.user_id}, now())
        on conflict (packet_id, idx) do update set amount = shares.amount + excluded.amount`;
      await t`
        with w as (update wallets set balance = balance + ${x.amount} where user_id = ${u.user_id} returning balance)
        insert into ledger (user_id, delta, balance_after, kind, ref) select ${u.user_id}, ${x.amount}, balance, 'grab', ${id} from w`;
      await t`insert into game_pays (packet_id, n, seat, amount) values (${id}, ${x.n}, ${x.seat}, ${x.amount})`;
      paid.push({ n: x.n, seat: x.seat, amount: x.amount });
    }
    const [left] = await t`select coalesce(sum(amount), 0)::bigint as n from shares where packet_id = ${id} and taker_id is null`;
    return { code: p.code, paid, over: p.over, left: Number(left.n) };
  }) as Promise<Paid | null>;
}

const WHYS = ['code', 'broke', 'lost', 'closed'];
/** The program ended it, or could not go on. What is left goes back to the sender. */
export async function endGame(sql: Sql, id: string, judge: string | null, why: string | null, detail: string | null): Promise<string | null> {
  return sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [p] = await t`select p.id, p.code, p.refunded_at is not null as over from packets p join games g on g.packet_id = p.id where p.id = ${id} and (${judge}::uuid is null or g.judge_id = ${judge}::uuid) for update of p`;
    if (!p) return null;
    await t`update games set state = 'over', why = ${why && WHYS.includes(why) ? why : null}, detail = ${detail?.slice(0, 2000) ?? null}, ended_at = now() where packet_id = ${id} and state <> 'over'`;
    if (!p.over) { await t`update packets set expires_at = least(expires_at, now()) where id = ${id}`; await closeLocked(t, [id]); }
    return p.code as string;
  }) as Promise<string | null>;
}
/** The machine ends a game when its time is up. These it did not: it is gone, or never came. Nobody's 💧 waits for it longer. */
export async function endLost(sql: Sql): Promise<string[]> {
  const rows = await sql`
    select g.packet_id as id, p.expires_at <= now() and g.state = 'waiting' as unborn from games g join packets p on p.id = g.packet_id
    where g.state <> 'over' and (p.expires_at < now() - interval '15 minutes' or (g.state = 'waiting' and p.open_at < now() - interval '20 minutes') or (g.state = 'running' and g.seen_at < now() - interval '20 minutes')) limit 20`;
  const out: string[] = [];
  for (const r of rows) { const code = await endGame(sql, r.id, null, 'lost', null); if (code) out.push(code); }
  return out;
}
