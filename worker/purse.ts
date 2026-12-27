// The balance of the 站长's own Credit account, as the browser in his container last saw it (tools/credit-box).
import { createHash } from 'node:crypto';
import type { Sql } from 'postgres';
import { reserve } from './credit.ts';
import { formatAmount } from './money.ts';

export const KEY = /^Bearer (drip_purse_[0-9a-f]{64})$/;
const STATES = ['ok', 'login', 'shield', 'other', 'down'] as const;
export type State = (typeof STATES)[number];
/** It speaks every 5 minutes; after four times nothing, something is wrong. Credit itself being down gets longer. */
const SILENT = 20 * 60_000, DOWN = 2 * 3600_000;
/** One look can fall between a 转入 there and here: only when the next one says the same. */
const SURE = 4 * 60_000;
const MAX = 1e11;

const hashOf = (key: string) => createHash('sha256').update(key).digest('hex');
/** "12.34" or 12.34, as Credit writes it, in cents. */
export function centsOf(v: unknown): number | null {
  if ((typeof v !== 'string' && typeof v !== 'number') || !/^-?\d{1,9}(\.\d{1,8})?$/.test(String(v))) return null;
  const n = Math.round(Number(v) * 100);
  return Math.abs(n) <= MAX ? n : null;
}

export async function newPurseKey(sql: Sql, userId: number): Promise<string> {
  const key = `drip_purse_${[1, 2].map(() => crypto.randomUUID().replaceAll('-', '')).join('')}`;
  await sql`insert into purses (user_id, hash) values (${userId}, ${hashOf(key)}) on conflict (user_id) do update set hash = excluded.hash, created_at = now()`;
  return key;
}
export const dropPurse = (sql: Sql, userId: number) => sql`delete from purses where user_id = ${userId}`;

/** 'key': not a key of ours; 'input': not a report. */
export async function tell(sql: Sql, auth: string | undefined, body: any, may: (userId: number) => boolean): Promise<'ok' | 'key' | 'input'> {
  const key = KEY.exec(auth ?? '')?.[1];
  const [p] = key ? await sql`select user_id from purses where hash = ${hashOf(key)}` : [];
  if (!p || !may(Number(p.user_id))) return 'key';
  const state = STATES.find((s) => s === body?.state);
  if (!state) return 'input';
  if (state !== 'ok') { await sql`update purses set state = ${state}, heard_at = now() where user_id = ${p.user_id}`; return 'ok'; }
  const available = centsOf(body.available), soon = centsOf(body.soon);
  if (available === null || soon === null) return 'input';
  const r = await reserve(sql);
  // Both must hold: enough at hand for what may be withdrawn today, and enough altogether for everybody's 雨额.
  const free = Math.min(available - r.available, available + soon - r.total);
  await sql`
    update purses set state = 'ok', heard_at = now(), read_at = now(), available = ${available}, soon = ${soon}, keep = ${r.total}, free = ${free},
      short_since = case when ${free}::bigint < 0 then coalesce(short_since, now()) end
    where user_id = ${p.user_id}`;
  return 'ok';
}

type Trouble = Exclude<State, 'ok'> | 'silent' | null;
function troubleOf(p: any, now = Date.now()): Trouble {
  if (!p.heard_at) return null;
  // Just set up: the page may still be opening.
  if (!p.read_at && p.state === 'down' && now - +new Date(p.created_at) < 10 * 60_000) return null;
  if (now - +new Date(p.heard_at) > SILENT) return 'silent';
  return p.state === 'ok' ? null : p.state;
}
/** For the 后台. null: no container. */
export async function purseOf(sql: Sql, userId: number) {
  const [p] = await sql`select * from purses where user_id = ${userId}`;
  if (!p) return null;
  const n = (v: unknown) => (v === null ? null : formatAmount(v as bigint));
  return { trouble: troubleOf(p), heardAt: p.heard_at, readAt: p.read_at, available: n(p.available), soon: n(p.soon), free: n(p.free === null ? null : p.free < 0 ? -p.free : p.free), short: p.free !== null && Number(p.free) < 0 };
}

const WHY: Record<Exclude<Trouble, null>, string> = {
  login: 'Credit 的登录过期了。\n打开容器里的浏览器，重新登录一次。',
  shield: 'Credit 弹了人机验证。\n打开容器里的浏览器，自己过一下。',
  other: '容器里登录的不是你的号。\n换成你自己的号。',
  down: 'Credit 一直打不开，可能是它在维护。\n恢复后会自己接着读。',
  silent: '容器没有消息了，可能是关了、\n断网了，或者浏览器没在跑。',
};
/** One letter each time it runs short, and one each time the balance is lost sight of. */
export async function purseLetters(sql: Sql, origin: string, put: (userId: number, key: string, title: string, body: string) => PromiseLike<unknown>) {
  for (const p of await sql`select * from purses where read_at is not null`) {
    const id = Number(p.user_id), now = Date.now(), read = +new Date(p.read_at), trouble = troubleOf(p, now);
    if (p.short_since && read - +new Date(p.short_since) >= SURE) {
      await put(id, `purse-short:${+new Date(p.short_since)}`, `Drip：你的 Credit 还差 ${formatAmount(-p.free)} LDC`,
        `可用 ${formatAmount(p.available)}，未来 ${formatAmount(p.soon)}，\n大家的雨额合计要留 ${formatAmount(p.keep)}。\n\n补上之前先别花，\n不然有人转出会付不出来：\n${origin}/admin`);
    }
    if (trouble && now - read > (trouble === 'down' ? DOWN : SILENT)) {
      await put(id, `purse-lost:${read}`, 'Drip：读不到你的 Credit 余额了', `${WHY[trouble]}\n\n在那之前，余额不够我也不知道。\n${origin}/admin`);
    }
  }
}
