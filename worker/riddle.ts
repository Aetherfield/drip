// 判定器. Somebody writes a judge.js, once; many send 红包 with it; whoever plays hands something in, and the code says what they
// get of the pool and when. The protocol is version 5 of LeUKi/hb (web/public/judge/hb, MIT): the same file works there and here.
// The code runs on a judge machine and only ever says things. What it says is read here, and here the money moves.
import { randomBytes } from 'node:crypto';
import type { Sql } from 'postgres';
import { again, closeLocked, createPacket, letIn, settlePlayers, type NewPacket } from './core.ts';
import { checkSource, defaultCount, givenName, hongbaoRuleProblems, moveMoney, othersProblem, paramsCommitment, paramValues, readCheckAnswer, readDeclarations, readExplainAnswer, readSetup, readVerdict, seedCommitment, setupSeed, splitParams, submissionSeed, userSeed, type LedgerReading } from '../web/public/judge/hb/index.mjs';
import { fixedAddresses, keyNetworkProblems, keyParams, networkParamProblems, pageOf, readKeyValue, readNetwork, resolveNetwork, shownParams } from '../web/public/judge/hb/index.mjs';
import type { HongbaoRules, ParamDeclaration, Params } from '../web/public/judge/judge';
import { createLdcPacket } from './ldc.ts';
import { closed, type Net } from './net.ts';
import { stepText, type Points } from './points.ts';

export const TAKES = ['c', 'cpp', 'rust', 'js', 'py'] as const;
export const MAX_ANSWER = 65536, MAX_TRIES = 500, MAX_FAILS = 5, SPEAKS = 4;
const size = (s: string) => new TextEncoder().encode(s).length;
const parsed = (s: string | null | undefined) => { try { return s == null ? null : JSON.parse(s); } catch { return null; } };
/** Characters, and never half of one. */
const cut = (s: unknown, n: number) => (typeof s === 'string' && s ? [...s.replaceAll('\0', '').slice(0, n * 2)].slice(0, n).join('') : null);
/** JSON as Postgres takes it: no NUL. */
const json = (v: unknown) => (v === null || v === undefined ? null : JSON.stringify(v).replaceAll('\\u0000', ''));
const refused = (kind: string, detail: unknown) => ({ load: '代码跑不起来：', 'no-judge': '', threw: '代码出错：', invalid: '返回的不对：' } as Record<string, string>)[kind] + String(detail);

/** What a version says of itself. `never`: params that nobody but the sender is ever told. */
export type Decl = { name: string | null; about: string | null; params: ParamDeclaration[]; never: string[]; rules: HongbaoRules | null; check: boolean; setup: boolean; explain: boolean; takes: 'text' | 'code'; /** 联网: where it may ask. */ network: Net | null; /** Its page, elsewhere. */ page: string | { param: string; path?: string } | null; /** Counts in whole smallest amounts, so it can pay 三方积分. */ points: boolean; /** 加注 may change the pool. */ raise: boolean };
/** What the code is told of the money: 分, or in 三方积分 so many of their smallest amount. We keep 0.01 of everything; `k` is how many of these one of its units is. */
export type Coin = Points | null;
const kOf = (coin: Coin) => coin?.step ?? 1;
const unitOf = (coin: Coin) => (coin ? { unit: coin.unit, step: stepText(coin.step), points: { name: coin.name, unit: coin.unit, host: new URL(coin.url).host } } : { unit: '雨额', step: '0.01', points: null });
const aboutPool = (title: string, total: number, coin: Coin) => ({ title, total: total / kOf(coin), count: defaultCount(total / kOf(coin)), minEach: 1, ...unitOf(coin) });

/** What the code exports, as main.mjs read it. */
export function readDecl(answer: any, own: any, site = 'https://drip.abnt.it'): { decl: Decl; problems: string[] } {
  const never: string[] = [], list = Array.isArray(answer?.params) ? answer.params.map((p: any) => {
    if (p === null || typeof p !== 'object' || !('reveal' in p)) return p;
    const { reveal, ...rest } = p;
    if (reveal === 'never') { never.push(String(p.key)); return { ...rest, revealAtEnd: true }; }
    return p; // read below, and refused in the words of everything else unknown
  }) : answer?.params;
  const d = readDeclarations({ ...answer, params: list }), problems = [...d.problems];
  const net = readNetwork(answer?.network) as { list: Net | null } | { problems: string[] }, network = 'list' in net ? net.list : null;
  if ('problems' in net) problems.push(...net.problems);
  else problems.push(...networkParamProblems(d.params, network), ...keyNetworkProblems(d.params, network));
  for (const a of fixedAddresses(network) as string[]) if (closed(a, site)) problems.push(`network：不能请求 ${a}`);
  const page = d.meta?.page ?? null;
  if (typeof page === 'string' && new URL(page).hostname === new URL(site).hostname) problems.push('meta.page 不能是 Drip 自己的地址');
  return { problems, decl: { name: d.meta?.name ?? null, about: d.meta?.description ?? null, params: d.params, never, rules: d.hongbao, check: d.check, setup: d.setup, explain: d.explain, takes: own?.takes === 'code' ? 'code' : 'text', network, page, points: d.meta?.points === true, raise: d.meta?.raise === true } };
}
/** By who may see them: from the start, from the end on, never. */
export function sortParams(d: Decl, values: Params) {
  const { shown, secret } = splitParams(d.params, values), later: Params = {}, never: Params = {};
  for (const [k, v] of Object.entries(secret)) (d.never.includes(k) ? never : later)[k] = v;
  return { shown, later, never };
}

