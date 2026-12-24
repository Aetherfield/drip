// 人机验证. The sender of a 红包 picks which ones to ask for, from those the 站长 has turned on; all picked must be passed.
// Cap (proof of work, answered here), Turnstile or hCaptcha. Whichever it is, solving it gives a 通行证:
// signed, for this person and this 红包 only. The page gets it before the tap, so opening waits for nobody else's server.
import { generateChallenge, validateChallenge } from 'capjs-core';
import type { Sql } from 'postgres';
import { sign, verify } from './session.ts';

export const KINDS = ['cap', 'turnstile', 'hcaptcha'] as const;
export type Kind = (typeof KINDS)[number];
export type Check = { kind: Kind; key: string | null };
const PASS_SECONDS = 600;
/** Never the key that signs sessions: a pass must not be worth anything as a cookie. */
const own = (secret: string) => `human:${secret}`;

/** Those turned on, with the key each page needs. */
export async function checksOn(sql: Sql): Promise<Check[]> {
  const [h] = await sql`select to_json(kinds) as kinds, turnstile_key, hcaptcha_key from human`;
  return KINDS.filter((k) => h?.kinds.includes(k)).map((kind) => ({ kind, key: kind === 'cap' ? null : h[`${kind}_key`] }));
}
/** The sender's pick from a request: null = something in it is no such thing. */
export function readChecks(v: unknown): Kind[] | null {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > KINDS.length || v.some((k) => !KINDS.includes(k))) return null;
  return KINDS.filter((k) => v.includes(k));
}

type Pass = { uid: number; code: string; kind: Kind; exp: number };
export const makePass = async (secret: string, p: Omit<Pass, 'exp'>) => {
  const exp = Math.floor(Date.now() / 1000) + PASS_SECONDS;
  return { pass: await sign(own(secret), { ...p, exp }), expires: exp * 1000 };
};
export async function goodPass(secret: string, pass: unknown, uid: number, code: string, kind: Kind): Promise<boolean> {
  if (typeof pass !== 'string' || pass.length > 1000) return false;
  const p = await verify<Pass>(own(secret), pass);
  return !!p && p.uid === uid && p.code === code && p.kind === kind;
}

// The scope ties the work to the person and the 红包, so sending it in twice wins nothing and nothing has to be remembered.
const scope = (uid: number, code: string) => `${uid}:${code}`;
export const capChallenge = (secret: string, uid: number, code: string) => generateChallenge(own(secret), { scope: scope(uid, code) });
export async function capSolved(secret: string, uid: number, code: string, body: object): Promise<boolean> {
  return (await validateChallenge(own(secret), body as Parameters<typeof validateChallenge>[1], { scope: scope(uid, code) })).success;
}

/** The keys both services publish for trying things out: they answer for any site. */
const TEST_KEY = /^([123]x0{10}|10000000-ffff)/;
const VERIFY = { turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify', hcaptcha: 'https://api.hcaptcha.com/siteverify' };
/** One good pass for every kind asked for. */
export async function allPassed(secret: string, passes: unknown, uid: number, code: string, kinds: Kind[]): Promise<boolean> {
  if (!kinds.length) return true;
  if (!Array.isArray(passes) || passes.length > KINDS.length) return false;
  const good = await Promise.all(kinds.map(async (k) => (await Promise.all(passes.map((p) => goodPass(secret, p, uid, code, k)))).includes(true)));
  return good.every(Boolean);
}

/** Ask the service about an answer. 'down': it could not be asked. `why`: its own words, for the 站长. */
export async function askService(kind: 'turnstile' | 'hcaptcha', secret: string, key: string, token: string, host: string, get: typeof fetch = fetch): Promise<{ ok: true } | { ok: false; down: boolean; why: string }> {
  let r: { success?: boolean; hostname?: string; 'error-codes'?: string[] };
  try {
    const res = await get(VERIFY[kind], { method: 'POST', body: new URLSearchParams({ secret, response: token, sitekey: key }), signal: AbortSignal.timeout(6000) });
    r = await res.json();
  } catch (e) { return { ok: false, down: true, why: e instanceof Error ? e.message : 'fetch' }; }
  if (r?.success !== true) return { ok: false, down: false, why: (r?.['error-codes'] ?? []).join(', ') || 'failed' };
  // An answer given on another site with the same key.
  if (r.hostname && r.hostname !== host && !TEST_KEY.test(key)) return { ok: false, down: false, why: `hostname ${r.hostname}` };
  return { ok: true };
}
