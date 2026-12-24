// 人机验证. The sender of a 红包 picks which ones to ask for, from those the 站长 has turned on; all picked must be passed.
// Cap (proof of work) is answered here, the others by whoever runs them. Whichever it is, solving it gives a 通行证:
// signed, for this person and this 红包 only. The page gets it before the tap, so opening waits for nobody else's server.
import { generateChallenge, validateChallenge } from 'capjs-core';
import type { Sql } from 'postgres';
import { sign, verify } from './session.ts';

export const KINDS = ['cap', 'turnstile', 'hcaptcha', 'recaptcha', 'geetest', 'prosopo'] as const;
export type Kind = (typeof KINDS)[number];
export type Check = { kind: Kind; key: string | null };
const PASS_SECONDS = 600;
/** Never the key that signs sessions: a pass must not be worth anything as a cookie. */
const own = (secret: string) => `human:${secret}`;

/** Those turned on, with the key each page needs. */
export async function checksOn(sql: Sql): Promise<Check[]> {
  const [h] = await sql`select to_json(kinds) as kinds, turnstile_key, hcaptcha_key, recaptcha_key, geetest_key, prosopo_key from human`;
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

/** One good pass for every kind asked for. */
export async function allPassed(secret: string, passes: unknown, uid: number, code: string, kinds: Kind[]): Promise<boolean> {
  if (!kinds.length) return true;
  if (!Array.isArray(passes) || passes.length > KINDS.length) return false;
  const good = await Promise.all(kinds.map(async (k) => (await Promise.all(passes.map((p) => goodPass(secret, p, uid, code, k)))).includes(true)));
  return good.every(Boolean);
}

/** The keys the services publish for trying things out: they answer for any site. */
const TEST_KEY = /^([123]x0{10}|10000000-ffff|6LeIxAcT|5EARALUe)/;
const VERIFY = {
  turnstile: 'https://challenges.cloudflare.com/turnstile/v0/siteverify', hcaptcha: 'https://api.hcaptcha.com/siteverify', recaptcha: 'https://www.google.com/recaptcha/api/siteverify',
  geetest: 'https://gcaptcha4.geetest.com/validate', prosopo: 'https://api.prosopo.io/siteverify',
};
export type Outside = keyof typeof VERIFY;
type Verdict = { ok: true } | { ok: false; down: boolean; why: string };
const no = (why: string, down = false): Verdict => ({ ok: false, down, why });

async function hmac(key: string, text: string): Promise<string> {
  const e = new TextEncoder(), k = await crypto.subtle.importKey('raw', e.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, e.encode(text)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Ask the service about an answer. 'down': it could not be asked. `why`: its own words, for the 站长. */
export async function askService(kind: Outside, secret: string, key: string, token: string, host: string, get: typeof fetch = fetch): Promise<Verdict> {
  let url = VERIFY[kind], send: URLSearchParams | string = new URLSearchParams({ secret, response: token, sitekey: key });
  if (kind === 'recaptcha') send = new URLSearchParams({ secret, response: token });
  if (kind === 'prosopo') send = JSON.stringify({ secret, token });
  if (kind === 'geetest') {
    // The page hands over four values, as JSON. The signature shows that it is really us asking.
    const v: Record<string, unknown> = (() => { try { return Object(JSON.parse(token)); } catch { return {}; } })();
    const f = ['lot_number', 'captcha_output', 'pass_token', 'gen_time'].map((n) => [n, String(v[n] ?? '')]);
    if (f.some(([, x]) => !x)) return no('token');
    url += `?captcha_id=${encodeURIComponent(key)}`;
    send = new URLSearchParams([...f, ['sign_token', await hmac(secret, f[0][1])]]);
  }
  let r: any;
  try {
    const res = await get(url, { method: 'POST', body: send, headers: typeof send === 'string' ? { 'Content-Type': 'application/json' } : undefined, signal: AbortSignal.timeout(6000) });
    if (res.status === 429 || res.status >= 500) return no(`HTTP ${res.status}`, true);
    r = await res.json();
  } catch (e) { return no(e instanceof Error ? e.message : 'fetch', true); }

  if (kind === 'geetest') {
    if (r?.status !== 'success') return no(r?.msg || 'failed');
    if (r.result !== 'success') return no(r.reason || 'failed');
    return r.reason === 'bypass status' ? no('bypass', true) : { ok: true }; // it lets everybody through, because it is out of order
  }
  const passed = kind === 'prosopo' ? r?.verified === true : r?.success === true;
  if (!passed) return no(kind === 'prosopo' ? r?.error?.code ?? r?.reason ?? 'failed' : (r?.['error-codes'] ?? []).join(', ') || 'failed');
  if (TEST_KEY.test(key)) return { ok: true };
  if (r.testKey) return no('test key');
  // An answer given on another site with the same key.
  return r.hostname && r.hostname !== host ? no(`hostname ${r.hostname}`) : { ok: true };
}