// ---------- 试跑: what somebody waits for ----------
type Ask = Record<string, any>;
export type Job = { do: 'check'; id: string; source: string; asks: Ask[]; tests?: string; carry?: boolean; code?: string | null; lang?: Lang };
export type Lang = 'js' | 'py';
type Kind = 'deploy' | 'fill' | 'try' | 'open';
type Version = { id: string; n: number; source: string; lang: Lang; decl: Decl };

export async function versionOf(sql: Sql, id: string, uid: number): Promise<(Version & { author: number; name: string }) | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [v] = await sql`
    select r.id, r.author_id, r.name, v.n, v.source, v.lang, v.decl from referees r join lateral (select * from referee_versions where referee_id = r.id order by n desc limit 1) v on true
    where r.id = ${id} and r.down_at is null and (r.author_id = ${uid} or r.listed_at is not null)`;
  return v ? { id: v.id, n: v.n, source: v.source, lang: v.lang, decl: parsed(v.decl), author: Number(v.author_id), name: v.name } : null;
}

async function queue(sql: Sql, uid: number, kind: Kind, job: Omit<Job, 'id' | 'do'>, about: unknown, more: { net?: boolean; vault?: string | null } = {}): Promise<string> {
  // A new one instead of the one before, whatever became of that.
  await sql`delete from trials where user_id = ${uid} or created_at < now() - interval '1 hour'`;
  const [t] = await sql`insert into trials (user_id, kind, job, about, net, vault) values (${uid}, ${kind}, ${JSON.stringify(job)}, ${JSON.stringify(about)}, ${more.net === true}, ${more.vault ?? null}) returning id`;
  return t.id;
}

export type Draft = { id: string | null; from: string | null; name: string; about: string; source: string; lang: Lang; tests: string; page: string; open: boolean; listed: boolean; dry: boolean };
export function readDraft(b: any): Draft | null {
  const text = (v: unknown, most: number) => (typeof v === 'string' && !v.includes('\0') && size(v) <= most ? v : null), id = (v: unknown) => (typeof v === 'string' && /^[0-9a-f-]{36}$/.test(v) ? v : null);
  const source = text(b?.source, 262144), tests = text(b?.tests, 262144), page = text(b?.page ?? '', 262144), name = typeof b?.name === 'string' ? b.name.trim() : '', about = typeof b?.about === 'string' ? b.about.trim() : '';
  if (!source?.trim() || tests === null || page === null || [...name].length > 20 || [...about].length > 60 || (b.dry !== true && !name)) return null;
  return { id: id(b.id), from: id(b.from), name, about, source, lang: b.lang === 'py' ? 'py' : 'js', tests, page, open: b.open === true || b.listed === true, listed: b.listed === true, dry: b.dry === true };
}
/** Its tests are run; if all of them pass (and it is not `dry`), it is there. */
export async function deploy(sql: Sql, uid: number, d: Draft): Promise<{ id: string } | { problems: string[] }> {
  // Python has its own rules, which its box holds (hb/judge.py).
  const wrong = d.lang === 'py' ? [] : checkSource(d.source).map((p) => `第 ${p.line} 行：${p.message}`);
  if (wrong.length) return { problems: wrong };
  if (d.id && !(await sql`select 1 from referees where id = ${d.id} and author_id = ${uid}`).length) return { problems: ['这不是你的判定器'] };
  if (d.from && !(await sql`select 1 from referees where id = ${d.from} and (open or author_id = ${uid})`).length) return { problems: ['原来那个判定器看不到了'] };
  return { id: await queue(sql, uid, 'deploy', { source: d.source, lang: d.lang, asks: [{ describe: true }], tests: d.tests }, d) };
}

