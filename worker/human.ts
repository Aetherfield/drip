// 人机验证. The sender of a 红包 picks which ones to ask for, from those the 站长 has turned on; all picked must be passed.
// Cap and ALTCHA (proof of work) and 拖水滴 are answered here, the others by whoever runs them. Whichever it is, solving it gives a 通行证:
// signed, for this person and this 红包 only. The page gets it before the tap, so opening waits for nobody else's server.
import { createHash, createHmac } from 'node:crypto';
import { createChallenge, randomInt, verifySolution } from 'altcha-lib';
import { deriveKey } from 'altcha-lib/algorithms/web/pbkdf2';
import { generateChallenge, validateChallenge } from 'capjs-core';
import type { Sql } from 'postgres';
import { sign, verify } from './session.ts';

/** Answered here: no keys, nobody else involved. */
export const OURS = ['cap', 'altcha', 'drip'] as const;
export const OUTSIDE = ['turnstile', 'hcaptcha', 'recaptcha', 'geetest', 'prosopo', 'friendly', 'yandex', 'mtcaptcha', 'tencent'] as const;
export const KINDS = [...OURS, ...OUTSIDE] as const;
export type Kind = (typeof KINDS)[number];
export type Outside = (typeof OUTSIDE)[number];
export const isOutside = (k: Kind): k is Outside => (OUTSIDE as readonly Kind[]).includes(k);
export type Check = { kind: Kind; key: string | null };
const PASS_SECONDS = 600;
/** Never the key that signs sessions: a pass must not be worth anything as a cookie. */
const own = (secret: string) => `human:${secret}`;

