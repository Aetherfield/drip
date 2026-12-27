// New functions come to Max first, then to Pro, then to everybody. The 站长 moves them on in the admin page; nothing is deployed for it.
import type { Sql } from 'postgres';
import type { Tier } from './cards.ts';

export type Level = 'off' | 'max' | 'pro' | 'all';
/** And who has them if nobody has said otherwise. */
export const FLAGS = { write: 'max', riddle: 'pro', contest: 'max', cover: 'all', link: 'pro', face: 'pro', page: 'all' } as const satisfies Record<string, Level>;
export type Flag = keyof typeof FLAGS;
const NEEDS: Record<Level, number> = { all: 0, pro: 1, max: 2, off: 9 }, HAS: Record<Tier, number> = { drip: 0, pro: 1, max: 2 };
export const isFlag = (x: unknown): x is Flag => typeof x === 'string' && Object.hasOwn(FLAGS, x);
export const isLevel = (x: unknown): x is Level => typeof x === 'string' && Object.hasOwn(NEEDS, x);

export async function flagsOf(sql: Sql): Promise<Record<Flag, Level>> {
  const set = Object.fromEntries((await sql`select name, level from flags`).map((r) => [r.name, r.level]));
  return Object.fromEntries(Object.entries(FLAGS).map(([k, v]) => [k, set[k] ?? v])) as Record<Flag, Level>;
}
export const has = (levels: Record<Flag, Level>, f: Flag, tier: Tier) => HAS[tier] >= NEEDS[levels[f]];
export const setFlag = (sql: Sql, name: Flag, level: Level) => sql`insert into flags (name, level) values (${name}, ${level}) on conflict (name) do update set level = excluded.level, updated_at = now()`;

/** 封面. Those of steel and rain go with the cards. */
export const COVERS = { red: 'drip', wine: 'drip', gold: 'drip', night: 'drip', steel: 'pro', rain: 'max' } as const satisfies Record<string, Tier>;
/** 卡面, besides the one that comes with the tier. */
export const FACES = { steel: 'pro', wine: 'pro', pine: 'pro', rain: 'max' } as const satisfies Record<string, Tier>;
export const mayWear = (of: Record<string, Tier>, x: string, tier: Tier) => Object.hasOwn(of, x) && HAS[tier] >= HAS[of[x]];