/** What a sender has filled in: what is wrong with it, before the code is asked. */
function filled(v: Version, params: unknown, given: unknown, total: number, coin: Coin): { problems: Problem[] } | { values: Params; keys: Record<string, string> } {
  const k = kOf(coin), unit = coin?.unit ?? '雨额', rules: Problem[] = [];
  if (coin && !v.decl.points) rules.push({ key: '', message: '这个判定器不能发三方积分' });
  if (total % k) return { problems: [{ key: '', message: `奖池要是 ${stepText(k)} ${unit} 的整数倍` }] };
  rules.push(...hongbaoRuleProblems(v.decl.rules, { total: total / k }, { format: (n: number) => (coin ? String((n * k) / 100) : (n / 100).toFixed(2)), unit }).map((p) => ({ key: '', message: p.message })));
  const read = paramValues(v.decl.params, params);
  if ('problems' in read) return { problems: [...read.problems, ...rules] };
  for (const p of v.decl.params) if (p.type === 'url' && read.values[p.key] && closed(String(read.values[p.key]), 'https://drip.abnt.it')) rules.push({ key: p.key, message: '不能填 Drip 自己的地址' });
  // 密钥 stand apart: the code never gets them (net.ts puts them on its requests).
  const keys: Record<string, string> = {}, on = shownParams(v.decl.params, read.values), box = given && typeof given === 'object' ? (given as Record<string, unknown>) : {};
  for (const p of keyParams(v.decl.params)) {
    if (!on.has(p.key) || (p.required === false && !String(box[p.key] ?? '').trim())) continue;
    const one = readKeyValue(p, box[p.key]);
    if ('problem' in one) rules.push({ key: p.key, message: one.problem }); else keys[p.key] = one.value;
  }
  return rules.length ? { problems: rules } : { values: read.values, keys };
}
/** What a sender filled in, for each of the three below. */
export type Filled = { title: string; total: number; coin: Coin; params: unknown; keys: unknown };
export type Seal = (s: string) => Promise<string>;
const vaultOf = async (keys: Record<string, string>, seal: Seal) => (Object.keys(keys).length ? seal(JSON.stringify(keys)) : null);
type Problem = { key: string; message: string };
export async function fill(sql: Sql, uid: number, v: Version, x0: Filled): Promise<{ id: string } | { problems: Problem[] }> {
  const f = filled(v, x0.params, x0.keys, x0.total, x0.coin);
  if ('problems' in f) return f;
  const x = { params: f.values, hongbao: aboutPool(x0.title, x0.total, x0.coin), now: Date.now() };
  return { id: await queue(sql, uid, 'fill', { source: v.source, lang: v.lang, asks: [{ check: x }, { explain: x }] }, { decl: v.decl }) };
}
/** One go without money, by somebody made up. */
export async function tryOnce(sql: Sql, uid: number, v: Version, x: Filled, input: string, lang: string | null, seal: Seal): Promise<{ id: string } | { problems: Problem[] }> {
  const { title, total, coin } = x, f = filled(v, x.params, x.keys, total, coin);
  if ('problems' in f) return f;
  const now = Date.now(), id = 'try', seed = randomBytes(32).toString('hex'), pool = aboutPool(title, total, coin), list = resolveNetwork(v.decl.network, f.values);
  const submission = submissionOf({ input, param: null, coin, raised: 0, now, user: { id: 1, username: 'someone', name: '试的人', avatar: null, level: 2, attempts: 0 }, title, total, paid: 0, held: 0, claims: [], openedAt: now, endsAt: now + 86400_000, state: null, params: f.values, player: null });
  return { id: await queue(sql, uid, 'try', { source: v.source, lang: v.lang, carry: true, code: lang, asks: [{ setup: { params: f.values, hongbao: pool, now, seed: setupSeed(id, seed) } }, { submission, seeds: { submission: submissionSeed(id, seed, 1, 0), user: userSeed(id, seed, 1) }, capture: true, ...(list ? { network: { list, mode: 'live' } } : {}) }] }, { total, k: kOf(coin), ...(list ? { referee: v.id, n: v.n, params: f.values, decl: { network: v.decl.network, params: v.decl.params } } : {}) }, { net: !!list, vault: await vaultOf(f.keys, seal) }) };
}
export type Opening = { packet: string; seed: string; params: Params; referee: string; n: number; title: string; total: number; coin: string | null; state?: unknown; view?: unknown; decl: Decl };
/** check() and setup(), before the 红包 is there. What setup() gave waits with us, and only a 红包 like that can be sent with it. */
export async function prepare(sql: Sql, uid: number, v: Version, y: Filled, seal: Seal): Promise<{ id: string } | { problems: Problem[] }> {
  const { title, total, coin } = y, f = filled(v, y.params, y.keys, total, coin);
  if ('problems' in f) return f;
  const about: Opening = { packet: crypto.randomUUID(), seed: randomBytes(32).toString('hex'), params: f.values, referee: v.id, n: v.n, title, total, coin: coin?.id ?? null, decl: v.decl }, x = { params: f.values, hongbao: aboutPool(title, total, coin), now: Date.now() };
  return { id: await queue(sql, uid, 'open', { source: v.source, lang: v.lang, asks: [{ check: x }, { setup: { ...x, seed: setupSeed(about.packet, about.seed) } }] }, about, { vault: await vaultOf(f.keys, seal) }) };
}
/** Inside sendPacket's transaction. 'late': what was prepared is gone. */
export async function openRiddle(t: Sql, p: NewPacket, trial: string, note: string, held: number, coin: Coin = null, openRaise = false) {
  const [x] = await t`select about, result, vault from trials where id = ${trial} and user_id = ${p.senderId} and kind = 'open' and state = 'done' for update`, a = parsed(x?.about) as Opening | null;
  if (!a || parsed(x.result)?.ok !== true || a.title !== p.title || a.total !== p.total || a.coin !== (coin?.id ?? null)) throw new Late();
  // One kept here asks nobody anything: it may as well be open.
  // The page its code brings, unless the sender wants another or none. (Its address may have values of the form in it.)
  const site: string | null = p.page?.url !== undefined && p.page.url !== a.decl.page ? p.page.url : pageOf({ page: a.decl.page ?? undefined } as any, a.params), q = { ...p, id: a.packet, page: { url: site, auto: p.page?.auto ?? a.decl.rules?.pageAutoOpen ?? site === null } };
  const made = coin ? await createLdcPacket(t, q, coin, p.total) : await createPacket(t, q, held, [p.total]);
  if (!made) return null;
  const { later } = sortParams(a.decl, a.params), salt = randomBytes(16).toString('hex'), view = json(a.view);
  await t`insert into riddles (packet_id, referee_id, n, note, params, seal, salt, seed, seed_seal, state, vault, site, open_raise, view, view_at)
    values (${a.packet}, ${a.referee}, ${a.n}, ${note}, ${json(a.params)}, ${Object.keys(later).length ? paramsCommitment(later, salt) : null}, ${salt}, ${a.seed}, ${seedCommitment(a.packet, a.seed)}, ${json(a.state)}, ${x.vault}, ${site}, ${openRaise && a.decl.raise && !coin}, ${view}, case when ${view !== null}::boolean then now() end)`;
  await t`delete from trials where id = ${trial}`;
  return made;
}
export class Late extends Error {}

