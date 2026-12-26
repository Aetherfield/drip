// 比代码. People hand in programs until the 红包 ends; a machine of the 站长's runs them (judge/), and then the prizes go
// by rank. The machine only says how a program did. Who gets what is worked out here.
import { createHash } from 'node:crypto';
import type { Sql } from 'postgres';
import { isBanned } from './blocks.ts';
import { closeLocked, createPacket, type NewPacket } from './core.ts';

export const LANGS = ['c', 'cpp', 'rust', 'js', 'py'] as const;
export type Lang = (typeof LANGS)[number];
export type Test = { in: string; out: string; show: boolean };
/** first: whoever has it right first, and every wrong one before costs 20 minutes. fuel: only in contests from before. */
export type Score = 'short' | 'fuel' | 'first';
export const FINE = 1200;
export type Contest = { statement: string; tests: string; score: Score; ms: number };
export const MAX_SOURCE = 65536, MAX_TESTS = 100, MAX_ENTRIES = 50;
/** Bytes of one test's input or output, and of all of them. */
const MAX_TEST = 4_000_000, MAX_ALL = 8_000_000;
const size = (s: string) => new TextEncoder().encode(s).length;

/** `tests`: their JSON as it was sent. It can be megabytes, so it goes to Postgres unread, which checks it (createContest). */
export function readContest(v: any, tests: string): Contest | null {
  const statement = typeof v?.statement === 'string' ? v.statement.trim() : '';
  if (!statement || [...statement].length > 8000 || /\0/.test(statement) || (v.score !== 'short' && v.score !== 'first') || !Number.isInteger(v.ms) || v.ms < 200 || v.ms > 5000 || !tests || tests.length > MAX_ALL * 2 + 10_000) return null;
  return { statement, tests, score: v.score, ms: v.ms };
}
export class BadTests extends Error {}

/** `even`: the same for each place. Otherwise the first of n gets n parts, the last one. */
export function prizes(total: number, places: number, even: boolean): number[] {
  const part = (i: number) => (even ? 1 : places - i), all = Array.from({ length: places }, (_, i) => part(i)).reduce((a, b) => a + b, 0);
  // Everybody has 1 分 for sure; the rest goes by parts, and what rounding leaves goes to the front.
  const rest = total - places, out = Array.from({ length: places }, (_, i) => 1 + Math.floor((rest * part(i)) / all));
  for (let left = total - out.reduce((a, b) => a + b, 0), i = 0; left > 0; left--, i = (i + 1) % places) out[i]++;
  return out;
}

/** Inside sendPacket's transaction: the 红包 with its prizes, and the contest. */
export async function createContest(t: Sql, p: NewPacket, c: Contest, even: boolean, held: number) {
  const made = await createPacket(t, p, held, prizes(p.total, p.count, even));
  if (!made) return made;
  const kept = await t`
    insert into contests (packet_id, statement, tests, score, native, limit_ms) select ${made.id}, ${c.statement}, v.tests, ${c.score}, true, ${c.ms}::int from (
      select jsonb_agg(jsonb_build_object('in', x -> 'in', 'out', x -> 'out', 'show', coalesce(x -> 'show' = 'true', false)) order by n) as tests, count(*) as n,
        sum(octet_length(x ->> 'in') + octet_length(x ->> 'out')) as size,
        bool_and(coalesce(jsonb_typeof(x -> 'in') = 'string' and jsonb_typeof(x -> 'out') = 'string' and x ->> 'out' ~ '\\S' and octet_length(x ->> 'in') <= ${MAX_TEST} and octet_length(x ->> 'out') <= ${MAX_TEST}, false)) as ok
      from jsonb_array_elements(${c.tests}::text::jsonb) with ordinality e(x, n)) v
    where v.ok and v.n between 1 and ${MAX_TESTS} and v.size <= ${MAX_ALL} returning 1`.catch((e) => {
    // No JSON, no array, or a NUL in it.
    if (['22P02', '22P05', '22023'].includes(e?.code)) throw new BadTests();
    throw e;
  });
  if (!kept.length) throw new BadTests();
  return made;
}

