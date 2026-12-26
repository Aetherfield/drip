// Which version of the program the judge machines run. The 站长 presses 更新 and the machine fetches it by itself
// (web/public/judge/update.py); nothing changes there unasked.
import type { Sql } from 'postgres';

/** dist/judge/version.json */
export type Newest = { v: string; counts: string; setup: number; news: string };
export type Judge = { version: string | null; counts: string | null; setup: number | null; want: string | null };

/** A contest for the fewest instructions is on: what decides their number must not change under it. */
export const countingNow = async (sql: Sql) => (await sql`select 1 from contests c join packets p on p.id = c.packet_id where c.score = 'fuel' and p.refunded_at is null limit 1`).length > 0;

/** now: nothing to do. new: may be updated. going: on its way. later: pressed, and waits for the contest. run: judge.sh has to be run there again. */
export type Standing = 'now' | 'new' | 'going' | 'later' | 'run';
export function standing(j: Judge, now: Newest, counting: boolean): Standing {
  if (j.setup !== now.setup || !j.version) return 'run';
  if (j.version === now.v) return 'now';
  if (j.want !== now.v) return 'new';
  return counting && j.counts !== now.counts ? 'later' : 'going';
}

/** A machine says what it runs and what became of its last change. The answer is the version it should fetch, or null. */
export async function heardVersion(sql: Sql, id: string, about: unknown, now: Newest): Promise<string | null> {
  const a = (about ?? {}) as { v?: unknown; counts?: unknown; setup?: unknown; last?: { v?: unknown; at?: unknown; note?: unknown } | null };
  const hex = (x: unknown) => (typeof x === 'string' && /^[0-9a-f]{16}$/.test(x) ? x : null);
  const v = hex(a.v), tried = hex(a.last?.v), note = tried && typeof a.last?.note === 'string' ? a.last.note.replaceAll('\0', '').slice(0, 400) : '';
  if (!v) return null;
  // It tells of its last try every time. Only one we have not heard of ends the wish: after a failure he may press again.
  const at = Number.isInteger(a.last?.at) ? (a.last!.at as number) : 0;
  const [j] = await sql`
    with o as (select id, want = ${tried}::text and ${note !== ''} and tried_at is distinct from ${at}::bigint as failed from judges where id = ${id} for update)
    update judges j set version = ${v}, counts = ${hex(a.counts)}, setup = ${Number.isInteger(a.setup) ? (a.setup as number) : null}::int, tried_at = ${at}::bigint,
      note = case when j.want = ${v} then null when o.failed then ${note} else j.note end, want = case when j.want = ${v} or o.failed then null else j.want end
    from o where j.id = o.id returning j.version, j.counts, j.setup, j.want`;
  return j && standing(j as unknown as Judge, now, await countingNow(sql)) === 'going' ? now.v : null;
}