export const trialOf = async (sql: Sql, uid: number, id: string) => { const [t] = await sql`select state, kind, result from trials where id = ${id} and user_id = ${uid}`; return t ? { state: t.state as string, result: parsed(t.result) } : null; };

/** What came of a 试跑, for the one who waits. */
async function trialDone(t: Sql, x: { id: string; kind: Kind; user_id: any; about: string }, b: any): Promise<void> {
  const about = parsed(x.about), uid = Number(x.user_id), r = Array.isArray(b.replies) ? b.replies : [], log = (l: unknown) => (Array.isArray(l) ? l.slice(0, 50).map((s) => cut(s, 500) ?? '') : []);
  const done = (result: unknown, more: unknown = null) => t`update trials set state = 'done', result = ${json(result)}, about = coalesce(${more === null ? null : json(more)}, about) where id = ${x.id}`;
  const broke = b.err ? cut(b.err, 2000) : null;
  if (x.kind === 'deploy') {
    const d = about as Draft;
    if (broke) { await done({ problems: [broke] }); return; }
    if (!r[0] || r[0].error) { await done({ problems: [refused(r[0]?.error?.kind ?? 'load', r[0]?.error?.detail ?? '')] }); return; }
    const { decl, problems } = readDecl(r[0], b.own), runs = (Array.isArray(b.tests?.runs) ? b.tests.runs : []).slice(0, 200).map((q: any) => ({ name: cut(q.name, 100) ?? '', passed: q.passed === true, problem: cut(q.problem, 400), logs: log(q.logs) }));
    const bad = b.tests?.problem ? cut(b.tests.problem, 400) : null, ok = !problems.length && !bad && runs.length > 0 && runs.every((q: any) => q.passed);
    let id: string | null = null, n = 0;
    if (ok && !d.dry) {
      // One version after the other: the row of the 判定器 is held meanwhile.
      const [f] = d.id ? await t`update referees set name = ${d.name}, about = ${d.about}, open = open or ${d.open}, listed_at = case when ${d.listed}::boolean then coalesce(listed_at, now()) end, updated_at = now() where id = ${d.id} and author_id = ${uid} returning id`
        : await t`insert into referees (author_id, name, about, based_on, open, listed_at) values (${uid}, ${d.name}, ${d.about}, ${d.from}, ${d.open}, case when ${d.listed}::boolean then now() end) returning id`;
      if (f) { id = f.id; [{ n }] = await t`insert into referee_versions (referee_id, n, source, lang, tests, page, decl) select ${id}, coalesce(max(n), 0) + 1, ${d.source}, ${d.lang}, ${d.tests}, ${d.page}, ${json(decl)} from referee_versions where referee_id = ${id} returning n` as any; }
    }
    await done({ ok, problems, testsProblem: bad, runs, id, n, params: decl.params.length, takes: decl.takes, name: decl.name, about: decl.about });
    return;
  }
  if (x.kind === 'try') {
    const [s, j] = r, e = broke ?? (s?.error ? `setup ${refused(s.error.kind, s.error.detail)}` : j?.error ? refused(j.error.kind, j.error.detail) : null);
    if (b.why) { await done({ why: cut(b.why, 20), message: cut(b.say, 400) }); return; }
    const v = e ? null : (readVerdict(j?.verdict, { min: 1, max: about.total / about.k, last: false }) as LedgerReading | { error: { detail: string } });
    if (!v || 'error' in v) { await done({ err: e ?? `返回的不对：${(v as any).error.detail}`, logs: log(j?.logs) }); return; }
    const first = s && !s.error ? readSetup(s.answer) : null, own = !v.player.view.keep ? v.player.view.value : null, all = !v.view.keep ? v.view.value : first && !('error' in first) && !first.view.keep ? first.view.value : null;
    await done({ added: Math.min(Math.max(0, v.add * about.k), about.total), settled: v.settle || v.end, message: v.message ?? null, view: (all as any)?.summary ?? null, own: (own as any)?.summary ?? null, logs: log(j.logs) });
    return;
  }
  const decl = about.decl as Decl, c = r[0]?.error ? { problems: [{ key: '', message: `判定器检查参数时出错：${r[0].error.detail}` }] } : readCheckAnswer(r[0]?.answer ?? [], decl.params);
  const problems: Problem[] = broke ? [{ key: '', message: broke }] : 'invalid' in c ? [{ key: '', message: c.invalid }] : c.problems;
  if (x.kind === 'fill') {
    const e = r[1] && !r[1].error && r[1].answer ? readExplainAnswer(r[1].answer, decl.params) : null;
    await done({ problems, ...(e && !('invalid' in e) ? e : { hints: {}, warnings: {}, summary: [] }) });
    return;
  }
  const s = r[1]?.error ? { error: { detail: r[1].error.detail } } : readSetup(r[1]?.answer ?? null);
  if (!problems.length && 'error' in s) problems.push({ key: '', message: `setup 出错：${s.error.detail}` });
  if (problems.length || 'error' in s) { await done({ problems }); return; }
  await done({ ok: true }, { ...about, state: s.state.keep ? null : s.state.value, view: s.view.keep ? null : s.view.value });
}