export type Entered = { ok: true; id: string } | { ok: false; reason: 'missing' | 'expired' | 'not_open' | 'banned' | 'blocked' | 'level' | 'waiting' | 'too_many' | 'bad_input' };
export async function enter(sql: Sql, code: string, uid: number, lang: Lang, source: string): Promise<Entered> {
  const [p] = await sql`
    select p.id, p.open_at > now() as early, p.expires_at <= now() or p.refunded_at is not null as over, c.total, c.native,
      ${isBanned(sql, uid)} as banned, exists (select 1 from blocks b where b.owner_id = p.sender_id and b.user_id = ${uid}) as blocked,
      p.min_level > (select trust_level from users where id = ${uid}) as low,
      (select count(*)::int from entries where packet_id = p.id and user_id = ${uid}) as n
    from packets p join contests c on c.packet_id = p.id where p.code = ${code}`;
  const no = (reason: Exclude<Entered, { ok: true }>['reason']) => ({ ok: false, reason }) as const;
  if (!p) return no('missing');
  if (lang === 'py' && !p.native) return no('bad_input');
  if (p.over) return no('expired');
  if (p.early) return no('not_open');
  if (p.banned) return no('banned');
  if (p.blocked) return no('blocked');
  if (p.low) return no('level');
  if (p.n >= MAX_ENTRIES) return no('too_many');
  // Looked at again with the 红包 held, so nothing slips in behind the settling.
  const [e] = await sql`
    with p as (select id from packets where id = ${p.id} and refunded_at is null and expires_at > now() for key share)
    insert into entries (packet_id, user_id, lang, source, bytes, total) select id, ${uid}, ${lang}, ${source}, ${size(source)}, ${p.total}::int from p
    on conflict (packet_id, user_id) where state <> 'done' do nothing returning id`;
  return e ? { ok: true, id: e.id } : no('waiting');
}

/** Each person's best, best first. The sender knows the hidden tests, so theirs is never among them. */
const ranked = (sql: Sql, packetId: string) => sql`
  select x.*, row_number() over (order by x.points, x.created_at, x.id) as place from (
    select distinct on (e.user_id) e.id, e.user_id, e.lang, e.bytes, e.fuel, e.created_at, w.n as wrong,
      case c.score when 'short' then e.bytes when 'fuel' then e.fuel else floor(extract(epoch from e.created_at - p.open_at))::bigint + ${FINE}::int * w.n end as points
    from entries e join contests c on c.packet_id = e.packet_id join packets p on p.id = e.packet_id
      cross join lateral (select count(*)::int as n from entries b where b.packet_id = e.packet_id and b.user_id = e.user_id and b.state = 'done' and b.created_at < e.created_at and b.why not in ('compile', 'broke')) w
    where e.packet_id = ${packetId} and e.state = 'done' and e.why is null and e.user_id <> p.sender_id and not ${sql`exists (select 1 from users b where b.id = e.user_id and b.banned_at is not null)`}
    order by e.user_id, points, e.created_at, e.id) x`;

export async function boardOf(sql: Sql, packetId: string, limit = 100) {
  return sql`
    select r.*, u.username, u.avatar, s.amount from (${ranked(sql, packetId)}) r join users u on u.id = r.user_id
    join packets p on p.id = ${packetId}
    left join shares s on s.packet_id = p.id and case when p.refunded_at is null then s.idx = r.place - 1 else s.taker_id = r.user_id end order by r.place limit ${limit}`;
}

/** Entries handed in before the end are still judged after it. If the machine stays away for a day, what is judged by then counts. */
const DUE = (sql: Sql) => sql`p.kind = 'code' and p.refunded_at is null and p.expires_at <= now()
  and (p.expires_at < now() - interval '24 hours' or not exists (select 1 from entries e where e.packet_id = p.id and e.state <> 'done'))`;

/** Pay the prizes and give the sender what no place took. Any number may run at once. */
export async function settleContests(sql: Sql, code: string | null = null): Promise<string[]> {
  const due = await sql`select p.id, p.code from packets p where ${DUE(sql)} and (${code}::text is null or p.code = ${code}) order by p.expires_at limit 20`;
  const out: string[] = [];
  for (const d of due) {
    const done = await sql.begin(async (tx) => {
      const t = tx as unknown as Sql;
      // Waits for an entry just being handed in; one that is here afterwards puts it off.
      const [p] = await t`select id from packets where id = ${d.id} and refunded_at is null for update`;
      if (!p || !(await t`select 1 from packets p where p.id = ${d.id} and ${DUE(t)}`).length) return false;
      await t`
        with won as (
          update shares s set taker_id = r.user_id, taken_at = now() from (${ranked(t, d.id)}) r
          where s.packet_id = ${d.id} and s.idx = r.place - 1 and s.taker_id is null returning s.taker_id, s.amount
        ), w as (
          update wallets set balance = balance + won.amount from won where wallets.user_id = won.taker_id returning wallets.user_id, wallets.balance, won.amount
        )
        insert into ledger (user_id, delta, balance_after, kind, ref) select user_id, amount, balance, 'grab', ${d.id} from w`;
      await t`update contests set settled_at = now() where packet_id = ${d.id}`;
      // Only the code on the board is kept: it is what others may read now.
      await t`update entries set state = 'done', why = 'broke', judged_at = now() where packet_id = ${d.id} and state <> 'done'`;
      await t`update entries set source = '', detail = null where packet_id = ${d.id} and id not in (select id from (${ranked(t, d.id)}) r)`;
      await closeLocked(t, [d.id]);
      return true;
    });
    if (done) out.push(d.code);
  }
  return out;
}

