// 联网. A judge machine's box has no network. What somebody's judge.js asks for comes here, is held to what the code declared, and
// goes out from here: with the sender's 密钥 and our token, which the machine never gets to see. Rules and limits are the kit's
// (web/public/judge/hb/network.mjs), and so are the two kinds of token.
import { hkdfSync } from 'node:crypto';
import type { Sql } from 'postgres';
import { allowedBy, keyHeaders as headersOf, NETWORK_LIMITS, NETWORK_REASONS, requestProblem, resolveNetwork, tokenAddresses } from '../web/public/judge/hb/index.mjs';
import type { ParamDeclaration, Params } from '../web/public/judge/judge';
import { upTo } from './points.ts';

export type Net = (string | { param: string } | { url: string; token: true })[];
/** What the site itself must never be asked through here. */
export const closed = (address: string, own: string) => { try { const h = new URL(address).hostname; return h === new URL(own).hostname || h === 'credit.linux.do'; } catch { return true; } };

// ---------- Signed by us: ES256 ----------
const b64 = (x: Uint8Array | string) => Buffer.from(x as any).toString('base64url');
type Signer = { kid: string; key: CryptoKey; pub: { x: string; y: string } };
let signer: { secret: string; s: Promise<Signer> } | null = null;
/** The key comes out of SESSION_SECRET, so there is nothing more to keep. PKCS #8 with only the private number: its public half is worked out. */
async function make(secret: string): Promise<Signer> {
  for (let i = 0; ; i++) {
    const d = Buffer.from(hkdfSync('sha256', secret, 'drip', `es256:${i}`, 32));
    const der = Buffer.concat([Buffer.from('3041020100301306072a8648ce3d020106082a8648ce3d030107042730250201010420', 'hex'), d]);
    // One number in four thousand millions is not on the curve.
    const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']).catch((e) => { if (i > 3) throw e; return null; });
    if (!key) continue;
    const { x, y } = (await crypto.subtle.exportKey('jwk', key)) as { x: string; y: string };
    const kid = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x + y)))).slice(0, 12);
    return { kid, key, pub: { x, y } };
  }
}
const signerOf = (secret: string) => { if (signer?.secret !== secret) signer = { secret, s: make(secret) }; return signer.s; };
export async function publicKeys(secret: string) {
  const s = await signerOf(secret);
  return { keys: [{ kty: 'EC', crv: 'P-256', ...s.pub, kid: s.kid, alg: 'ES256', use: 'sig' }] };
}
export async function sign(secret: string, claims: object, seconds: number): Promise<{ token: string; expires: number }> {
  const s = await signerOf(secret), iat = Math.floor(Date.now() / 1000), exp = iat + seconds;
  const text = `${b64(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: s.kid }))}.${b64(JSON.stringify({ ...claims, iat, exp, jti: crypto.randomUUID() }))}`;
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, s.key, new TextEncoder().encode(text));
  return { token: `${text}.${b64(new Uint8Array(sig))}`, expires: exp * 1000 };
}

// ---------- The requests ----------
type Decl = { network: Net | null; params: ParamDeclaration[] };
export type Asked = { status: number; headers: [string, string][]; body: string } | { refused: string };
/** Headers that say something about the way here, or that only the way out may set. */
const NOT = /^(?:host|content-length|connection|keep-alive|transfer-encoding|te|trailer|upgrade|expect|user-agent|accept-encoding|forwarded|via|x-forwarded-.*|x-real-ip|cf-.*|x-hb-.*|proxy-.*)$/i;

/** One request of the judgment `b.id`, which this machine is making right now. Counted here: the code cannot reach this number. */
export async function askFor(sql: Sql, judge: string, b: any, env: { secret: string; origin: string; open: (s: string) => Promise<string> }, f: typeof fetch = fetch): Promise<Asked | null> {
  if (typeof b?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(b.id) || typeof b.url !== 'string' || typeof b.method !== 'string' || !Array.isArray(b.headers) || (b.body != null && typeof b.body !== 'string')) return null;
  const most = NETWORK_LIMITS.requests;
  let [x] = await sql`
    with e as (update tries set asked = asked + 1 where id = ${b.id} and judge_id = ${judge} and state = 'running' and net and asked <= ${most} returning asked, packet_id)
    select e.asked, p.code, p.sender_id, r.params, r.vault, r.referee_id, r.n, v.decl from e join packets p on p.id = e.packet_id join riddles r on r.packet_id = e.packet_id join referee_versions v on v.referee_id = r.referee_id and v.n = r.n`;
  if (!x) [x] = await sql`
    with e as (update trials set asked = asked + 1 where id = ${b.id} and judge_id = ${judge} and state = 'running' and kind = 'try' and net and asked <= ${most} returning asked, user_id, about, vault)
    select asked, 'test' as code, user_id as sender_id, about::json ->> 'referee' as referee_id, (about::json ->> 'n')::int as n, about::json ->> 'params' as params, vault, about::json ->> 'decl' as decl from e`;
  if (!x) return null;
  if (x.asked > most) return { refused: NETWORK_REASONS.tooMany };
  const decl = JSON.parse(x.decl) as Decl, params = JSON.parse(x.params) as Params, list = resolveNetwork(decl.network, params) as string[] | null;
  const method = b.method.toUpperCase(), sent = method === 'GET' || b.body == null ? new Uint8Array(0) : new Uint8Array(Buffer.from(b.body, 'base64'));
  const given = (b.headers as unknown[]).filter((h): h is [string, string] => Array.isArray(h) && typeof h[0] === 'string' && typeof h[1] === 'string').slice(0, 60);
  const problem = requestProblem({ method, address: b.url, headers: given.map((h) => h[0]), bodyBytes: sent.length }, list ?? []);
  if (problem) return { refused: problem };
  if (closed(b.url, env.origin)) return { refused: '这个地址不能请求' };
  let headers: Headers;
  try { headers = new Headers(given.filter((h) => !NOT.test(h[0]))); } catch { return { refused: '请求头写得不对' }; }
  headers.set('User-Agent', `${new URL(env.origin).hostname}-judge (+${env.origin})`);
  headers.set('X-Hb-Hongbao', x.code);
  if (x.vault) for (const [k, v] of headersOf(decl.params, JSON.parse(await env.open(x.vault)), b.url, params)) try { headers.set(k, v); } catch { return { refused: '密钥里有不能放进请求头的字' }; }
  if (allowedBy(tokenAddresses(decl.network, params), b.url))
    headers.set('X-Hb-Token', (await sign(env.secret, { iss: `${env.origin}/judge`, aud: new URL(b.url).origin, hongbao: x.code, sender: String(x.sender_id), judge: x.referee_id, judgeVersion: x.n }, 60)).token);
  try {
    const r = await f(b.url, { method, headers, ...(sent.length ? { body: sent } : {}), redirect: 'manual', signal: AbortSignal.timeout(NETWORK_LIMITS.requestMs) });
    const got = await upTo(r, NETWORK_LIMITS.responseBytes);
    if (!got) return { refused: NETWORK_REASONS.responseTooBig };
    // Already unpacked here, so what it was packed with is no longer true.
    return { status: r.status, headers: [...r.headers].filter(([k]) => !/^(?:set-cookie|content-encoding|content-length|transfer-encoding|connection|alt-svc|cf-.*)$/i.test(k)).slice(0, 60), body: Buffer.from(got).toString('base64') };
  } catch (e: any) { return { refused: e?.name === 'TimeoutError' ? NETWORK_REASONS.timeout : NETWORK_REASONS.unreachable }; }
}