// ---------- Playing ----------
/** The code's `submission`, as the kit makes it (hb/scenario.mjs, nextLedgered). */
function submissionOf(x: { input: string; param: string | null; coin: Coin; raised: number; now: number; user: { id: number; username: string; name: string | null; avatar: string | null; level: number; attempts: number }; title: string; total: number; paid: number; held: number; claims: any[]; openedAt: number; endsAt: number; state: unknown; params: Params; player: { pending: number; state: unknown; view: unknown } | null }) {
  // From here on in the code's own units.
  const k = kOf(x.coin), total = x.total / k, paid = x.paid / k, count = defaultCount(total), unclaimed = total - paid - x.held / k;
  return {
    input: x.input, param: x.param, link: x.param, now: x.now, user: { ...x.user, name: givenName(x.user.name || x.user.username) },
    hongbao: { title: x.title, total, raised: x.raised / k, count, minEach: 1, remaining: total - paid, remainingCount: Math.max(1, count - x.claims.length), unclaimed, openedAt: x.openedAt, endsAt: x.endsAt, ...unitOf(x.coin) },
    share: { min: 1, max: unclaimed, last: false }, claims: x.claims.map((c) => ({ ...c, amount: c.amount / k })), state: x.state, params: x.params, player: x.player ? { ...x.player, pending: x.player.pending / k } : { pending: 0, state: null, view: null },
  };
}

export type Tried = { ok: true; id: string } | { ok: false; reason: 'missing' | 'expired' | 'not_open' | 'banned' | 'blocked' | 'level' | 'waiting' | 'too_many' | 'already' | 'bad_input' | 'author' | 'broken' | 'paused' };
export async function hand(sql: Sql, code: string, uid: number, answer: string, lang: string | null, param: string | null = null): Promise<Tried> {
  const no = (reason: Exclude<Tried, { ok: true }>['reason']) => ({ ok: false, reason }) as const;
  const [p] = await sql`
    select packets.id, v.decl::json ->> 'takes' as takes, json_typeof(v.decl::json -> 'network') = 'array' as net, paused is not null as paused, sender_id, r.fails, f.author_id, open_at > now() as early, expires_at <= now() or refunded_at is not null as over, ${letIn(sql, uid, null)} as fits,
      exists (select 1 from users where id = ${uid} and banned_at is not null) as banned, exists (select 1 from blocks b where b.owner_id = sender_id and b.user_id = ${uid}) as blocked, pl.settled_at is not null as mine, coalesce(pl.judged, 0) as n
    from packets join riddles r on r.packet_id = packets.id join referees f on f.id = r.referee_id join referee_versions v on v.referee_id = r.referee_id and v.n = r.n
      left join players pl on pl.packet_id = packets.id and pl.user_id = ${uid} where packets.code = ${code}`;
  if (!p) return no('missing');
  // One line, as the code expects; a program stays as it is.
  const text = p.takes === 'code' ? answer : answer.trim().replace(/\s*[\r\n]+\s*/g, ' ');
  if ((p.takes === 'code') !== (lang !== null) || !text.trim() || (p.takes !== 'code' && [...text].length > 200)) return no('bad_input');
  if (p.mine) return no('already');
  if (p.over) return no('expired');
  if (p.early) return no('not_open');
  if (!p.fits) return no(p.banned ? 'banned' : p.blocked ? 'blocked' : 'level');
  const own = Number(p.sender_id) === uid;
  // Who wrote the code may know a way through it: not for somebody else's money.
  if (!own && Number(p.author_id) === uid) return no('author');
  if (p.paused) return no('paused');
  if (p.fails >= MAX_FAILS) return no('broken');
  if (p.n >= MAX_TRIES) return no('too_many');
  // Looked at again with the 红包 held, so that nothing slips in behind its end.
  const [e] = await sql`
    with p as (select id from packets where id = ${p.id} and refunded_at is null and expires_at > now() for key share)
    insert into tries (packet_id, user_id, answer, lang, net, param) select id, ${uid}, ${text}, ${lang}, ${p.net === true}, ${param} from p
    on conflict (packet_id, user_id) where state <> 'done' do nothing returning id`;
  return e ? { ok: true, id: e.id } : no('waiting');
}