/** Those turned on, with the key each page needs. */
export async function checksOn(sql: Sql): Promise<Check[]> {
  const [h] = await sql`select to_json(kinds) as kinds, to_jsonb(human) as h from human`;
  return KINDS.filter((k) => h?.kinds.includes(k)).map((kind) => ({ kind, key: isOutside(kind) ? h.h[`${kind}_key`] : null }));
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

const until = (seconds: number) => Math.floor(Date.now() / 1000) + seconds;
export const altchaChallenge = (secret: string, uid: number, code: string) => createChallenge({
  algorithm: 'PBKDF2/SHA-256', cost: 2000, counter: randomInt(4000, 1500), deriveKey, expiresAt: until(PASS_SECONDS), data: { for: scope(uid, code) },
  hmacSignatureSecret: `altcha:${secret}`, hmacKeySignatureSecret: `altcha-key:${secret}`,
});
const parsed = (token: string): any => { try { return Object(JSON.parse(token)); } catch { return {}; } };
export async function altchaSolved(secret: string, uid: number, code: string, token: string): Promise<boolean> {
  const { challenge, solution } = parsed(token);
  if (challenge?.parameters?.data?.for !== scope(uid, code)) return false;
  // It throws at what is not even shaped like an answer.
  try { return (await verifySolution({ challenge, solution, deriveKey, hmacSignatureSecret: `altcha:${secret}`, hmacKeySignatureSecret: `altcha-key:${secret}` })).verified; } catch { return false; }
}

// 拖水滴: carry the drop into the envelope. For the fun of it: a script written for Drip gets through, only ready-made ones do not.
// Places are 0–1 across the field. The drop starts at (0.08, from).
type Drop = { drop: string; x: number; y: number; from: number; exp: number };
export async function dropChallenge(secret: string, uid: number, code: string) {
  const between = (a: number, b: number) => Math.round((a + (crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32) * (b - a)) * 1000) / 1000;
  const at = { x: between(0.55, 0.92), y: between(0.12, 0.88), from: between(0.12, 0.88) };
  return { ...at, ticket: await sign(own(secret), { drop: scope(uid, code), ...at, exp: until(PASS_SECONDS) }) };
}
/** The way it went, as [x, y, ms]: from the start, into the envelope, in the time a hand needs, and not all in one even stride. */
export async function dropped(secret: string, uid: number, code: string, token: string): Promise<boolean> {
  const { ticket, trail } = parsed(token);
  const d = typeof ticket === 'string' ? await verify<Drop>(own(secret), ticket) : null;
  if (!d || d.drop !== scope(uid, code) || !Array.isArray(trail) || trail.length < 5 || trail.length > 400) return false;
  if (!trail.every((p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite))) return false;
  const [x0, y0, t0] = trail[0], [x1, y1, t1] = trail[trail.length - 1];
  if (Math.abs(x0 - 0.08) > 0.15 || Math.abs(y0 - d.from) > 0.35 || Math.abs(x1 - d.x) > 0.18 || Math.abs(y1 - d.y) > 0.4 || t1 - t0 < 150 || t1 - t0 > 120_000) return false;
  const steps = new Set<string>();
  for (let i = 1; i < trail.length; i++) {
    const [a, b, t] = trail[i], [p, q, s] = trail[i - 1];
    if (t < s) return false;
    steps.add(`${Math.round((a - p) * 1000)} ${Math.round((b - q) * 1000)} ${Math.round(t - s)}`);
  }
  return steps.size >= 3;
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
type Verdict = { ok: true } | { ok: false; down: boolean; why: string };
const no = (why: unknown, down = false): Verdict => ({ ok: false, down, why: String(why || 'failed') });
const hmac = (key: string | Buffer, text: string) => createHmac('sha256', key).update(text).digest();

/** How each wants to be asked. A string: the page's answer is no such thing. */
function ask(kind: Outside, secret: string, key: string, token: string, ip: string): [url: string, init: RequestInit] | string {
  const form = (o: Record<string, string>): RequestInit => ({ method: 'POST', body: new URLSearchParams(o) });
  const json = (o: object, headers = {}): RequestInit => ({ method: 'POST', body: JSON.stringify(o), headers: { 'Content-Type': 'application/json', ...headers } });
  switch (kind) {
    case 'turnstile': return ['https://challenges.cloudflare.com/turnstile/v0/siteverify', form({ secret, response: token, sitekey: key })];
    case 'hcaptcha': return ['https://api.hcaptcha.com/siteverify', form({ secret, response: token, sitekey: key })];
    case 'recaptcha': return ['https://www.google.com/recaptcha/api/siteverify', form({ secret, response: token })];
    case 'prosopo': return ['https://api.prosopo.io/siteverify', json({ secret, token })];
    case 'friendly': return ['https://global.frcapi.com/api/v2/captcha/siteverify', json({ response: token, sitekey: key }, { 'X-API-Key': secret })];
    case 'yandex': return ['https://smartcaptcha.cloud.yandex.ru/validate', form({ secret, token })];
    case 'mtcaptcha': return [`https://service.mtcaptcha.com/mtcv1/api/checktoken?${new URLSearchParams({ privatekey: secret, token })}`, { method: 'GET' }];
    case 'geetest': {
      // The page hands over four values, as JSON. The signature shows that it is really us asking.
      const v = parsed(token), f = Object.fromEntries(['lot_number', 'captcha_output', 'pass_token', 'gen_time'].map((n) => [n, String(v[n] ?? '')]));
      if (Object.values(f).some((x) => !x)) return 'token';
      return [`https://gcaptcha4.geetest.com/validate?captcha_id=${encodeURIComponent(key)}`, form({ ...f, sign_token: hmac(secret, f.lot_number).toString('hex') })];
    }
    case 'tencent': {
      // A call to Tencent Cloud's own API, signed with a cloud key (TC3-HMAC-SHA256).
      const { ticket, randstr } = parsed(token), [appSecret, id, cloudKey] = secret.split(/\s+/);
      if (typeof ticket !== 'string' || typeof randstr !== 'string' || !ticket || ticket.startsWith('trerror_')) return 'ticket'; // trerror_: made up by its page when it could not reach home
      if (!cloudKey || !/^\d+$/.test(key)) return 'secret';
      const host = 'captcha.tencentcloudapi.com', at = Math.floor(Date.now() / 1000), day = new Date(at * 1000).toISOString().slice(0, 10), type = 'application/json; charset=utf-8';
      const body = JSON.stringify({ CaptchaType: 9, Ticket: ticket, UserIp: ip, Randstr: randstr, CaptchaAppId: Number(key), AppSecretKey: appSecret });
      const sha = (x: string) => createHash('sha256').update(x).digest('hex'), what = `${day}/captcha/tc3_request`;
      const text = `TC3-HMAC-SHA256\n${at}\n${what}\n${sha(`POST\n/\n\ncontent-type:${type}\nhost:${host}\n\ncontent-type;host\n${sha(body)}`)}`;
      const signature = hmac(hmac(hmac(hmac(`TC3${cloudKey}`, day), 'captcha'), 'tc3_request'), text).toString('hex');
      return [`https://${host}/`, { method: 'POST', body, headers: { 'Content-Type': type, 'X-TC-Action': 'DescribeCaptchaResult', 'X-TC-Version': '2019-07-22', 'X-TC-Timestamp': String(at),
        Authorization: `TC3-HMAC-SHA256 Credential=${id}/${what}, SignedHeaders=content-type;host, Signature=${signature}` } }];
    }
  }
}
/** What its answer means, and which site it was given on, where it says. */
function read(kind: Outside, r: any): { ok: boolean; why?: unknown; down?: boolean; host?: string } {
  switch (kind) {
    case 'geetest':
      // It lets everybody through when it is out of order, and says so.
      return r?.status !== 'success' ? { ok: false, why: r?.msg } : r.result !== 'success' ? { ok: false, why: r.reason } : r.reason === 'bypass status' ? { ok: false, why: 'bypass', down: true } : { ok: true };
    case 'prosopo': return { ok: r?.verified === true, why: r?.error?.code ?? r?.reason, host: r?.hostname };
    case 'friendly': return { ok: r?.success === true, why: r?.error?.error_code, host: r?.data?.challenge?.origin };
    // No host: something inside Yandex failed, and it lets everybody through.
    case 'yandex': return r?.status !== 'ok' ? { ok: false, why: r?.message } : r.host ? { ok: true, host: r.host } : { ok: false, why: 'bypass', down: true };
    case 'mtcaptcha': return { ok: r?.success === true, why: r?.fail_codes?.join(', '), host: r?.tokeninfo?.hostname };
    case 'tencent': return { ok: r?.Response?.CaptchaCode === 1, why: r?.Response?.Error?.Code ?? `${r?.Response?.CaptchaCode} ${r?.Response?.CaptchaMsg}` };
    default: return { ok: r?.success === true, why: r?.['error-codes']?.join(', '), host: r?.hostname };
  }
}

/** Ask the service about an answer. 'down': it could not be asked. `why`: its own words, for the 站长. */
export async function askService(kind: Outside, secret: string, key: string, token: string, host: string, get: typeof fetch = fetch, ip = ''): Promise<Verdict> {
  const how = ask(kind, secret, key, token, ip);
  if (typeof how === 'string') return no(how);
  let r: any;
  try {
    const res = await get(how[0], { ...how[1], signal: AbortSignal.timeout(6000) });
    if (res.status === 429 || res.status >= 500) return no(`HTTP ${res.status}`, true);
    r = await res.json();
  } catch (e) { return no(e instanceof Error ? e.message : 'fetch', true); }
  const v = read(kind, r);
  if (!v.ok) return no(v.why, v.down);
  if (TEST_KEY.test(key)) return { ok: true };
  if (r.testKey) return no('test key');
  // An answer given on another site with the same key. Some say https://name, some name:port.
  const at = v.host?.replace(/^\w+:\/\//, '').replace(/[:/].*$/, '');
  return at && at !== host ? no(`hostname ${at}`) : { ok: true };
}