// ---------- the machines ----------
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
/** Longer than any entry may take. After that it is somebody else's turn. */
const LEASE = '5 minutes';
const ONLINE = '150 seconds';

/** A new machine introduces itself with a key it made up. Until it is let in it can do nothing. */
export async function hello(sql: Sql, key: string, name: string): Promise<{ state: 'ok' | 'waiting' | 'gone' | 'full'; pair?: string }> {
  const hash = sha256(key);
  const find = async () => (await sql`select pair, ok_at, gone_at from judges where hash = ${hash}`)[0];
  let j = await find();
  if (!j) {
    await sql`delete from judges where ok_at is null and created_at < now() - interval '1 hour'`;
    const pair = String(1000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 9000));
    await sql`insert into judges (hash, name, pair) select ${hash}, ${name}, ${pair} where (select count(*) from judges where ok_at is null) < 5 on conflict (hash) do nothing`;
    j = await find();
  }
  return !j ? { state: 'full' } : j.gone_at ? { state: 'gone' } : j.ok_at ? { state: 'ok' } : { state: 'waiting', pair: j.pair };
}
export async function judgeOf(sql: Sql, key: string): Promise<string | null> {
  if (!/^[0-9a-f]{64}$/.test(key)) return null;
  const [j] = await sql`update judges set seen_at = now() where hash = ${sha256(key)} and ok_at is not null and gone_at is null returning id`;
  return j?.id ?? null;
}
/** Inside another query: whether one is. */
/** `speaks` 3: one that can run programs as they are. */
export const judgesUp = (sql: Sql, speaks = 2) => sql`exists (select 1 from judges where speaks >= ${speaks} and ok_at is not null and gone_at is null and seen_at > now() - ${ONLINE}::interval)`;
export const judgesOnline = async (sql: Sql, speaks = 2) => (await sql`select count(*)::int as n from judges where speaks >= ${speaks} and ok_at is not null and gone_at is null and seen_at > now() - ${ONLINE}::interval`)[0].n as number;

/** The oldest one waiting, or one whose machine went silent. Three of those, and it is the entry's own fault. */
export async function nextEntry(sql: Sql, judge: string, withTests = true, native = false) {
  const [e] = await sql`
    with b as (update entries set state = 'done', why = 'broke', judged_at = now() where state = 'running' and tries >= 3 and leased_at < now() - ${LEASE}::interval),
      n as (select id from entries where (state = 'queued' or (state = 'running' and tries < 3 and leased_at < now() - ${LEASE}::interval)) and (${native}::boolean or packet_id not in (select packet_id from contests where native)) order by created_at limit 1 for update skip locked)
    update entries e set state = 'running', judge_id = ${judge}, leased_at = now(), tries = tries + 1 from n, contests c
    where e.id = n.id and c.packet_id = e.packet_id returning e.id, e.packet_id, e.lang, e.source, case when c.native then c.limit_ms end as ms, ${withTests ? sql`c.tests::text` : sql`null`} as tests`;
  return e ? { id: e.id as string, contest: e.packet_id as string, lang: e.lang as Lang, source: e.source as string, ...(e.ms === null ? {} : { ms: e.ms as number }), tests: e.tests as string | null } : null;
}

/** Their JSON. A machine asks once for a contest and keeps them. */
export const testsOf = async (sql: Sql, packetId: string) => ((await sql`select tests::text from contests where packet_id = ${packetId}`)[0]?.tests ?? null) as string | null;

const WHYS = ['compile', 'wrong', 'fuel', 'time', 'memory', 'output', 'crash'];
export async function entryDone(sql: Sql, judge: string, b: any): Promise<{ code: string; over: boolean } | null> {
  if (typeof b?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(b.id)) return null;
  const n = (v: unknown) => (Number.isSafeInteger(v) && (v as number) >= 0 ? (v as number) : null);
  const passed = n(b.passed) ?? 0, fuel = n(b.fuel), ms = n(b.ms), why = b.why == null ? null : WHYS.includes(b.why) ? b.why : 'crash';
  const detail = typeof b.detail === 'string' && b.detail ? [...b.detail.replaceAll('\0', '')].slice(0, 4000).join('') : null;
  // Its word that all passed counts only with all of them, and a count of instructions.
  const [e] = await sql`
    update entries e set state = 'done', judged_at = now(), passed = least(${passed}::int, e.total), fuel = ${why === null ? fuel : null}::bigint, ms = ${ms}::int,
      why = case when ${why}::text is null and (${passed}::int < e.total or (${fuel}::bigint is null and not c.native)) then 'crash' else ${why}::text end, detail = ${detail}
    from packets p, contests c where c.packet_id = p.id and e.id = ${b.id} and e.judge_id = ${judge} and e.state = 'running' and p.id = e.packet_id and p.refunded_at is null returning p.code, p.expires_at <= now() as over`;
  return e ? { code: e.code, over: e.over } : null;
}