const LEASE = '3 minutes';
/** 试跑 first, somebody sits and waits for it; then the oldest one handed in to a 红包 where none is being looked at. */
/** `net`: only those that ask other sites. They mostly wait, so machines take them beside the others and not instead. */
/** `have`: what the machine is at. One that it was given and knows nothing of was lost on the way there, and is given again. */
export async function nextRiddle(sql: Sql, judge: string, net = false, have: string[] | null = null): Promise<Job | null> {
  const [t] = await sql`
    update trials set state = 'running', judge_id = ${judge} where id = (select id from trials where state = 'queued' and net = ${net} order by created_at limit 1 for update skip locked) returning id, job`;
  if (t) return { do: 'check', id: t.id, ...JSON.parse(t.job) };
  // Given out three times, and no machine came back with an answer.
  await sql`update tries set state = 'done', why = 'broke', judged_at = now() where state = 'running' and tries >= 3 and leased_at < now() - ${LEASE}::interval`;
  let e;
  try {
    [e] = await sql`
      with n as (
        select x.id from tries x where x.net = ${net} and ((x.state = 'queued' and not exists (select 1 from tries y where y.packet_id = x.packet_id and y.state = 'running')) or (x.state = 'running' and (x.leased_at < now() - ${LEASE}::interval or (${have !== null}::boolean and x.judge_id = ${judge} and x.leased_at < now() - interval '15 seconds' and x.id <> all(${`{${(have ?? []).join(',')}}`}::uuid[])))))
        order by x.created_at limit 1 for update skip locked)
      update tries e set state = 'running', judge_id = ${judge}, leased_at = now(), tries = tries + 1 from n where e.id = n.id
      returning e.id, e.packet_id, e.user_id, e.answer, e.lang, e.param`;
  } catch (x: any) {
    // Another machine began with this 红包 at the same moment. It is called again when that is done.
    if (x?.code === '23505') return null;
    throw x;
  }
  if (!e) return null;
  // Read only now: the one before is done, and nobody else begins.
  const uid = Number(e.user_id), [[r], claims] = await Promise.all([sql`
    select p.id, p.title, p.total, p.open_at, p.expires_at, r.params, r.state, r.seed, v.source, v.lang, v.decl::json ->> 'network' as network, pt.id as coin, pt.name as pname, pt.unit, pt.step, pt.url, (select coalesce(sum(amount), 0)::bigint from raises where packet_id = p.id) as raised, u.username, u.name, u.avatar, u.trust_level, pl.pending, pl.state as own, pl.view, coalesce(pl.judged, 0) as judged,
      (select coalesce(sum(amount), 0)::bigint from shares where packet_id = p.id and taker_id is not null) as paid, (select coalesce(sum(pending), 0)::bigint from players where packet_id = p.id and settled_at is null) as held
    from riddles r join packets p on p.id = r.packet_id left join points pt on pt.id = p.points_id join referee_versions v on v.referee_id = r.referee_id and v.n = r.n join users u on u.id = ${uid} left join players pl on pl.packet_id = r.packet_id and pl.user_id = u.id where r.packet_id = ${e.packet_id}`,
  sql`select s.taker_id, u.username, s.amount, s.taken_at, pl.input from shares s join users u on u.id = s.taker_id left join players pl on pl.packet_id = s.packet_id and pl.user_id = s.taker_id where s.packet_id = ${e.packet_id} and s.taker_id is not null order by s.taken_at, s.idx`]);
  const coin: Coin = r.coin ? { id: r.coin, name: r.pname, unit: r.unit, step: Number(r.step), url: r.url } : null, list = resolveNetwork(parsed(r.network), parsed(r.params));
  const submission = submissionOf({
    input: e.answer, param: e.param, coin, raised: Number(r.raised), now: Math.min(Date.now(), +new Date(r.expires_at)), user: { id: uid, username: r.username, name: r.name, avatar: r.avatar ? String(r.avatar).replace('{size}', '96') : null, level: r.trust_level, attempts: r.judged },
    title: r.title, total: Number(r.total), paid: Number(r.paid), held: Number(r.held), claims: claims.map((c) => ({ user: { id: Number(c.taker_id), username: c.username }, amount: Number(c.amount), input: e.lang ? '' : c.input ?? '', at: +new Date(c.taken_at) })),
    openedAt: +new Date(r.open_at), endsAt: +new Date(r.expires_at), state: parsed(r.state), params: parsed(r.params), player: { pending: Number(r.pending ?? 0), state: parsed(r.own), view: parsed(r.view) },
  });
  return { do: 'check', id: e.id, source: r.source, lang: r.lang, code: e.lang, asks: [{ submission, seeds: { submission: submissionSeed(r.id, r.seed, uid, r.judged), user: userSeed(r.id, r.seed, uid) }, ...(list ? { network: { list, mode: 'live' } } : {}) }] };
}

