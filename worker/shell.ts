// Commands for a judge machine whose owner ran judge.sh with --allow-root-rce. They are only carried here: what makes the
// machine run one is the signature (web/public/judge/root.py), and its key is on the machine and in the 站长's browser.
import type { Sql } from 'postgres';

export const MAX_CMD = 20_000, MAX_OUT = 64_000;
/** After this the machine would not take it any more. */
const GOOD = '10 minutes';
export type Order = { id: string; cmd: string; at: number; mac: string };
export function readOrder(b: { id?: unknown; cmd?: unknown; at?: unknown; mac?: unknown }): Order | null {
  return typeof b.id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(b.id) && typeof b.cmd === 'string' && b.cmd.trim() && Buffer.byteLength(b.cmd) <= MAX_CMD
    && Number.isSafeInteger(b.at) && typeof b.mac === 'string' && /^[0-9a-f]{64}$/.test(b.mac) ? (b as Order) : null;
}
/** false: there is no such machine, or it does not allow it. */
export async function order(sql: Sql, judge: string, uid: number, o: Order): Promise<boolean> {
  await sql`delete from shells where created_at < now() - interval '30 days'`;
  return (await sql`insert into shells (id, judge_id, user_id, cmd, at, mac) select ${o.id}, id, ${uid}, ${o.cmd}, ${o.at}, ${o.mac} from judges where id = ${judge} and ok_at is not null and gone_at is null and root_at is not null
    on conflict (id) do nothing returning id`).length > 0;
}
export const stopOrder = (sql: Sql, judge: string, id: string) => sql`update shells set stop = true, state = case when state = 'queued' then 'done' else state end where id = ${id} and judge_id = ${judge} and state <> 'done'`;
/** The next one, given out once: if the machine dies over it, it is not run again. */
export async function takeOrder(sql: Sql, judge: string): Promise<Order | null> {
  await sql`update judges set root_at = now() where id = ${judge}`;
  const [r] = await sql`update shells set state = 'running', heard_at = now() where id = (select id from shells where judge_id = ${judge} and state = 'queued' and created_at > now() - ${GOOD}::interval order by at limit 1 for update skip locked) and state = 'queued' returning id, cmd, at, mac`;
  return r ? { id: r.id, cmd: r.cmd, at: Number(r.at), mac: r.mac } : null;
}
/** What it printed so far, and the exit code at the end. The answer: whether to stop it. */
export async function toldOrder(sql: Sql, judge: string, id: string, out: string, code: number | null): Promise<boolean> {
  const [r] = await sql`update shells set out = ${out.replaceAll('\0', '').slice(-MAX_OUT)}, code = ${code}::int, heard_at = now(), state = ${code === null ? 'running' : 'done'} where id = ${id} and judge_id = ${judge} and state = 'running' returning stop`;
  return !r || r.stop;
}
/** `lost`: it was running and has not been heard of. `late`: nobody fetched it in time. */
export const ordersOf = async (sql: Sql, judge: string) => (await sql`
  select id, cmd, out, code, created_at, case when state = 'running' and heard_at < now() - interval '1 minute' then 'lost' when state = 'queued' and created_at < now() - ${GOOD}::interval then 'late' when state = 'done' and code is null then 'stopped' else state end as state
  from shells where judge_id = ${judge} order by created_at desc limit 10`).map((r) => ({ id: r.id as string, cmd: r.cmd as string, out: r.out as string, code: r.code as number | null, state: r.state as string, at: r.created_at }));
