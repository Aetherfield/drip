// 人机验证. Cap (proof of work, answered here), Turnstile or hCaptcha. Whichever it is, solving it gives a 通行证:
// signed, for this person and this 红包 only. The page gets it before the tap, so opening waits for nobody else's server.
import { generateChallenge, validateChallenge } from 'capjs-core';
import type { Sql } from 'postgres';
import { sign, verify } from './session.ts';

export const KINDS = ['cap', 'turnstile', 'hcaptcha'] as const;
export type Kind = (typeof KINDS)[number];
type Config = { kind: Kind | null; key: string | null };
const PASS_SECONDS = 600;
/** Never the key that signs sessions: a pass must not be worth anything as a cookie. */
const own = (secret: string) => `human:${secret}`;

export async function humanOf(sql: Sql): Promise<Config> {
  const [h] = await sql`select kind, case kind when 'turnstile' then turnstile_key when 'hcaptcha' then hcaptcha_key end as key from human`;
  return { kind: h?.kind ?? null, key: h?.key ?? null };
}

type Pass = { uid: number; code: string; kind: Kind; exp: number };
export const makePass = async (secret: string, p: Omit<Pass, 'exp'>) => {
  const exp = Math.floor(Date.now() / 1000) + PASS_SECONDS;
  return { pass: await sign(own(secret), { ...p, exp }), expires: exp * 1000 };
};
/** `kind`: what is asked for now. A pass from before the switch no longer counts. */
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