export type Looked = { code: string; uid: number; more: boolean; over: boolean; /** Those who were paid with it. */ paid: { id: number; amount: number }[]; /** By an account elsewhere: still to be done. */ owed?: string; money: { currency: string; step: unknown }; ms: number; /** What everybody may know now. */ news: { view?: unknown; unclaimed: number; judged: number; note?: { n: number; text: string } } | null };
const WHYS = ['compile', 'time', 'memory', 'output', 'crash'];
/** What the machine says of one. Null: nothing came of it that others have to hear. */
export async function riddleDone(sql: Sql, judge: string, b: any): Promise<Looked | null> {
  if (typeof b?.id !== 'string' || !/^[0-9a-f-]{36}$/.test(b.id)) return null;
  return again(() => sql.begin(async (tx) => {
    const t = tx as unknown as Sql;
    const [x] = await t`select id, kind, user_id, about from trials where id = ${b.id} and judge_id = ${judge} and state = 'running' for update`;
    if (x) { await trialDone(t, x as any, b); return null; }
    const [at] = await t`select packet_id from tries where id = ${b.id}`;
    if (!at) return null;
    // The 红包 first, as everybody who ends one does.
    const [p] = await t`select id, code, sender_id, total, open_at, refunded_at, min_level, currency, coalesce((select step from points where id = points_id), 1) as step from packets where id = ${at.packet_id} for update`, k = Number(p.step);
    const [e] = await t`select id, user_id, answer, lang from tries where id = ${b.id} and judge_id = ${judge} and state = 'running' for update`;
    if (!e) return null;
    const uid = Number(e.user_id), more = async () => (await t`select exists (select 1 from tries where packet_id = ${p.id} and state = 'queued') as x`)[0].x as boolean, ms = Math.max(0, Date.now() - +new Date(p.open_at));
    const nothing = async (why: string, say: string | null, wrong: string | null) => {
      await t`update tries set state = 'done', judged_at = now(), why = ${why}, say = ${say} where id = ${e.id}`;
      if (wrong) await t`update riddles set wrong = ${wrong}, fails = fails + 1 where packet_id = ${p.id}`;
      return { code: p.code, uid, more: await more(), over: false, paid: [], ms, news: null, money: p as any };
    };
    if (p.refunded_at) return nothing('broke', null, null);
    if (!b.err && b.why != null) return nothing(WHYS.includes(b.why) ? b.why : 'crash', cut(b.say, 500), null);
    const j = Array.isArray(b.replies) ? b.replies[0] : null, err = b.err ? cut(b.err, 2000) : !j ? '判定没有给出结果' : j.error ? cut(refused(j.error.kind, j.error.detail), 2000) : null;
    if (err) return nothing('judge', null, err);
    const total = Number(p.total), v = readVerdict(j.verdict, { min: 1, max: total / k, last: false }) as LedgerReading | { error: { detail: string } };
    if ('error' in v) return nothing('judge', null, cut(`返回的不对：${v.error.detail}`, 2000));
    const ids = v.others.map((o) => o.id), rows = await t`
      select pl.user_id, pl.pending, pl.settled_at, u.banned_at is not null or u.trust_level < ${p.min_level} or exists (select 1 from blocks b where b.owner_id = ${p.sender_id} and b.user_id = u.id) as out
      from players pl join users u on u.id = pl.user_id where pl.packet_id = ${p.id} and pl.user_id = any(${`{${[uid, ...ids].join(',')}}`}::bigint[])`, who = new Map(rows.map((r) => [Number(r.user_id), r]));
    const named = othersProblem(v.others, uid, (id) => { const r = who.get(id); return !r ? 'unknown' : r.settled_at ? 'settled' : r.out ? 'out' : null; });
    if (named) return nothing('judge', null, named);
    const [m] = await t`select (select coalesce(sum(amount), 0)::bigint from shares where packet_id = ${p.id} and taker_id is null) as pool, (select coalesce(sum(pending), 0)::bigint from players where packet_id = ${p.id} and settled_at is null) as held`;
    const units = moveMoney((Number(m.pool) - Number(m.held)) / k, [{ id: uid, add: v.add }, ...v.others].map(({ id, add }) => ({ id, add, pending: Number(who.get(id)?.pending ?? 0) / k })));
    const moved = { unclaimed: units.unclaimed * k, moves: units.moves.map((x) => ({ before: x.before * k, after: x.after * k })) };
    const over = v.end || moved.unclaimed === 0;
    // Everybody's own, theirs first.
    for (const [i, w] of [{ ...v.player, id: uid }, ...v.others].entries()) {
      const s = w.state.keep ? null : json(w.state.value), same = w.param.keep, link = same ? null : ((w.param as any).value as string | null), seen = w.view.keep ? null : json(w.view.value), after = moved.moves[i].after;
      if (i === 0) await t`insert into players (packet_id, user_id, pending, state, view, param, input, judged) values (${p.id}, ${uid}, ${after}, ${s}, ${seen}, ${link}, ${e.lang ? '' : e.answer}, 1)
        on conflict (packet_id, user_id) do update set pending = excluded.pending, state = case when ${w.state.keep}::boolean then players.state else excluded.state end, view = case when ${w.view.keep}::boolean then players.view else excluded.view end, param = case when ${same}::boolean then players.param else excluded.param end, input = excluded.input, judged = players.judged + 1`;
      else await t`update players set pending = ${after}, state = case when ${w.state.keep}::boolean then state else ${s} end, view = case when ${w.view.keep}::boolean then view else ${seen} end, param = case when ${same}::boolean then param else ${link} end where packet_id = ${p.id} and user_id = ${w.id}`;
    }
    const [q] = await t`
      update riddles set state = case when ${v.state.keep}::boolean then state else ${v.state.keep ? null : json(v.state.value)} end, view = case when ${v.view.keep}::boolean then view else ${v.view.keep ? null : json(v.view.value)} end,
        view_at = case when ${v.view.keep}::boolean then view_at else now() end, judged = judged + 1, fails = 0 where packet_id = ${p.id} returning judged, view, view_at`;
    const n = q.judged as number;
    if (v.announce) await t`insert into notes (packet_id, n, user_id, text) values (${p.id}, ${n}, ${uid}, ${v.announce.replaceAll('\0', '')})`;
    const go = [...(v.settle ? [uid] : []), ...v.others.filter((o) => o.settle).map((o) => o.id)], paid = go.length ? await settlePlayers(t, p.id, go) : [];
    const mine = paid.find((x) => x.id === uid)?.amount ?? null;
    await t`update tries set state = 'done', judged_at = now(), say = ${v.message?.replaceAll('\0', '') ?? null}, added = ${moved.moves[0].after - moved.moves[0].before}, pending = ${v.settle ? 0 : moved.moves[0].after}, settled = ${v.settle || over}, amount = ${mine} where id = ${e.id}`;
    if (over) {
      const before = new Set(paid.map((x) => x.id));
      // Those still waiting are not looked at any more (closeLocked).
      await t`update packets set expires_at = least(expires_at, now()) where id = ${p.id}`;
      await closeLocked(t, [p.id]);
      const rest = await t`select taker_id, amount from shares where packet_id = ${p.id} and taker_id is not null and taken_at = now()`;
      for (const s of rest) if (!before.has(Number(s.taker_id))) paid.push({ id: Number(s.taker_id), amount: Number(s.amount) });
      if (mine === null) await t`update tries set amount = (select amount from shares where packet_id = ${p.id} and taker_id = ${uid}), pending = 0 where id = ${e.id}`;
    }
    return { code: p.code, uid, more: !over && (await more()), over, paid: paid.filter((x) => x.amount > 0), ...(p.currency !== 'drip' && paid.some((x) => x.amount > 0) ? { owed: p.id } : {}), money: p as any, ms, news: { ...(v.view.keep ? {} : { view: viewOf(q as any) }), unclaimed: over ? 0 : moved.unclaimed, judged: n, ...(v.announce ? { note: { n, text: v.announce } } : {}) } };
  }) as Promise<Looked | null>);
}
export const viewOf = (r: { view: string | null; view_at: any }) => { const v = parsed(r.view); return v ? { summary: v.summary ?? null, data: v.data ?? null, at: r.view_at } : null; };

// ---------- 判定器广场 ----------
const refereeCols = (sql: Sql) => sql`
  f.id, f.name, f.about, f.author_id, u.username, u.avatar, f.open, f.listed_at, f.picked_at, f.down_at, f.down_why, f.based_on, f.created_at, v.n, v.decl::json ->> 'takes' as takes, v.page <> '' or coalesce(json_typeof(v.decl::json -> 'page'), 'null') <> 'null' as page, json_array_length(v.decl::json -> 'params') as params,
  (select count(*)::int from riddles where referee_id = f.id) as used, (select coalesce(sum(judged), 0)::int from riddles where referee_id = f.id) as judged,
  (select count(*)::int from shares s join riddles r on r.packet_id = s.packet_id where r.referee_id = f.id and s.taker_id is not null) as paid
  from referees f join users u on u.id = f.author_id join lateral (select n, decl, page from referee_versions where referee_id = f.id order by n desc limit 1) v on true`;
export const refereeItem = (r: any) => ({ id: r.id, name: r.name, about: r.about, author: { username: r.username, avatar: r.avatar }, open: r.open, listed: r.listed_at !== null, picked: r.picked_at !== null, down: r.down_at !== null, n: r.n, takes: r.takes, page: r.page, params: r.params, used: r.used, judged: r.judged, paid: r.paid });
export async function refereesOf(sql: Sql, tab: 'picked' | 'all' | 'mine', sort: 'new' | 'top', uid: number) {
  // Of all that people make, those that were used at least once; the rest is still being tried.
  const rows = tab === 'mine' ? await sql`select ${refereeCols(sql)} where f.author_id = ${uid} order by f.updated_at desc limit 100`
    : tab === 'picked' ? await sql`select ${refereeCols(sql)} where f.listed_at is not null and f.down_at is null and f.picked_at is not null order by f.picked_at desc limit 60`
    : await sql`select ${refereeCols(sql)} where f.listed_at is not null and f.down_at is null and exists (select 1 from riddles where referee_id = f.id) order by ${sort === 'top' ? sql`used desc, f.listed_at desc` : sql`f.listed_at desc`} limit 60`;
  return rows.map(refereeItem);
}
export async function refereeOf(sql: Sql, id: string, uid: number, admin: boolean) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const [r] = await sql`select ${refereeCols(sql)} where f.id = ${id} and (f.author_id = ${uid} or ${admin}::boolean or (f.listed_at is not null and f.down_at is null))`;
  if (!r) return null;
  const own = Number(r.author_id) === uid, see = own || r.open;
  const [[v], versions, packets, [from]] = await Promise.all([
    sql`select source, lang, tests, page, decl from referee_versions where referee_id = ${id} and n = ${r.n}`,
    sql`select v.n, v.created_at, (select count(*)::int from riddles where referee_id = ${id} and n = v.n) as used from referee_versions v where v.referee_id = ${id} order by v.n desc limit 30`,
    sql`select p.code, p.title, p.total, p.cover, u.username, p.refunded_at is not null or p.expires_at <= now() as over from riddles x join packets p on p.id = x.packet_id join users u on u.id = p.sender_id where x.referee_id = ${id} and p.public order by p.created_at desc limit 8`,
    r.based_on ? sql`select f.id, f.name, u.username, f.listed_at is not null and f.down_at is null as there from referees f join users u on u.id = f.author_id where f.id = ${r.based_on}` : [],
  ]);
  const d = parsed(v.decl) as Decl;
  return { ...refereeItem(r), own, lang: v.lang, downWhy: own || admin ? r.down_why : null, at: r.created_at, decl: { params: d.params, never: d.never, rules: d.rules, check: d.check, explain: d.explain, takes: d.takes, network: d.network ?? null, page: d.page ?? null, points: d.points === true, raise: d.raise === true }, source: see ? v.source : null, tests: own ? v.tests : null, pageSource: see ? v.page : null,
    versions: versions.map((x) => ({ n: x.n, at: x.created_at, used: x.used })), packets, from: from ? { id: from.there ? from.id : null, name: from.name, username: from.username } : null };
}
/** Its name and where it is shown can be changed at any time, and are no new version. Once open its code stays so. */
export async function editReferee(sql: Sql, uid: number, id: string, b: any): Promise<boolean> {
  const name = typeof b?.name === 'string' ? b.name.trim() : '', about = typeof b?.about === 'string' ? b.about.trim() : '';
  if (!/^[0-9a-f-]{36}$/.test(id) || !name || [...name].length > 20 || [...about].length > 60) return false;
  const listed = b.listed === true, open = listed || b.open === true;
  return (await sql`update referees set name = ${name}, about = ${about}, open = open or ${open}, listed_at = case when ${listed}::boolean then coalesce(listed_at, now()) end, updated_at = now() where id = ${id} and author_id = ${uid} returning 1`).length > 0;
}
