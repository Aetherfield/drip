import { connect } from 'cloudflare:sockets';
import { Hono, type Context } from 'hono';
import { createHash } from 'node:crypto';
import { downOf } from './down.ts';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import postgres from 'postgres';
import { addPasswords, adjust, balanceOf, closePacket, grab, kings, takersOf, MAX_PASSWORDS, type King, mint, type NewPacket, pgArray, refundExpired, upsertUser } from './core.ts';
import { describe, deviceOf, devicesOf, endDevice, endDevices, forgetDevices, openDevice, SESSION_DAYS, markDevice, netOf, touchDevice, type Seen, type Session } from './devices.ts';
import { ban, banOf, block, blocksOf, unblock } from './blocks.ts';
import { failWithdraw, finishWithdraw, createDeposit, epayVerify, feeOf, getMerchant, openSecret, payOut, queryOrder, reconcile, reserve, sealSecret, settleDeposit, startWithdraw, watchDeposits, collectOwed, giveBack, withdrawnToday, orderApp, rememberApp, today, type Merchant } from './credit.ts';
import { createLdcPacket, forgetSecrets, grabLdc, payShare, retryPayouts } from './ldc.ts';
import { appOf, createKey, newPid, newSecret, MAX_APPS, openDispute, withdrawDispute, refuseDispute, refundSilent, DISPUTE_DAYS, payOrder, pointsBalance, pointsQuery, pointsTransfer, readUrl, refundOrder, sendNotifies, submitOrder, wayBack } from './open.ts';
import { countingNow, heardVersion, standing, type Newest } from './judges.ts';
import { claimGames, createGame, endGame, endLost, Full, GAME_HOURS, gamesUp, join, MAX_PLAYERS, payGame, readGame } from './game.ts';
import { frame } from './frame.ts';
import { askLegs, grossFor, legOf, payWaiting, refundLdc, settleLeg, startLdc, startTopUp } from './cashier.ts';
import { BadTests, boardOf, createContest, enter, entryDone, hello, judgeOf, judgesOnline, judgesUp, LANGS, MAX_ENTRIES, MAX_SOURCE, nextEntry, readContest, settleContests, testsOf } from './contest.ts';
import { readPromo, room } from './promo.ts';
import { heldFor, namesOf, noticesFor, traceDisputes } from './trace.ts';
import { DAILY, RELAY, sendLetters, writeLetters } from './letters.ts';
import { MAX_TOTAL, type Rule, formatAmount, hashPassword, parseAmount } from './money.ts';
import { allowed, createToken, readToken, sendPacket, sentToday, type Token } from './tokens.ts';
import { allPassed, altchaChallenge, altchaSolved, askService, capChallenge, capSolved, checksOn, dropChallenge, dropped, goodPass, isOutside, KINDS, makePass, OUTSIDE, readChecks, type Kind, type Outside } from './human.ts';
import { safeBack, sign, verify } from './session.ts';
import { touched, type Memo } from './memo.ts';
import type { Lines } from './lines.ts';
export { PacketRoom } from './room.ts';
export { Table } from './table.ts';
export { Site } from './site.ts';

export type Env = {
  SITE: DurableObjectNamespace<import('./site.ts').Site>;
  HYPERDRIVE: Hyperdrive;
  /** The spare line, past Hyperdrive. */
  DB_HOST?: string; DB_PORT?: string; DB_NAME?: string; DB_USER?: string; DB_PASSWORD?: string; /** One more CA, for trying it at home. */ DB_ROOT?: string;
  /** Put there by the Site itself. */
  SQL?: postgres.Sql; LINES?: Lines; MEMO?: Memo;
  ROOM: DurableObjectNamespace<import('./room.ts').PacketRoom>;
  TABLE: DurableObjectNamespace<import('./table.ts').Table>;
  ASSETS: Fetcher;
  APP_ORIGIN: string;
  LD_CLIENT_ID: string;
  LD_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  /** "1" only in the test environment: allows /api/dev/mint. */
  ALLOW_MINT?: string;
  /** The 站长's name@linux.do and its Mailu token. Without both no 私信 is written or sent. */
  MAIL_FROM?: string;
  MAIL_TOKEN?: string;
  /** Comma-separated LINUX DO user ids that may open /admin. */
  ADMIN_IDS?: string;
};
type Vars = { sql: postgres.Sql; uid: number | null; token: Token | null; /** The device this cookie belongs to. */ device: string | null };
type C = Context<{ Bindings: Env; Variables: Vars }>;

const CONNECT = {
  authorize: 'https://connect.linux.do/oauth2/authorize',
  token: 'https://connect.linux.do/oauth2/token',
  user: 'https://connect.linux.do/api/user',
};
const SESSION_COOKIE = '__Host-drip';
const STATE_COOKIE = '__Host-drip-state';
/** Outlives a logout: two accounts in one browser are one person to 随机立减. */
const BROWSER_COOKIE = '__Host-drip-browser';

export const app = new Hono<{ Bindings: Env; Variables: Vars }>();

/** The Site's few connections, for everybody. A transaction holds one of them, so inside it only `tx` may be asked: with all
    of them waiting for another one, nobody would ever get it. */
const db = (env: Env) => env.SQL!;
const memo = (c: C) => c.env.MEMO!;

const FROM = 'x-drip-from';
const seenAs = (c: C): Seen => {
  // From Cloudflare, by way of the Worker at the end of this file.
  let cf: { country?: string; city?: string } = {};
  try { cf = JSON.parse(decodeURI(c.req.header(FROM) ?? '%7B%7D')); } catch {}
  return { ...describe(c.req.header('User-Agent') ?? ''), country: cf?.country ?? null, city: cf?.city ?? null };
};
const withDb = async (c: C, next: () => Promise<void>) => {
  c.set('sql', db(c.env));
  await next();
};
const opener = (env: Env) => (sealed: string) => openSecret(env.SESSION_SECRET, sealed);

// ---------- for other sites' servers: no cookies, no Origin; their key or signature is the check ----------
// lafish 三方积分, protocol 1. A crash answers without `result`, which the caller takes as "unknown" and queries.
app.use('/api/hb/*', withDb);
for (const [path, f] of [
  ['balance', (s: postgres.Sql, k: string) => pointsBalance(s, k)], ['transfer', pointsTransfer], ['query', pointsQuery],
] as const) {
  app.post(`/api/hb/${path}`, async (c) => {
    const key = /^Bearer (\S{1,200})$/.exec(c.req.header('Authorization') ?? '')?.[1] ?? '';
    return c.json(await f(c.get('sql'), key, await c.req.json().catch(() => null)));
  });
}

// epay, the same shape as LINUX DO Credit's.
app.use('/epay/*', withDb);
async function epayParams(c: C): Promise<Record<string, string>> {
  const out: Record<string, string> = { ...c.req.query() };
  if (c.req.method === 'POST') {
    const json = (c.req.header('Content-Type') ?? '').includes('json');
    const b = json ? await c.req.json().catch(() => ({})) : await c.req.parseBody().catch(() => ({}));
    for (const [k, v] of Object.entries(b ?? {})) if (typeof v === 'string' || typeof v === 'number') out[k] = String(v);
  }
  return out;
}
for (const path of ['/epay/pay/submit.php', '/epay/submit.php']) {
  app.on(['GET', 'POST'], path, async (c) => {
    const r = await submitOrder(c.get('sql'), opener(c.env), await epayParams(c), c.env.APP_ORIGIN);
    if (!r.ok) return isPage(c) ? oops(c, 400, 'pay', { detail: r.msg }) : c.json({ error_msg: r.msg, data: null }, 400);
    return c.redirect(`${c.env.APP_ORIGIN}/pay/${r.id}`, 303);
  });
}
const beijing = (d: Date | null) => (d ? new Date(+new Date(d) + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ') : '');
app.get('/epay/api.php', async (c) => {
  const q = await epayParams(c);
  const sql = c.get('sql');
  const pid = await appOf(sql, opener(c.env), q.pid ?? '', q.key ?? '');
  if (!pid) return c.json({ code: -1, msg: 'pid 或 key 不对' }, 401);
  const [o] = await sql`select * from pay_orders where pid = ${pid} and (out_trade_no = ${q.out_trade_no ?? ''} or id = ${q.trade_no ?? ''}) limit 1`;
  if (!o) return c.json({ code: -1, msg: '订单不存在' }, 404);
  // Paid in LDC: whether it still stands is known at Credit.
  let stands = o.status === 'paid' && !(o.dispute_at && !o.dispute_end);
  if (stands && o.via === 'ldc') {
    const [l] = await sql`select l.id, l.pid, m.secret_enc from pay_legs l join pay_apps a on a.pid = ${pid} join user_merchants m on m.user_id = a.owner_id and m.pid = l.pid where l.order_id = ${o.id} and l.status = 'done'`;
    if (l && (await queryOrder(l.pid, await opener(c.env)(l.secret_enc), l.id)).state === 'unpaid') stands = false;
  }
  return c.json({
    code: 1, msg: '查询订单号成功！', trade_no: o.id, out_trade_no: o.out_trade_no, type: o.type, pid,
    addtime: beijing(o.created_at), endtime: beijing(o.paid_at), name: o.name, money: formatAmount(o.amount), // As at Credit: 0 while the buyer disputes it.
    status: stands ? 1 : 0,
  });
});
app.post('/epay/api.php', async (c) => {
  const q = await epayParams(c);
  const sql = c.get('sql');
  const pid = await appOf(sql, opener(c.env), q.pid ?? '', q.key ?? '');
  if (!pid) return c.json({ code: -1, msg: 'pid 或 key 不对' }, 401);
  // Either number will do; Credit takes only trade_no.
  const [o] = await sql`select id, via from pay_orders where pid = ${pid} and (id = ${q.trade_no ?? ''} or (${q.trade_no ?? ''} = '' and out_trade_no = ${q.out_trade_no ?? ''}))`;
  if (o?.via === 'ldc') {
    const l = await refundLdc(sql, opener(c.env), pid, o.id, parseAmount(q.money ?? ''));
    if (l === 'ok') return c.json({ code: 1, msg: '退款成功' });
    return c.json({ code: -1, msg: typeof l === 'object' ? `Credit 没退：${l.msg}` : { missing: '订单不存在或没付过', amount: '只能全额退款，money 要等于原数量', key: '收这笔的 Credit 应用已经换掉或删了，去 Credit 那边退' }[l] }, 400);
  }
  const r = await refundOrder(sql, pid, o?.id ?? '', parseAmount(q.money ?? ''));
  if (r === 'ok') return c.json({ code: 1, msg: '退款成功' });
  return c.json({ code: -1, msg: { missing: '订单不存在或没付过', amount: '只能全额退款，money 要等于原数量', balance: '你的雨额不够退' }[r] }, r === 'missing' ? 404 : 400);
});

/** For the page that says we are down, to know when to come back. Asked once in 20 s, however many wait. */
let up = { at: 0, ok: false };
app.get('/api/up', async (c) => {
  if (Date.now() - up.at > 10_000) {
    up = { at: Date.now(), ok: up.ok };
    const ok = await Promise.race([db(c.env)`select 1`.then(() => true, (e) => { c.env.LINES?.failed(e); return false; }), new Promise<boolean>((r) => setTimeout(() => r(false), 6000))]);
    up = { at: Date.now(), ok };
  }
  const l = c.env.LINES;
  return c.json({ ok: up.ok, line: l?.spare ? 'spare' : 'main', until: l?.spare?.until ?? undefined, spare: l?.spareOk ?? undefined }, up.ok ? 200 : 503, { 'Cache-Control': 'no-store' });
});

// Pages from the afternoon of 2026-12-25 ask this over and over until they are refused. No database for them.
app.use('/api/contests/:code', async (c, next) => { if (c.req.query('brief') === '1') return c.json({ error: 'reload' }, 410); await next(); });

// The judge machines (contest.ts): their own key is the check.
app.use('/api/judge/*', withDb);
const bearerOf = (c: C) => /^Bearer (\S{1,200})$/.exec(c.req.header('Authorization') ?? '')?.[1] ?? '';
const needJudge = async (c: C) => {
  // Told the database every 50 s at most that it is here; removing one drops it (`touched`).
  const key = bearerOf(c), id = await memo(c).get(`judge:${key}`, 50_000, () => judgeOf(c.get('sql'), key));
  if (!id) throw new HttpError(401, 'judge');
  return id;
};
/** All of them listen in one room, which only ever says that there is something to do. */
const JUDGES = 'judges';
const callJudges = (env: Env) => env.ROOM.get(env.ROOM.idFromName(JUDGES)).publish({ work: true }).catch(() => {});
app.post('/api/judge/hello', async (c) => {
  const b = (await body(c)) as { key?: unknown; name?: unknown };
  if (typeof b.key !== 'string' || !/^[0-9a-f]{64}$/.test(b.key)) throw new HttpError(400, 'bad_input');
  return c.json(await hello(c.get('sql'), b.key, (typeof b.name === 'string' && [...b.name.trim()].slice(0, 40).join('')) || '判题机'));
});
/** Only whether it may: the Worker outside then opens the line itself, or it would run through here all day. */
app.get('/api/judge/live', async (c) => {
  await needJudge(c);
  return c.body(null, 204);
});
/** How many entries came in, and until when there is surely none waiting. */
let entered = 0, idle = 0;
app.post('/api/judge/next', async (c) => {
  // Version 1 wants the tests every time; 2 fetches them once a contest. They are passed on as text, never parsed here.
  const id = await needJudge(c), v2 = ((await body(c)) as { v?: unknown }).v === 2, before = entered, none = idle > Date.now();
  const e = none ? null : await nextEntry(c.get('sql'), id, !v2);
  // Every entry comes through here, so there is nothing until one does; an abandoned one is looked for now and then.
  if (!e) { if (!none && before === entered) idle = Date.now() + 100_000; return c.body(null, 204); }
  const { tests, ...rest } = e;
  return c.body(`${JSON.stringify(rest).slice(0, -1)}${tests === null ? '' : `,"tests":${tests}`}}`, 200, { 'Content-Type': 'application/json' });
});
app.get('/api/judge/tests/:id{[0-9a-f-]{36}}', async (c) => {
  await needJudge(c);
  const tests = await testsOf(c.get('sql'), c.req.param('id'));
  if (tests === null) throw new HttpError(404, 'missing');
  return c.body(tests, 200, { 'Content-Type': 'application/json' });
});
app.post('/api/judge/done', async (c) => {
  const id = await needJudge(c), sql = c.get('sql');
  const r = await entryDone(sql, id, await body(c));
  if (r) {
    const paid = r.over ? await settleContests(sql, r.code) : [];
    if (paid.length) memo(c).drop('pkt:');
    c.executionCtx.waitUntil(tellBoard(c, r.code, paid.length > 0));
  }
  return c.json({ ok: !!r });
});

// The machine's side of 游戏 (game.ts). Between the two of them a game goes over its Table.
type Ticket = { id: string; seat: number; name: string; exp: number };
const ticketKey = (env: Env) => `${env.SESSION_SECRET}:table`;
const ticket = (env: Env, id: string, seat: number, name: string, seconds: number) => sign(ticketKey(env), { id, seat, name, exp: Math.floor(Date.now() / 1000) + seconds } satisfies Ticket);
const UUID = /^[0-9a-f-]{36}$/;
/** What judge machines should run now: it is built with the site, tools/judge-version.ts. */
const newest = (c: C) => memo(c).get('newest', 600_000, async () => (await (await c.env.ASSETS.fetch('https://assets/judge/version.json')).json()) as Newest);
app.post('/api/judge/games', async (c) => {
  const id = await needJudge(c), sql = c.get('sql'), b = (await body(c)) as { running?: unknown; room?: unknown; wrong?: unknown };
  const running = Array.isArray(b.running) ? b.running.filter((x): x is string => typeof x === 'string' && UUID.test(x)).slice(0, 20) : [], room = Math.min(20, Math.max(0, Math.floor(Number(b.room)) || 0));
  const r = await claimGames(sql, id, running, room), want = await heardVersion(sql, id, (b as { about?: unknown }).about, await newest(c));
  for (const [g, text] of Object.entries((b.wrong ?? {}) as object).slice(0, 20)) if (running.includes(g) && typeof text === 'string') await sql`update games set wrong = ${text.replaceAll('\0', '').slice(0, 1000)} where packet_id = ${g} and judge_id = ${id}`;
  for (const g of r.games) memo(c).drop(`game:${g.code}`);
  return c.json({ want, stop: r.stop, games: await Promise.all(r.games.map(async (g) => ({ ...g, ticket: await ticket(c.env, g.id, 0, '', Math.max(0, (g.until - Date.now()) / 1000) + 3600) }))) });
});
app.post('/api/judge/pay', async (c) => {
  const judge = await needJudge(c), b = (await body(c)) as { id?: unknown; pays?: unknown };
  const n = (v: unknown) => Number.isSafeInteger(v) && (v as number) > 0 && (v as number) <= 1e9;
  if (typeof b.id !== 'string' || !UUID.test(b.id) || !Array.isArray(b.pays) || b.pays.length > 200 || !b.pays.every((x) => n(x?.n) && n(x?.seat) && n(x?.amount))) throw new HttpError(400, 'bad_input');
  const r = await payGame(c.get('sql'), judge, b.id, b.pays);
  if (!r) throw new HttpError(404, 'missing');
  if (r.paid.length) memo(c).drop(`pkt:${r.code}`, `game:${r.code}`, 'sq:');
  return c.json({ paid: r.paid, left: r.left });
});
app.post('/api/judge/over', async (c) => {
  const judge = await needJudge(c), b = (await body(c)) as { id?: unknown; why?: unknown; detail?: unknown }, s = (v: unknown) => (typeof v === 'string' && v ? v.replaceAll('\0', '') : null);
  if (typeof b.id !== 'string' || !UUID.test(b.id)) throw new HttpError(400, 'bad_input');
  const code = await endGame(c.get('sql'), b.id, judge, s(b.why), s(b.detail));
  if (code) { memo(c).drop(`pkt:${code}`, `game:${code}`, 'sq:'); c.executionCtx.waitUntil(c.env.ROOM.get(c.env.ROOM.idFromName(code)).publish({ over: true }).catch(() => {})); }
  return c.json({ ok: !!code });
});

/** The new ranking to everybody who looks, so that none of them has to come and ask. */
async function tellBoard(c: C, code: string, over: boolean) {
  memo(c).drop(`con:${code}`);
  try {
    const x = await contestOf(c, code);
    if (x) await c.env.ROOM.get(c.env.ROOM.idFromName(code)).publish({ board: shownOf(x), ...(over ? { over: true } : {}) });
  } catch (e) { console.error('board', e); }
}

app.use('/api/*', async (c, next) => {
  // A program with a 个人令牌: that alone says who it is, the cookie is not looked at.
  const bearer = c.req.header('Authorization');
  // Writes must otherwise come from our own pages.
  if (bearer === undefined && c.req.method !== 'GET' && c.req.header('Origin') !== c.env.APP_ORIGIN) {
    return c.json({ error: 'bad_origin' }, 403);
  }
  if (/%00/.test(c.req.url)) return c.json({ error: 'bad_input' }, 400);
  if (bearer !== undefined && !allowed(c.req.method, c.req.path)) return c.json({ error: 'token_scope' }, 403);
  const cookie = bearer === undefined ? getCookie(c, SESSION_COOKIE) : undefined;
  const s = await verify<Session>(c.env.SESSION_SECRET, cookie);
  c.set('uid', null);
  c.set('token', null);
  c.set('device', null);
  const sql = db(c.env);
  c.set('sql', sql);
  const drop = touched(c.req.method, c.req.path);
  let refused = false;
  try {
    if (bearer !== undefined) {
      const token = await readToken(sql, /^Bearer (\S{1,200})$/.exec(bearer)?.[1] ?? '');
      if (!token) return c.json({ error: 'token_invalid' }, 401);
      c.set('token', token); c.set('uid', token.userId);
    } else if (s && s.uid) {
      const d = await memo(c).get(`dev:${s.uid}:${cookie}`, 60_000, () => deviceOf(sql, s, cookie!, () => seenAs(c)));
      if (d) { c.set('uid', s.uid); c.set('device', d.id); }
      if (d?.stale) { d.stale = false; c.executionCtx.waitUntil(touchDevice(sql, d.id, seenAs(c)).catch((e) => console.error('touch', e))); }
    }
    await next();
    // Turned down, so nothing has changed. A popular 红包 turns down thousands, and they must not make everybody read anew.
    refused = c.res.status >= 400 && c.res.status < 500;
  } finally {
    // Also when it failed: some of it may have happened.
    if (drop.length && !refused) memo(c).drop(...drop);
  }
});

const needUser = (c: C) => {
  const uid = c.get('uid');
  if (!uid) throw new HttpError(401, 'login');
  return uid;
};
/** The browser itself came here, not a program or a script on a page: somebody will look at the answer. */
const isPage = (c: C) => (c.req.header('Accept') ?? '').includes('text/html') && c.req.header('Authorization') === undefined;
/** The app, told what went wrong (web/src/lib/oops.ts). It is a plain file, so it works even when the database does not. */
async function oops(c: C, status: number, kind: string, more: { detail?: string; back?: string; until?: string | null } = {}) {
  const page = await c.env.ASSETS.fetch(new URL('/', c.req.url));
  const out = new HTMLRewriter()
    .on('head', { element: (el) => { el.append(`<meta name="drip-oops" content="${esc(JSON.stringify({ kind, ...more }))}">`, { html: true }); } })
    .transform(page);
  const headers = new Headers(out.headers);
  headers.set('Cache-Control', 'no-store'); headers.delete('ETag');
  return new Response(out.body, { status, headers });
}
/** The JSON object sent, {} for anything else. Postgres cannot store a NUL, so one anywhere is refused here. */
async function body(c: C): Promise<object> {
  return parseBody(await c.req.text());
}
function parseBody(raw: string): object {
  // Not a \u0000 that is itself text, as in somebody's program.
  if (/(?<!\\)(?:\\\\)*\\u0000|\0/i.test(raw)) throw new HttpError(400, 'bad_input');
  try { const b = JSON.parse(raw); return b && typeof b === 'object' && !Array.isArray(b) ? b : {}; } catch { return {}; }
}
class HttpError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 502, public code: string) { super(code); }
}
app.onError((e, c) => {
  if (e instanceof HttpError) return isPage(c) ? oops(c, e.status, e.status === 502 ? 'connect' : 'page') : c.json({ error: e.code }, e.status);
  console.error(c.req.method, new URL(c.req.url).pathname, e instanceof Error ? `${e.name}: ${e.message}\n${e.stack}` : e);
  const down = downOf(e);
  c.env.LINES?.failed(e);
  if (down) {
    c.header('Retry-After', String(down.until ? Math.max(60, Math.ceil((+new Date(down.until) - Date.now()) / 1000)) : 60));
    return isPage(c) ? oops(c, 503, 'down', down) : c.json({ error: 'down', ...down }, 503);
  }
  return isPage(c) ? oops(c, 500, 'server', { detail: c.req.header('cf-ray') }) : c.json({ error: 'server' }, 500);
});
app.notFound((c) => (isPage(c) ? oops(c, 404, 'page') : c.json({ error: 'not_found' }, 404)));

// ---------- login with LINUX DO Connect ----------
app.get('/api/auth/login', async (c) => {
  const state = crypto.randomUUID();
  setCookie(c, STATE_COOKIE, await sign(c.env.SESSION_SECRET, { state, back: safeBack(c.req.query('back')), exp: Date.now() / 1000 + 600 }), {
    path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: 600,
  });
  const u = new URL(CONNECT.authorize);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', c.env.LD_CLIENT_ID);
  u.searchParams.set('redirect_uri', `${c.env.APP_ORIGIN}/api/auth/callback`);
  if (!c.req.query('plain')) u.searchParams.set('scope', 'profile email');
  u.searchParams.set('state', state);
  return c.redirect(u.toString());
});

app.get('/api/auth/callback', async (c) => {
  const saved = await verify<{ state: string; back: string; exp: number }>(c.env.SESSION_SECRET, getCookie(c, STATE_COOKIE));
  deleteCookie(c, STATE_COOKIE, { path: '/', secure: true });
  const code = c.req.query('code');
  // Connect would not give the mail address: log in without it.
  if (saved && c.req.query('error') === 'invalid_scope') return c.redirect(`/api/auth/login?plain=1&back=${encodeURIComponent(saved.back)}`);
  const back = saved?.back;
  if (c.req.query('error') === 'access_denied') return oops(c, 401, 'cancel', { back });
  if (!saved || !code || c.req.query('state') !== saved.state) return oops(c, 400, 'login', { back });

  const tok = await fetch(CONNECT.token, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      Authorization: `Basic ${btoa(`${c.env.LD_CLIENT_ID}:${c.env.LD_CLIENT_SECRET}`)}`,
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: `${c.env.APP_ORIGIN}/api/auth/callback` }),
  });
  if (!tok.ok) {
    console.error('connect token', tok.status, (await tok.text()).slice(0, 300));
    return oops(c, 502, 'connect', { back });
  }
  const { access_token } = (await tok.json()) as { access_token?: string };
  const prof = await fetch(CONNECT.user, { headers: { Authorization: `Bearer ${access_token}`, Accept: 'application/json' } });
  if (!prof.ok) {
    console.error('connect user', prof.status, (await prof.text()).slice(0, 300));
    return oops(c, 502, 'connect', { back });
  }
  const p = (await prof.json()) as any;
  const id = Number(p.id);
  if (!Number.isSafeInteger(id) || id <= 0 || p.active !== true || typeof p.username !== 'string') {
    return oops(c, 403, 'inactive');
  }
  await upsertUser(c.get('sql'), {
    id,
    username: String(p.username).slice(0, 100),
    name: typeof p.name === 'string' ? p.name.slice(0, 100) : null,
    avatar: typeof p.avatar_url === 'string' ? p.avatar_url : null,
    trust_level: Number.isInteger(p.trust_level) ? p.trust_level : 0,
  });
  // Only the relay address, which turns mail into a 私信. A real one is not kept.
  if (typeof p.email === 'string' && RELAY.test(p.email)) {
    await c.get('sql')`update users set mail_enc = ${await sealSecret(c.env.SESSION_SECRET, p.email)} where id = ${id}`;
  }
  // Logging in again on the same browser replaces what it had.
  const had = c.get('device');
  if (had) await endDevice(c.get('sql'), c.get('uid')!, had);
  const sid = await openDevice(c.get('sql'), id, seenAs(c));
  setCookie(c, SESSION_COOKIE, await sign(c.env.SESSION_SECRET, { uid: id, sid, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 }), {
    path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: SESSION_DAYS * 86400,
  });
  return c.redirect(saved.back);
});

app.post('/api/auth/logout', async (c) => {
  // The device first: if that fails the page says so, instead of leaving a cookie that still works.
  if (c.get('device')) await endDevice(c.get('sql'), needUser(c), c.get('device')!);
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});
app.get('/api/devices', async (c) => {
  const rows = await devicesOf(c.get('sql'), needUser(c)), here = c.get('device');
  return c.json({ items: rows.map((d) => ({ id: d.id, browser: d.browser, system: d.system, country: d.country, city: d.city, at: d.created_at, seenAt: d.seen_at, online: d.online, on: d.on, ended: d.ended, here: d.id === here })) });
});
/** All others, or with `here` this one too. */
app.post('/api/devices/out', async (c) => {
  const uid = needUser(c), here = ((await body(c)) as { here?: unknown }).here === true;
  await endDevices(c.get('sql'), uid, here ? null : c.get('device'));
  if (here) deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});
/** The pay page and shop owners' page say what browser this is, for 随机立减. */
app.post('/api/devices/mark', async (c) => {
  needUser(c);
  const id = c.get('device'), b = (await body(c)) as { fp?: unknown; hw?: unknown };
  const hash = (v: unknown) => (typeof v === 'string' && /^[0-9a-f]{32}$/.test(v) ? v : null);
  const fp = hash(b.fp), hw = hash(b.hw);
  if (!id || !fp || !hw) throw new HttpError(400, 'bad_input');
  const old = hash(getCookie(c, BROWSER_COOKIE)), browser = old ?? crypto.randomUUID().replaceAll('-', '');
  if (!old) setCookie(c, BROWSER_COOKIE, browser, { path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: 400 * 86400 });
  await markDevice(c.get('sql'), id, { browser, fp, hw, net: netOf(c.env.SESSION_SECRET, c.req.header('CF-Connecting-IP') ?? '') });
  return c.json({ ok: true });
});
app.delete('/api/devices/:id', async (c) => {
  if (!(await endDevice(c.get('sql'), needUser(c), c.req.param('id')))) throw new HttpError(404, 'missing');
  return c.json({ ok: true });
});

// ---------- me & wallet ----------
app.get('/api/me', async (c) => {
  const uid = c.get('uid');
  if (!uid) return c.json({ user: null });
  const sql = c.get('sql');
  const [u] = await sql`
    select u.id, u.username, u.name, u.avatar, u.banned_at is not null as banned, u.ban_reason, w.balance, w.owed, u.letters, u.mail_enc is not null as reachable
    from users u join wallets w on w.user_id = u.id where u.id = ${uid}`;
  if (!u) return c.json({ user: null });
  const banned = u.banned ? { reason: u.ban_reason ?? '' } : null;
  const token = c.get('token');
  if (token) {
    const frozen = Math.min(Number(u.balance), await heldFor(sql, uid));
    return c.json({
      user: { id: Number(u.id), username: u.username, name: u.name, avatar: u.avatar },
      balance: formatAmount(u.balance), held: frozen ? formatAmount(frozen) : null, owed: Number(u.owed) ? formatAmount(u.owed) : null, banned,
      token: { name: token.name, send: token.dailyLimit !== null, limit: token.dailyLimit === null ? null : formatAmount(token.dailyLimit), sentToday: formatAmount(await sentToday(sql, token.id)) },
    });
  }
  const cases = await traceDisputes(sql);
  const notices = await noticesFor(sql, uid, cases);
  const claims = await sql`
    select o.id, o.pid, o.name, o.amount, o.out_trade_no, o.dispute_at, o.dispute_reason, a.name as app, b.username as buyer
    from pay_orders o join pay_apps a on a.pid = o.pid join users b on b.id = o.payer_id
    where a.owner_id = ${uid} and o.dispute_at is not null and o.dispute_end is null order by o.dispute_at limit 20`;
  const held = Math.min(Number(u.balance), notices.length || claims.length ? await heldFor(sql, uid, {}, cases) : 0);
  const admin = isAdmin(c.env, uid);
  const [d] = admin ? await sql`select count(*)::int as n from credit_orders where dir = 'in' and status = 'disputed' and disputed_at > now() - interval '7 days'` : [{ n: 0 }];
  return c.json({
    held: held ? formatAmount(held) : null, disputes: d.n,
    claims: claims.map((o) => ({ id: o.id, pid: o.pid, no: o.out_trade_no, name: o.name, app: o.app, buyer: o.buyer, amount: formatAmount(o.amount), reason: o.dispute_reason, due: new Date(+new Date(o.dispute_at) + DISPUTE_DAYS * 86400_000) })),
    notices: notices.map((n) => ({ ...n, held: n.held ? formatAmount(n.held) : null, orders: n.orders.map((o) => ({ ...o, amount: formatAmount(o.amount) })) })),
    user: { id: Number(u.id), username: u.username, name: u.name, avatar: u.avatar },
    balance: formatAmount(u.balance),
    owed: Number(u.owed) ? formatAmount(u.owed) : null, banned,
    // null: not set up on this site, or this is the 站长, who cannot be written to from their own account.
    letters: !c.env.MAIL_FROM || !c.env.MAIL_TOKEN || admin ? null : !u.reachable ? 'relogin' : u.letters ? 'on' : 'off',
    canMint: c.env.ALLOW_MINT === '1',
    isAdmin: admin,
  });
});

// 我发的 and 我抢的, 30 at a time; `after` is the code of the last one shown.
app.get('/api/mine', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const after = c.req.query('after') ?? null;
  const got = c.req.query('kind') === 'got';
  const rows = got
    ? await sql`
      select ${listCols(sql)}, p.refunded_at is not null or p.expires_at <= now() as over, s.amount, s.taken_at as at
      from shares s join packets p on p.id = s.packet_id join users u on u.id = p.sender_id
      where s.taker_id = ${uid} and (${after}::text is null or (s.taken_at, s.packet_id) <
        (select x.taken_at, x.packet_id from shares x join packets y on y.id = x.packet_id where y.code = ${after} and x.taker_id = ${uid}))
      order by s.taken_at desc, s.packet_id desc limit 31`
    : await sql`
      select ${listCols(sql)}, p.refunded_at is not null or p.expires_at <= now() as over, null::bigint as amount, p.created_at as at
      from packets p join users u on u.id = p.sender_id
      where p.sender_id = ${uid} and (${after}::text is null or (p.created_at, p.id) < (select created_at, id from packets where code = ${after} and sender_id = ${uid}))
      order by p.created_at desc, p.id desc limit 31`;
  // What it all comes to, with the first page. Of a 红包 that ended, only what was taken was given.
  const [sum] = after ? [] : got
    ? await sql`select count(*)::int as n, coalesce(sum(s.amount) filter (where p.currency = 'drip'), 0)::bigint as drip, coalesce(sum(s.amount) filter (where p.currency = 'ldc'), 0)::bigint as ldc
        from shares s join packets p on p.id = s.packet_id where s.taker_id = ${uid}`
    : await sql`select count(distinct p.id)::int as n, coalesce(sum(s.amount) filter (where p.currency = 'drip'), 0)::bigint as drip, coalesce(sum(s.amount) filter (where p.currency = 'ldc'), 0)::bigint as ldc
        from packets p left join shares s on s.packet_id = p.id and s.taker_id is not null where p.sender_id = ${uid}`;
  return c.json({ sum: sum ? { n: sum.n, drip: formatAmount(sum.drip), ldc: formatAmount(sum.ldc) } : undefined, items: rows.slice(0, 30).map((r) => ({ ...listItem(r), over: r.over, amount: r.amount === null ? null : formatAmount(r.amount), at: r.at })), more: rows.length > 30 });
});

app.get('/api/wallet/ledger', async (c) => {
  const uid = needUser(c);
  const q = c.req.query('before');
  const before = q && /^\d{1,15}$/.test(q) ? q : null;
  const rows = await c.get('sql')`
    select l.id, l.delta, l.balance_after, l.kind, l.ref, l.created_at, p.title, p.code,
      t.remark, (select id from pay_orders where transfer_id = t.id) as order_id, (select username from users where id = case when l.delta < 0 then t.to_id else t.from_id end) as peer
    from ledger l left join packets p on p.id::text = l.ref left join transfers t on t.id = l.ref
    where l.user_id = ${uid} and (${before}::bigint is null or l.id < ${before}::bigint) order by l.id desc limit 51`;
  return c.json({
    more: rows.length > 50,
    items: rows.slice(0, 50).map((r) => ({
      id: Number(r.id), delta: formatAmount(r.delta), after: formatAmount(r.balance_after),
      kind: r.kind, at: r.created_at, title: r.title, code: r.code, order: r.kind === 'transfer_out' ? r.order_id : null,
      note: r.kind === 'adjust' ? r.ref : r.peer ? `@${r.peer}${r.remark ? `（${r.remark}）` : ''}` : null,
    })),
  });
});

app.post('/api/dev/mint', async (c) => {
  if (c.env.ALLOW_MINT !== '1') throw new HttpError(404, 'not_found');
  const uid = needUser(c);
  await mint(c.get('sql'), uid, 100_00);
  return c.json({ balance: formatAmount(await balanceOf(c.get('sql'), uid)) });
});

app.post('/api/letters', async (c) => {
  const uid = needUser(c);
  const on = ((await body(c)) as { on?: unknown }).on;
  if (typeof on !== 'boolean') throw new HttpError(400, 'bad_input');
  await c.get('sql')`update users set letters = ${on} where id = ${uid}`;
  return c.json({ ok: true });
});

// ---------- 转入 / 转出 with LINUX DO Credit ----------
const secretOf = (env: Env, m: Merchant) => openSecret(env.SESSION_SECRET, m.secretEnc!);

app.get('/api/credit', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const [m, used, held, orders] = await Promise.all([getMerchant(sql), withdrawnToday(sql), heldFor(sql, uid), sql`
    select id, dir, gross, net, status, note, created_at from credit_orders
    where user_id = ${uid} and (dir = 'out' or status = 'done' or created_at > now() - interval '30 minutes')
    order by created_at desc limit 10`]);
  return c.json({
    depositOn: m.depositOn, withdrawOn: m.withdrawOn, feeIn: m.feeIn, feeOut: m.feeOut, min: formatAmount(m.minAmount),
    held: held ? formatAmount(held) : null, dailyOut: formatAmount(m.dailyOut), leftToday: formatAmount(Math.max(0, m.dailyOut - used)),
    orders: orders.map((o) => ({ id: o.id, dir: o.dir, gross: formatAmount(o.gross), net: formatAmount(o.net), status: o.status, note: o.note, at: o.created_at })),
  });
});

app.post('/api/credit/deposit', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as { amount?: unknown };
  const gross = typeof b.amount === 'string' ? parseAmount(b.amount) : null;
  const m = await getMerchant(c.get('sql'));
  if (!m.depositOn) throw new HttpError(409, 'off');
  if (!gross || gross < m.minAmount || gross - feeOf(gross, m.feeIn) < 1) throw new HttpError(400, 'min');
  const d = await createDeposit(c.get('sql'), m, await secretOf(c.env, m), uid, gross, c.env.APP_ORIGIN);
  if (!d) throw new HttpError(409, 'unpaid');
  return c.json(d);
});

/** Back from Credit's cashier: ask Credit ourselves instead of waiting for the callback. */
app.post('/api/credit/check/:id', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const id = c.req.param('id');
  const [o] = await sql`select status, dir from credit_orders where id = ${id} and user_id = ${uid}`;
  if (!o) throw new HttpError(404, 'missing');
  if (o.status === 'pending' && o.dir === 'in') {
    const a = await orderApp(sql, id);
    const q = a ? await queryOrder(a.pid, await opener(c.env)(a.secretEnc), id) : null;
    if (q?.state === 'paid') await settleDeposit(sql, id, q.money, q.tradeNo);
  }
  const [n] = await sql`select status from credit_orders where id = ${id}`;
  return c.json({ status: n.status });
});

/** A 转入 made for an order came in: pay the order and tell the shop. */
async function paidWaiting(env: Env, sql: postgres.Sql, order: string) {
  if ((await payWaiting(sql, order)).length) await sendNotifies(sql, opener(env), { id: order, limit: 1 });
}
/** Credit's async callback. Signed with the app secret; safe to receive any number of times. */
app.get('/api/credit/notify', async (c) => {
  const q = c.req.query();
  const sql = c.get('sql');
  // An order at 收银台, paid to the seller's own app.
  if (q.out_trade_no?.startsWith('drip_c_')) {
    const l = await legOf(sql, q.out_trade_no);
    // Settled and the key forgotten: it has been heard.
    if (l && !l.secretEnc && l.status !== 'dead') return c.text('success');
    if (!l?.secretEnc || q.pid !== l.pid || !epayVerify(q, await opener(c.env)(l.secretEnc))) return c.text('bad sign', 400);
    const paid = parseAmount(q.money ?? '');
    if (q.trade_status !== 'TRADE_SUCCESS' || !paid || paid !== l.amount) return c.text('ignored', 400);
    const how = await settleLeg(sql, q.out_trade_no, paid, q.trade_no ?? '');
    c.executionCtx.waitUntil((how === 'done' ? sendNotifies(sql, opener(c.env), { id: l.order, limit: 1 }) : askLegs(sql, opener(c.env), { order: l.order, limit: 2 })).catch((e) => console.error('leg', e)));
    return c.text('success');
  }
  const a = await orderApp(sql, q.out_trade_no ?? '');
  if (!a || q.pid !== a.pid || !epayVerify(q, await opener(c.env)(a.secretEnc))) return c.text('bad sign', 400);
  const paid = parseAmount(q.money ?? '');
  if (q.trade_status !== 'TRADE_SUCCESS' || !paid || !q.out_trade_no) return c.text('ignored', 400);
  if (!(await settleDeposit(sql, q.out_trade_no, paid, q.trade_no ?? ''))) {
    const [o] = await sql`select status from credit_orders where id = ${q.out_trade_no} and dir = 'in' and gross = ${paid}`;
    if (o?.status !== 'done') { console.error('credit notify mismatch', q.out_trade_no, q.money); return c.text('mismatch', 400); }
  }
  const [w] = await sql`select pay_for from credit_orders where id = ${q.out_trade_no} and waiting`;
  if (w) c.executionCtx.waitUntil(paidWaiting(c.env, sql, w.pay_for).catch((e) => console.error('waiting', e)));
  return c.text('success');
});

app.post('/api/credit/withdraw', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const b = (await body(c)) as { amount?: unknown };
  const gross = typeof b.amount === 'string' ? parseAmount(b.amount) : null;
  if (!gross) throw new HttpError(400, 'min');
  const m = await getMerchant(sql);
  if (!m.withdrawOn) throw new HttpError(409, 'off');
  const secret = await secretOf(c.env, m); // before any 💧 moves
  const [u] = await sql`select username from users where id = ${uid}`;
  // Their own 转入 must still stand before anything leaves.
  await watchDeposits(sql, opener(c.env), { userId: uid, limit: 10 });
  const s = await startWithdraw(sql, uid, gross, m.pid!);
  if (!s.ok) throw new HttpError(s.reason === 'min' ? 400 : 409, s.reason);
  const r = await payOut(sql, m.pid!, secret, { id: s.id, userId: uid, username: u.username, gross });
  return c.json({ status: r.status, note: r.note ?? null, net: formatAmount(s.net), balance: formatAmount(await balanceOf(sql, uid)) });
});

// ---------- 黑名单 ----------
app.get('/api/blocks', async (c) => {
  const rows = await blocksOf(c.get('sql'), needUser(c));
  return c.json({ items: rows.map((u) => ({ id: Number(u.id), username: u.username, avatar: u.avatar })) });
});
app.post('/api/blocks', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as { username?: unknown };
  const name = typeof b.username === 'string' ? b.username.trim().replace(/^@/, '') : '';
  if (!name || name.length > 60) throw new HttpError(400, 'bad_input');
  const r = await block(c.get('sql'), uid, name);
  if (r !== 'ok') throw new HttpError(r === 'missing' ? 404 : 409, r);
  return c.json({ ok: true });
});
/** Names while typing, for the 黑名单. Two letters at least; the start of the name. */
app.get('/api/users', async (c) => {
  const uid = needUser(c);
  const q = (c.req.query('q') ?? '').trim().replace(/^@/, '').slice(0, 50);
  if ([...q].length < 2) return c.json({ items: [] });
  const rows = await c.get('sql')`
    select id, username, avatar from users where username ilike ${q.replace(/[\\%_]/g, (m) => '\\' + m) + '%'} and id <> ${uid}
      and not exists (select 1 from blocks where owner_id = ${uid} and user_id = users.id)
    order by length(username), username limit 5`;
  return c.json({ items: rows.map((u) => ({ id: Number(u.id), username: u.username, avatar: u.avatar })) });
});
app.delete('/api/blocks/:id', async (c) => {
  const uid = needUser(c), id = Number(c.req.param('id'));
  if (!Number.isSafeInteger(id)) throw new HttpError(400, 'bad_input');
  await unblock(c.get('sql'), uid, id);
  return c.json({ ok: true });
});

// ---------- 接入: the user's keys and 收款应用 ----------
app.get('/api/connect', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const [keys, apps, tokens, own] = await Promise.all([
    sql`select id, name, tail, daily_limit, created_at, used_at from api_keys where user_id = ${uid} and revoked_at is null order by created_at desc`,
    sql`select a.*, (select count(*)::int from pay_orders where pid = a.pid and status = 'paid') as paid,
          (select coalesce(sum(amount), 0)::bigint from pay_orders where pid = a.pid and status = 'paid' and via = 'drip') as sum,
          (select coalesce(sum(amount), 0)::bigint from pay_orders where pid = a.pid and status = 'paid' and via = 'ldc') as sum_ldc
        from pay_apps a where owner_id = ${uid} and closed_at is null order by created_at desc`,
    sql`select id, name, tail, daily_limit, used_at from tokens where user_id = ${uid} and revoked_at is null order by created_at desc`,
    sql`select 1 from user_merchants where user_id = ${uid}`]);
  return c.json({
    tokens: tokens.map((k) => ({ id: k.id, name: k.name, tail: k.tail, limit: k.daily_limit === null ? null : formatAmount(k.daily_limit), usedAt: k.used_at })),
    keys: keys.map((k) => ({ id: k.id, name: k.name, tail: k.tail, limit: k.daily_limit === null ? null : formatAmount(k.daily_limit), at: k.created_at, usedAt: k.used_at })),
    apps: apps.map((a) => ({ pid: a.pid, name: a.name, homeUrl: a.home_url, notifyUrl: a.notify_url, returnUrl: a.return_url, paid: a.paid, sum: formatAmount(a.sum), ldc: a.ldc, sumLdc: Number(a.sum_ldc) ? formatAmount(a.sum_ldc) : null })),
    merchant: own.length > 0,
  });
});

app.post('/api/keys', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as { name?: unknown; limit?: unknown };
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  const limit = b.limit === null || b.limit === '' ? null : typeof b.limit === 'string' ? parseAmount(b.limit) || undefined : undefined;
  if (!name || [...name].length > 30 || limit === undefined) throw new HttpError(400, 'bad_input');
  const key = await createKey(c.get('sql'), uid, name, limit);
  if (!key) throw new HttpError(409, 'too_many');
  return c.json({ key });
});
/** Change what a 密钥 or 令牌 may move a day. null: a 密钥 has no limit, a 令牌 may not send. */
for (const [path, table] of [['keys', 'api_keys'], ['tokens', 'tokens']] as const) {
  app.post(`/api/${path}/:id`, async (c) => {
    const uid = needUser(c);
    const b = (await body(c)) as { limit?: unknown };
    const limit = b.limit === null ? null : typeof b.limit === 'string' ? parseAmount(b.limit) || undefined : undefined;
    if (limit === undefined) throw new HttpError(400, 'bad_input');
    const sql = c.get('sql');
    const r = await sql`update ${sql(table)} set daily_limit = ${limit}::bigint where id::text = ${c.req.param('id')} and user_id = ${uid} and revoked_at is null returning id`;
    if (!r.length) throw new HttpError(404, 'missing');
    return c.json({ ok: true });
  });
}
app.delete('/api/keys/:id', async (c) => {
  const uid = needUser(c);
  const r = await c.get('sql')`update api_keys set revoked_at = now() where id::text = ${c.req.param('id')} and user_id = ${uid} and revoked_at is null returning id`;
  if (!r.length) throw new HttpError(404, 'missing');
  return c.json({ ok: true });
});

app.post('/api/tokens', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as { name?: unknown; limit?: unknown };
  const name = typeof b.name === 'string' ? b.name.trim() : '';
  // No limit given = it may not send. Sending always has one.
  const limit = b.limit == null ? null : typeof b.limit === 'string' ? parseAmount(b.limit) || undefined : undefined;
  if (!name || [...name].length > 30 || limit === undefined) throw new HttpError(400, 'bad_input');
  const token = await createToken(c.get('sql'), uid, name, limit);
  if (!token) throw new HttpError(409, 'too_many');
  return c.json({ token });
});
app.delete('/api/tokens/:id', async (c) => {
  const uid = needUser(c);
  const r = await c.get('sql')`update tokens set revoked_at = now() where id::text = ${c.req.param('id')} and user_id = ${uid} and revoked_at is null returning id`;
  if (!r.length) throw new HttpError(404, 'missing');
  return c.json({ ok: true });
});

const readApp = (b: any, self: string) => {
  const name = typeof b?.name === 'string' ? b.name.trim() : '';
  const home = readUrl(b?.homeUrl, self), notify = readUrl(b?.notifyUrl, self), back = readUrl(b?.returnUrl, self);
  if (!name || [...name].length > 30 || !home || !notify || !back) throw new HttpError(400, 'bad_input');
  return { name, home, notify, back, ldc: b?.ldc === true };
};
app.post('/api/apps', async (c) => {
  const uid = needUser(c);
  const a = readApp(await c.req.json().catch(() => null), c.env.APP_ORIGIN);
  const pid = newPid(), secret = newSecret();
  const r = await c.get('sql')`
    insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, ldc, secret_enc)
    select ${pid}, ${uid}, ${a.name}, ${a.home}, ${a.notify}, ${a.back}, ${a.ldc}, ${await sealSecret(c.env.SESSION_SECRET, secret)}
    where (select count(*) from pay_apps where owner_id = ${uid} and closed_at is null) < ${MAX_APPS} returning pid`;
  if (!r.length) throw new HttpError(409, 'too_many');
  return c.json({ pid, secret });
});
app.post('/api/apps/:pid', async (c) => {
  const uid = needUser(c);
  const a = readApp(await c.req.json().catch(() => null), c.env.APP_ORIGIN);
  const r = await c.get('sql')`update pay_apps set name = ${a.name}, home_url = ${a.home}, notify_url = ${a.notify}, return_url = ${a.back}, ldc = ${a.ldc}
    where pid = ${c.req.param('pid')} and owner_id = ${uid} and closed_at is null returning pid`;
  if (!r.length) throw new HttpError(404, 'missing');
  return c.json({ ok: true });
});
app.post('/api/apps/:pid/secret', async (c) => {
  const uid = needUser(c);
  const secret = newSecret();
  const r = await c.get('sql')`update pay_apps set secret_enc = ${await sealSecret(c.env.SESSION_SECRET, secret)}
    where pid = ${c.req.param('pid')} and owner_id = ${uid} and closed_at is null returning pid`;
  if (!r.length) throw new HttpError(404, 'missing');
  return c.json({ secret });
});
app.delete('/api/apps/:pid', async (c) => {
  const uid = needUser(c);
  const r = await c.get('sql')`update pay_apps set closed_at = now() where pid = ${c.req.param('pid')} and owner_id = ${uid} and closed_at is null returning pid`;
  if (!r.length) throw new HttpError(404, 'missing');
  return c.json({ ok: true });
});
app.get('/api/apps/:pid/orders', async (c) => {
  const uid = needUser(c);
  const rows = await c.get('sql')`
    select o.*, o.dispute_at is not null and o.dispute_end is null as disputed, u.username from pay_orders o join pay_apps a on a.pid = o.pid left join users u on u.id = o.payer_id
    where o.pid = ${c.req.param('pid')} and a.owner_id = ${uid} and o.status <> 'unpaid' order by o.paid_at desc limit 30`;
  return c.json({ items: rows.map((o) => ({
    id: o.id, no: o.out_trade_no, name: o.name, amount: formatAmount(o.amount), via: o.via, status: o.status, disputed: o.disputed, payer: o.username, at: o.paid_at,
    notified: o.notified_at !== null, note: o.notify_note, retrying: o.notify_next !== null,
  })) });
});
/** The owner gives an order's 💧 back, e.g. after switching the service off because its payer disputed. */
app.post('/api/apps/:pid/refund/:id', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const pid = c.req.param('pid'), id = c.req.param('id');
  const [o] = await sql`select o.amount, o.via from pay_orders o join pay_apps a on a.pid = o.pid where o.id = ${id} and o.pid = ${pid} and a.owner_id = ${uid}`;
  if (!o) throw new HttpError(404, 'missing');
  if (o.via === 'ldc') {
    const l = await refundLdc(sql, opener(c.env), pid, id, Number(o.amount));
    if (l !== 'ok') return c.json({ error: typeof l === 'object' ? 'credit' : l, note: typeof l === 'object' ? l.msg : null }, 409);
    return c.json({ balance: formatAmount(await balanceOf(sql, uid)) });
  }
  const r = await refundOrder(sql, pid, id, Number(o.amount));
  if (r !== 'ok') throw new HttpError(409, r);
  await collectOwed(sql); // it pays the payer's debt at once, which is what unfreezes the seller
  return c.json({ balance: formatAmount(await balanceOf(sql, uid)) });
});
/** The seller answers a dispute with no; paying back is the refund above. */
app.post('/api/claims/:id/refuse', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as { reply?: unknown };
  const reply = typeof b.reply === 'string' ? b.reply.trim() : '';
  if (!reply || [...reply].length > 200) throw new HttpError(400, 'bad_input');
  if (!(await refuseDispute(c.get('sql'), c.req.param('id'), uid, reply))) throw new HttpError(404, 'missing');
  return c.json({ ok: true });
});
app.post('/api/apps/:pid/notify/:id', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const id = c.req.param('id');
  const [o] = await sql`select 1 from pay_orders o join pay_apps a on a.pid = o.pid where o.id = ${id} and o.pid = ${c.req.param('pid')} and a.owner_id = ${uid} and o.status = 'paid'`;
  if (!o) throw new HttpError(404, 'missing');
  await sendNotifies(sql, opener(c.env), { id, limit: 1 });
  const [n] = await sql`select notified_at, notify_note from pay_orders where id = ${id}`;
  return c.json({ ok: n.notify_note === null, note: n.notify_note });
});

// ---------- /pay/:id, where the visitor decides ----------
/** null: nothing is missing, or 转入 would not help. */
async function topUpFor(sql: postgres.Sql, uid: number, amount: number) {
  const [w] = await sql`select balance, owed from wallets where user_id = ${uid}`;
  const free = Math.max(0, Number(w?.balance ?? 0) - await heldFor(sql, uid)), need = amount - free;
  if (need <= 0 || Number(w?.owed ?? 0) > 0) return null;
  const m = await getMerchant(sql);
  if (!m.depositOn) return null;
  return { need, gross: Math.max(m.minAmount, grossFor(need, m.feeIn)), m };
}
/** To Credit, to pay the seller's own app. Nobody has to be logged in for that. */
app.post('/api/pay/:id/ldc', async (c) => {
  const r = await startLdc(c.get('sql'), opener(c.env), c.req.param('id'), c.get('uid'), c.env.APP_ORIGIN);
  if (typeof r === 'string') throw new HttpError(r === 'missing' ? 404 : 409, r);
  return c.json(r);
});
/** To Credit, to change just enough LDC into 💧; the order is paid when it is in. */
app.post('/api/pay/:id/topup', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const id = c.req.param('id');
  const [o] = await sql`select o.amount, o.status, o.expires_at <= now() as expired, a.owner_id from pay_orders o join pay_apps a on a.pid = o.pid where o.id = ${id} and a.closed_at is null`;
  if (!o) throw new HttpError(404, 'missing');
  if (o.status !== 'unpaid') throw new HttpError(409, 'done');
  if (o.expired) throw new HttpError(409, 'expired');
  const top = Number(o.owner_id) === uid ? null : await topUpFor(sql, uid, Number(o.amount));
  // Asked for what the page showed: never send someone to pay another sum.
  const b = (await body(c)) as { gross?: unknown };
  if (!top || b.gross !== formatAmount(top.gross)) throw new HttpError(409, 'changed');
  const d = await startTopUp(sql, top.m, await secretOf(c.env, top.m), uid, id, top.gross, c.env.APP_ORIGIN);
  if (!d) throw new HttpError(409, 'unpaid');
  return c.json(d);
});
/** Back from Credit: ask there ourselves instead of waiting to be told. */
app.post('/api/pay/:id/check', async (c) => {
  const sql = c.get('sql');
  const id = c.req.param('id'), uid = c.get('uid');
  const read = async () => (await sql`select status from pay_orders where id = ${id}`)[0]?.status as string | undefined;
  if ((await read()) === 'unpaid') {
    await askLegs(sql, opener(c.env), { order: id, limit: 2 });
    if (uid) {
      const [d] = await sql`
        update credit_orders set checked_at = now() where id = (select id from credit_orders where pay_for = ${id} and user_id = ${uid} and status = 'pending' and (checked_at is null or checked_at < now() - interval '2 seconds') order by created_at desc limit 1) returning id`;
      const a = d ? await orderApp(sql, d.id) : null;
      const q = a ? await queryOrder(a.pid, await opener(c.env)(a.secretEnc), d.id) : null;
      if (q?.state === 'paid') await settleDeposit(sql, d.id, q.money, q.tradeNo);
      await payWaiting(sql, id);
    }
    if ((await read()) === 'paid') c.executionCtx.waitUntil(sendNotifies(sql, opener(c.env), { id, limit: 1 }).catch((e) => console.error('notify', e)));
  }
  const status = await read();
  if (!status) throw new HttpError(404, 'missing');
  return c.json({ status });
});
app.get('/api/pay/:id', async (c) => {
  const uid = c.get('uid');
  const sql = c.get('sql');
  const id = c.req.param('id');
  const [o] = await sql`
    select o.name, o.amount, o.status, o.via, a.ldc and u.banned_at is null and exists (select 1 from user_merchants m where m.user_id = a.owner_id) as ldc, o.payer_id, o.paid_at, o.dispute_at, o.dispute_reason, o.dispute_end, o.dispute_reply, o.expires_at, o.pid, o.off, o.expires_at <= now() as expired, a.name as app, a.home_url, a.owner_id, a.closed_at, u.username, u.avatar
    from pay_orders o join pay_apps a on a.pid = o.pid join users u on u.id = a.owner_id where o.id = ${id}`;
  if (!o || (o.closed_at && o.status === 'unpaid')) throw new HttpError(404, 'missing');
  const leg = /^drip_c_[0-9a-f]{32}$/.exec(c.req.query('c') ?? '')?.[0] ?? null;
  const back = o.status === 'paid' ? await wayBack(sql, opener(c.env), id, uid, leg) : null;
  const mine = back !== null || (uid !== null && Number(o.payer_id) === uid);
  const open = o.status === 'unpaid' && !o.expired, own = Number(o.owner_id) === uid;
  const top = open && uid && !own ? await topUpFor(sql, uid, Number(o.amount)) : null;
  let promo: string | null = null;
  if (uid && o.status === 'unpaid' && !o.expired) {
    const p = await readPromo(sql);
    const may = p.payer_id && p.today ? await room(sql, p, { pid: o.pid, owner: Number(o.owner_id), amount: Number(o.amount) }, uid, c.get('device')) : null;
    if (may?.ok) promo = formatAmount(may.max);
  }
  return c.json({
    name: o.name, amount: formatAmount(o.amount), app: o.app, site: new URL(o.home_url).host, owner: { username: o.username, avatar: o.avatar },
    status: o.status, expired: o.expired, expiresAt: o.expires_at, mine, /** 随机立减: at most this much, if paid now; and what it was. */ promo, off: mine && Number(o.off) ? formatAmount(o.off) : null, own,
    via: o.via, /** Takes LDC straight to its own Credit app. */ ldc: open && o.ldc, /** What is missing, and the LDC that brings it. */ topUp: top && { need: formatAmount(top.need), gross: formatAmount(top.gross) },
    // Between buyer and seller only.
    dispute: (mine || Number(o.owner_id) === uid) && o.dispute_at
      ? { reason: o.dispute_reason, end: o.dispute_end, reply: o.dispute_reply, due: new Date(+new Date(o.dispute_at) + DISPUTE_DAYS * 86400_000) } : null,
    canDispute: mine && o.via === 'drip' && Number(o.owner_id) !== uid && o.status === 'paid' && (!o.dispute_at || o.dispute_end === 'withdrawn') && Date.now() - +new Date(o.paid_at) < DISPUTE_DAYS * 86400_000,
    back,
  });
});
app.post('/api/pay/:id/dispute', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as { reason?: unknown };
  const reason = typeof b.reason === 'string' ? b.reason.trim() : '';
  if (!reason || [...reason].length > 200) throw new HttpError(400, 'bad_input');
  if (!(await openDispute(c.get('sql'), c.req.param('id'), uid, reason))) throw new HttpError(409, 'closed');
  return c.json({ ok: true });
});
app.delete('/api/pay/:id/dispute', async (c) => {
  const uid = needUser(c);
  if (!(await withdrawDispute(c.get('sql'), c.req.param('id'), uid))) throw new HttpError(409, 'closed');
  return c.json({ ok: true });
});
app.post('/api/pay/:id', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const id = c.req.param('id');
  const r = await payOrder(sql, id, uid, c.get('device'));
  if (r !== 'ok') throw new HttpError(r === 'missing' ? 404 : 409, r);
  // The site hears it now if it can; the cron tries again otherwise.
  c.executionCtx.waitUntil((async () => {
    await sendNotifies(sql, opener(c.env), { id, limit: 1 });
  })().catch((e) => console.error('notify', e)));
  const [{ off }] = await sql`select off from pay_orders where id = ${id}`;
  return c.json({ back: await wayBack(sql, opener(c.env), id, uid), off: Number(off) ? formatAmount(off) : null, balance: formatAmount(await balanceOf(sql, uid)) });
});

// ---------- admin ----------
const isAdmin = (env: Env, uid: number | null) =>
  !!uid && (env.ADMIN_IDS ?? '').split(',').map((s) => Number(s.trim())).includes(uid);
const needAdmin = (c: C) => {
  const uid = needUser(c);
  if (!isAdmin(c.env, uid)) throw new HttpError(403, 'admin');
  return uid;
};

app.get('/api/admin/overview', async (c) => {
  needAdmin(c);
  const [r] = await c.get('sql')`
    select
      (select count(*)::int from users) as users,
      (select count(*)::int from users where seen_at > now() - interval '1 day') as users_today,
      (select coalesce(sum(balance), 0)::bigint from wallets) as in_wallets,
      (select coalesce(sum(s.amount), 0)::bigint from shares s join packets p on p.id = s.packet_id
         where s.taker_id is null and p.refunded_at is null and p.currency = 'drip') as in_packets,
      (select count(*)::int from packets) as packets,
      (select count(*)::int from packets where refunded_at is null and expires_at > now()) as packets_live,
      (select count(*)::int from shares where taken_at > now() - interval '1 day') as grabs_today,
      (select coalesce(sum(delta), 0)::bigint from ledger where kind in ('mint', 'adjust', 'deposit', 'withdraw', 'dispute')) as issued`;
  const keep = await reserve(c.get('sql'));
  return c.json({
    users: r.users, usersToday: r.users_today, packets: r.packets, packetsLive: r.packets_live, grabsToday: r.grabs_today,
    inWallets: formatAmount(r.in_wallets), inPackets: formatAmount(r.in_packets), issued: formatAmount(r.issued),
    keep: Object.fromEntries(Object.entries(keep).map(([k, v]) => [k, formatAmount(v)])),
  });
});

app.get('/api/admin/users', async (c) => {
  needAdmin(c);
  const only = c.req.query('banned') === '1';
  const q = (c.req.query('q') ?? '').trim().slice(0, 50);
  const like = '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
  const rows = await c.get('sql')`
    select u.id, u.username, u.name, u.avatar, u.trust_level, u.seen_at, u.banned_at, u.ban_reason, w.balance, w.owed
    from users u join wallets w on w.user_id = u.id
    where (${q} = '' or u.username ilike ${like} or u.id::text = ${q}) and (not ${only}::boolean or u.banned_at is not null)
    order by u.seen_at desc limit 50`;
  return c.json({ items: rows.map((u) => ({ id: Number(u.id), username: u.username, name: u.name, avatar: u.avatar, trust: u.trust_level, seenAt: u.seen_at, banned: u.banned_at ? { reason: u.ban_reason ?? '' } : null, owed: Number(u.owed) ? formatAmount(u.owed) : null, balance: formatAmount(u.balance) })) });
});

app.post('/api/admin/adjust', async (c) => {
  needAdmin(c);
  const b = (await body(c)) as { userId?: unknown; amount?: unknown; reason?: unknown };
  const raw = typeof b.amount === 'string' ? b.amount.trim() : '';
  const abs = parseAmount(raw.replace(/^[-+]/, ''));
  const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 100) : '';
  const userId = Number(b.userId);
  if (!abs || !reason || !Number.isSafeInteger(userId)) throw new HttpError(400, 'bad_input');
  const bal = await adjust(c.get('sql'), userId, raw.startsWith('-') ? -abs : abs, reason);
  if (bal === null) throw new HttpError(409, 'balance');
  return c.json({ balance: formatAmount(bal) });
});

/** 封禁, or lift it with reason: null. */
app.post('/api/admin/ban', async (c) => {
  const me = needAdmin(c);
  const b = (await body(c)) as { userId?: unknown; reason?: unknown };
  const userId = Number(b.userId);
  const reason = b.reason === null ? null : typeof b.reason === 'string' ? b.reason.trim().slice(0, 100) || undefined : undefined;
  if (reason === undefined || !Number.isSafeInteger(userId) || (reason !== null && (userId === me || isAdmin(c.env, userId)))) throw new HttpError(400, 'bad_input');
  if (!(await ban(c.get('sql'), userId, reason))) throw new HttpError(404, 'missing');
  return c.json({ ok: true });
});

app.get('/api/admin/letters', async (c) => {
  needAdmin(c);
  const sql = c.get('sql');
  const [n] = await sql`select
    (select count(*)::int from letters where status = 'sent' and sent_at > now() - interval '1 day') as used,
    (select count(*)::int from letters where status = 'waiting') as waiting,
    (select count(*)::int from users where mail_enc is not null) as reachable, (select count(*)::int from users) as users`;
  const rows = await sql`select l.id, l.title, l.status, l.note, l.created_at, u.username from letters l join users u on u.id = l.user_id order by l.id desc limit 20`;
  return c.json({
    ready: !!(c.env.MAIL_FROM && c.env.MAIL_TOKEN), daily: DAILY, used: n.used, waiting: n.waiting, reachable: n.reachable, users: n.users,
    items: rows.map((l) => ({ id: Number(l.id), to: l.username, title: l.title, status: l.status, note: l.note, at: l.created_at })),
  });
});

app.get('/api/admin/disputes', async (c) => {
  needAdmin(c);
  const sql = c.get('sql');
  const [cases, rows] = await Promise.all([traceDisputes(sql), sql`
    select o.user_id, u.username, w.owed, sum(o.gross)::bigint as gross, max(o.disputed_at) as at, bool_and(o.released_at is not null) as released
    from credit_orders o join users u on u.id = o.user_id join wallets w on w.user_id = o.user_id
    where o.dir = 'in' and o.status = 'disputed' group by 1, 2, 3 order by at desc limit 50`]);
  const names = await namesOf(sql, [...new Set(cases.flatMap((x) => x.holders.flatMap((h) => h.path)))]);
  return c.json({ items: rows.map((r) => {
    const t = cases.find((x) => x.userId === Number(r.user_id));
    return {
      userId: Number(r.user_id), username: r.username, gross: formatAmount(r.gross), owed: formatAmount(r.owed), at: r.at, released: r.released,
      crumbs: t?.crumbs ? formatAmount(t.crumbs) : null, cut: t?.cut ?? false,
      more: Math.max(0, (t?.holders.length ?? 0) - 20), holders: (t?.holders ?? []).slice(0, 20).map((h) => ({
        username: names.get(h.userId), here: formatAmount(h.here), gone: formatAmount(h.gone), held: h.held ? formatAmount(h.held) : null, path: h.path.map((p) => names.get(p)),
      })),
    };
  }) });
});
/** Let the holders 转出 again, or hold them again. The payer's own debt stays either way. */
app.post('/api/admin/disputes/release', async (c) => {
  needAdmin(c);
  const b = (await body(c)) as { userId?: unknown; release?: unknown };
  const id = Number(b.userId);
  if (!Number.isSafeInteger(id) || typeof b.release !== 'boolean') throw new HttpError(400, 'bad_input');
  await c.get('sql')`update credit_orders set released_at = ${b.release ? new Date().toISOString() : null}::timestamptz where user_id = ${id} and dir = 'in' and status = 'disputed'`;
  return c.json({ ok: true });
});

/** The owner refused this person's disputes at Credit. The LDC stays with us, so everything taken back is returned and unfrozen. */
app.post('/api/admin/disputes/rejected', async (c) => {
  needAdmin(c);
  const id = Number(((await body(c)) as { userId?: unknown }).userId);
  if (!Number.isSafeInteger(id)) throw new HttpError(400, 'bad_input');
  const sql = c.get('sql');
  for (const o of await sql`select id from credit_orders where user_id = ${id} and dir = 'in' and status = 'disputed'`) await giveBack(sql, o.id, true);
  return c.json({ ok: true });
});

app.get('/api/admin/ledger', async (c) => {
  needAdmin(c);
  const rows = await c.get('sql')`
    select l.id, l.delta, l.balance_after, l.kind, l.ref, l.created_at, u.username
    from ledger l join users u on u.id = l.user_id order by l.id desc limit 100`;
  return c.json({ items: rows.map((r) => ({ id: Number(r.id), user: r.username, delta: formatAmount(r.delta), after: formatAmount(r.balance_after), kind: r.kind, ref: r.ref, at: r.created_at })) });
});

// The secret goes in and never comes out: the page only learns whether one is set.
async function merchantView(sql: postgres.Sql, env: Env) {
  const m = await getMerchant(sql);
  const [r] = await sql`select
    exists (select 1 from ledger where kind = 'mint') as minted,
    (select count(*)::int from credit_orders where status = 'pending' and dir = 'out' and created_at > now() - interval '1 day') as pending_out`;
  const stuck = await sql`
    select o.id, o.gross, o.created_at, o.pid, u.username from credit_orders o join users u on u.id = o.user_id
    where o.status = 'pending' and o.dir = 'out' and o.created_at <= now() - interval '1 day' order by o.created_at limit 20`;
  return {
    pid: m.pid ?? '', hasSecret: !!m.secretEnc, feeIn: m.feeIn, feeOut: m.feeOut,
    dailyOut: formatAmount(m.dailyOut), min: formatAmount(m.minAmount), depositOn: m.depositOn, withdrawOn: m.withdrawOn,
    usedToday: formatAmount(await withdrawnToday(sql)), pendingOut: r.pending_out as number,
    /** Credit gave no clear answer for a day: the owner looks there and says how it ended. */
    stuck: stuck.map((o) => ({ id: o.id as string, user: o.username as string, amount: formatAmount(o.gross), at: o.created_at as string, pid: o.pid as string | null })),
    /** Made-up 💧 must never meet real LDC. */
    blocked: env.ALLOW_MINT === '1' ? 'mint_on' : r.minted ? 'minted' : null,
  };
}
/** Never the secrets themselves, only whether there are any. */
async function humanView(sql: postgres.Sql) {
  const [h] = await sql`select to_json(kinds) as kinds, to_jsonb(human) as h from human`;
  return { kinds: h.kinds as Kind[], keys: Object.fromEntries(OUTSIDE.map((k) => [k, { key: h.h[`${k}_key`] ?? null, hasSecret: !!h.h[`${k}_secret`] }])) as Record<Outside, { key: string | null; hasSecret: boolean }> };
}
app.get('/api/admin/human', async (c) => {
  needAdmin(c);
  return c.json(await humanView(c.get('sql')));
});
/** Turn one on or off for senders to pick. Before it goes on the 站长 passes it once, with the keys as stored: with a wrong one nobody could open such a 红包. */
app.post('/api/admin/human', async (c) => {
  needAdmin(c);
  const sql = c.get('sql');
  const b = (await body(c)) as { kind?: unknown; on?: unknown; token?: unknown };
  const kind = KINDS.find((k) => k === b.kind), on = b.on === true;
  if (!kind) throw new HttpError(400, 'bad_input');
  // Already on: the browser sent the same request again after losing the first answer. Its answer is used up by now, and it did pass.
  if (on && !(await humanView(sql)).kinds.includes(kind)) {
    const r = await solved(c, kind, 'test', b.token);
    if (!r.ok) return c.json({ error: 'human', why: r.why }, 403);
  }
  await sql`update human set kinds = case when ${on} then array_append(array_remove(kinds, ${kind}), ${kind}) else array_remove(kinds, ${kind}) end, updated_at = now()`;
  return c.json(await humanView(sql));
});
// ---------- 随机立减 ----------
async function promoView(sql: postgres.Sql, uid: number) {
  const p = await readPromo(sql);
  const [d] = await sql`select count(*)::int as n, coalesce(sum(off), 0)::bigint as spent from pay_orders where off > 0 and paid_at >= ${today(sql)}`;
  const apps = await sql`
    select a.pid, a.name, a.home_url, a.promo, a.owner_id, u.username, u.avatar, u.promo as all from pay_apps a join users u on u.id = a.owner_id
    where a.closed_at is null order by u.promo or a.promo desc, u.username, a.created_at desc limit 200`;
  const recent = await sql`
    select o.id, o.off, o.off_why, o.amount, o.status, o.paid_at, a.name, u.username, s.username as owner from pay_orders o join pay_apps a on a.pid = o.pid join users u on u.id = o.payer_id join users s on s.id = a.owner_id
    where o.off > 0 or o.off_why is not null order by o.paid_at desc limit 30`;
  return {
    on: p.payer_id !== null, mine: Number(p.payer_id) === uid, balance: formatAmount(await balanceOf(sql, uid)), today: p.today, days: p.days,
    minOff: formatAmount(Number(p.min_off)), maxOff: formatAmount(Number(p.max_off)), minOrder: formatAmount(Number(p.min_order)), dayTotal: formatAmount(Number(p.day_total)), shopTotal: formatAmount(Number(p.shop_total)),
    count: d.n, spent: formatAmount(d.spent),
    apps: apps.map((a) => ({ pid: a.pid, name: a.name, site: new URL(a.home_url).host, owner: a.username, avatar: a.avatar, ownerId: Number(a.owner_id), all: a.all, on: a.promo })),
    recent: recent.map((o) => ({ id: o.id, off: Number(o.off) ? formatAmount(o.off) : null, why: o.off_why, amount: formatAmount(o.amount), refunded: o.status === 'refunded', at: o.paid_at, app: o.name, owner: o.owner, buyer: o.username })),
  };
}
app.get('/api/admin/promo', async (c) => c.json(await promoView(c.get('sql'), needAdmin(c))));
app.post('/api/admin/promo', async (c) => {
  const uid = needAdmin(c), sql = c.get('sql');
  const b = (await body(c)) as Record<string, unknown>;
  const cents = (k: string) => (typeof b[k] === 'string' ? parseAmount(b[k] as string) : null);
  const [min, max, order, day, shop] = ['minOff', 'maxOff', 'minOrder', 'dayTotal', 'shopTotal'].map(cents);
  const days = Array.isArray(b.days) ? [...new Set(b.days)] : [];
  if (!min || !max || !order || !day || !shop || min > max || max > 100_00 || !days.length || days.some((d) => !Number.isInteger(d) || (d as number) < 1 || (d as number) > 7)) throw new HttpError(400, 'bad_input');
  // Whoever turns it on pays for it.
  await sql`update promo set payer_id = ${b.on === true ? uid : null}, days = ${pgArray(days as number[])}::int[], min_off = ${min}, max_off = ${max}, min_order = ${order}, day_total = ${day}, shop_total = ${shop}, updated_at = now()`;
  return c.json(await promoView(sql, uid));
});
app.post('/api/admin/promo/app', async (c) => {
  const uid = needAdmin(c), sql = c.get('sql');
  const b = (await body(c)) as { pid?: unknown; owner?: unknown; on?: unknown };
  if (Number.isSafeInteger(b.owner)) await sql`update users set promo = ${b.on === true} where id = ${b.owner as number}`; // all their shops, later ones too
  else if (typeof b.pid === 'string') await sql`update pay_apps set promo = ${b.on === true} where pid = ${b.pid} and closed_at is null`;
  else throw new HttpError(400, 'bad_input');
  return c.json(await promoView(sql, uid));
});

/** Store the keys of one. It goes off until it has been passed again. */
app.post('/api/admin/human/keys', async (c) => {
  needAdmin(c);
  const sql = c.get('sql');
  const b = (await body(c)) as { kind?: unknown; key?: unknown; secret?: unknown };
  const key = typeof b.key === 'string' ? b.key.trim() : '', secret = typeof b.secret === 'string' ? b.secret.trim() : '';
  const kind = OUTSIDE.find((k) => k === b.kind);
  if (!kind || !key || key.length > 100 || secret.length > 400) throw new HttpError(400, 'bad_input');
  const now = await humanView(sql);
  if (!secret && (!now.keys[kind].hasSecret || now.keys[kind].key !== key)) throw new HttpError(400, 'need_secret');
  const enc = secret ? await sealSecret(c.env.SESSION_SECRET, secret) : null;
  const [k, s] = [sql(`${kind}_key`), sql(`${kind}_secret`)];
  await sql`update human set ${k} = ${key}, ${s} = coalesce(${enc}::text, ${s}), kinds = array_remove(kinds, ${kind}), updated_at = now()`;
  return c.json(await humanView(sql));
});

app.get('/api/admin/merchant', async (c) => {
  needAdmin(c);
  return c.json(await merchantView(c.get('sql'), c.env));
});

app.post('/api/admin/merchant', async (c) => {
  needAdmin(c);
  const sql = c.get('sql');
  const b = (await body(c)) as Record<string, unknown>;
  const now = await merchantView(sql, c.env);
  const pid = typeof b.pid === 'string' ? b.pid.trim() : '';
  const secret = typeof b.secret === 'string' ? b.secret.trim() : '';
  const feeIn = Number(b.feeIn), feeOut = Number(b.feeOut);
  const dailyOut = typeof b.dailyOut === 'string' ? parseAmount(b.dailyOut) : null;
  const min = typeof b.min === 'string' ? parseAmount(b.min) : null;
  const okRate = (n: number) => Number.isInteger(n) && n >= 0 && n <= 50;
  if (pid.length > 100 || secret.length > 200 || !okRate(feeIn) || !okRate(feeOut) || dailyOut === null || !min) throw new HttpError(400, 'bad_input');
  // A 转出 on its way counts against the old app's daily limit; let it land first.
  if (pid !== now.pid && now.pendingOut > 0) throw new HttpError(409, 'pending_out');
  if (pid !== now.pid && !secret) throw new HttpError(400, 'need_secret');
  const on = b.depositOn === true || b.withdrawOn === true;
  if (on && now.blocked) throw new HttpError(409, now.blocked);
  if (on && (!pid || !(secret || now.hasSecret))) throw new HttpError(400, 'need_secret');
  const enc = secret ? await sealSecret(c.env.SESSION_SECRET, secret) : null;
  await sql`
    update merchant set pid = ${pid || null}, secret_enc = coalesce(${enc}::text, secret_enc), fee_in = ${feeIn}, fee_out = ${feeOut},
      daily_out = ${dailyOut}, min_amount = ${min}, deposit_on = ${b.depositOn === true}, withdraw_on = ${b.withdrawOn === true}, updated_at = now()`;
  await rememberApp(sql);
  return c.json(await merchantView(sql, c.env));
});

/** Are the pid and secret right? Looks up an order that cannot exist: 404 means Credit knew the app. */
app.post('/api/admin/withdraw/:id', async (c) => {
  needAdmin(c);
  const b = (await body(c)) as { paid?: unknown };
  const sql = c.get('sql'), id = c.req.param('id');
  if (typeof b.paid !== 'boolean') throw new HttpError(400, 'bad_input');
  const [o] = await sql`select 1 from credit_orders where id = ${id} and dir = 'out' and status = 'pending' and created_at <= now() - interval '1 day'`;
  if (!o) throw new HttpError(404, 'missing');
  b.paid ? await finishWithdraw(sql, id, '') : await failWithdraw(sql, id, '站长核对过，没付出去');
  return c.json(await merchantView(sql, c.env));
});
app.post('/api/admin/merchant/test', async (c) => {
  needAdmin(c);
  const m = await getMerchant(c.get('sql'));
  if (!m.pid || !m.secretEnc) throw new HttpError(400, 'need_secret');
  const q = await queryOrder(m.pid, await secretOf(c.env, m), `drip_check_${crypto.randomUUID().replaceAll('-', '')}`);
  return c.json({ ok: q.state === 'missing', why: q.state === 'unknown' ? q.why : null });
});

// ---------- packets ----------
/** 口令 rules, as on lafish: 6–32 characters each, up to 32 of them, no repeats. null = something is wrong. */
async function readPasswords(v: unknown): Promise<string[] | null> {
  if (v == null) return [];
  if (!Array.isArray(v) || v.length > MAX_PASSWORDS) return null;
  const out = new Set<string>();
  for (const s of v) {
    const n = typeof s === 'string' ? [...s.trim().normalize('NFKC')].length : 0;
    if (n < 6 || n > 32) return null;
    out.add(await hashPassword(s));
  }
  return out.size === v.length ? [...out] : null;
}
/** undefined = not a rule we know. Older pages send none and get 二倍均值. */
function readRule(name: unknown, spread: unknown): Rule | undefined {
  if (name == null || name === 'double') return { name: 'double' };
  if (name === 'cut') return { name };
  const n = Number(spread);
  if (name === 'band' && Number.isInteger(n) && n >= 1 && n <= 100) return { name, spread: n };
}
const TTL_HOURS = [1, 6, 24, 72, 168];
app.post('/api/packets', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as Record<string, unknown>;
  const kind = b.kind === 'equal' ? 'equal' : b.kind === 'lucky' ? 'lucky' : null;
  const rule = readRule(b.rule, b.spread);
  const total = typeof b.total === 'string' ? parseAmount(b.total) : null;
  const count = Number(b.count);
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const passwords = await readPasswords(b.passwords);
  const hint = typeof b.hint === 'string' ? b.hint.trim() : '';
  const ttlHours = b.ttlHours == null ? 24 : Number(b.ttlHours);
  const openAt = typeof b.openAt === 'string' ? new Date(b.openAt) : null;
  const topicId = b.topicId == null ? null : Number(b.topicId);
  const minLevel = b.minLevel == null ? 0 : Number(b.minLevel);
  const checks = readChecks(b.checks);
  if (!kind || !rule || !total || total > MAX_TOTAL || !Number.isInteger(count) || count < 1 || count > 1000 || total < count
      || !title || [...title].length > 40 || !passwords || [...hint].length > 100 || !TTL_HOURS.includes(ttlHours) || ![0, 1, 2, 3, 4].includes(minLevel) || !checks
      || (openAt && (isNaN(+openAt) || +openAt > Date.now() + 7 * 86400_000))
      || (topicId !== null && (!Number.isSafeInteger(topicId) || topicId <= 0))) {
    throw new HttpError(400, 'bad_input');
  }
  const ldc = b.currency === 'ldc';
  const token = c.get('token');
  const requestId = b.requestId == null ? null : typeof b.requestId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(b.requestId) ? b.requestId : undefined;
  if (requestId === undefined) throw new HttpError(400, 'bad_input');
  if (token) {
    if (token.dailyLimit === null) throw new HttpError(403, 'token_scope');
    if (ldc) throw new HttpError(403, 'token_scope'); // LDC comes from their Credit account, which this limit does not cover
    if (!requestId) throw new HttpError(400, 'need_request_id');
  }
  const packet = {
    senderId: uid, kind, rule: kind === 'lucky' ? rule : undefined, title, total, count,
    passwords, hint: passwords.length && hint ? hint : null,
    public: b.public === true,
    openAt, ttlHours, topicId, minLevel, tokensOk: b.tokensOk !== false,
  } as const;
  if (checks.length) {
    const on = (await checksFor(c)).map((x) => x.kind);
    // A retry of one that went through still gets its answer.
    if (checks.some((k) => !on.includes(k)) && !(requestId && (await c.get('sql')`select 1 from packets where sender_id = ${uid} and request_id = ${requestId}`).length)) throw new HttpError(409, 'check_off');
  }
  const made = await sendPacket(c.get('sql'), { ...packet, checks, openAt: openAt && +openAt > Date.now() ? openAt : null }, {
    request: requestId ? { id: requestId, body: { ...packet, ...(checks.length ? { checks } : {}), passwords: [...passwords].sort(), currency: ldc ? 'ldc' : 'drip' } } : null,
    token, held: (t) => heldFor(t, uid), make: ldc ? createLdcPacket : undefined,
  });
  if (!made.ok) {
    if (made.reason === 'no_token') throw new HttpError(401, 'token_invalid');
    if (made.reason !== 'balance') throw new HttpError(409, made.reason);
    if (await banOf(c.get('sql'), uid)) throw new HttpError(403, 'banned');
    if (ldc) throw new HttpError(409, 'no_merchant');
    const [w] = await c.get('sql')`select owed > 0 as owes, balance >= ${total} as enough from wallets where user_id = ${uid}`;
    throw new HttpError(409, w?.owes ? 'frozen' : w?.enough ? 'held' : 'balance');
  }
  return c.json({ code: made.code, again: made.again });
});

// ---------- 比代码 ----------
app.get('/api/contests/open', async (c) => c.json({ open: (await judgesOnline(c.get('sql'))) > 0 }));
app.post('/api/contests', async (c) => {
  const uid = needUser(c), sql = c.get('sql');
  if (c.get('token')) throw new HttpError(403, 'token_scope');
  // One line of JSON, and after it that of the tests, which can be megabytes and is not parsed here.
  if (Number(c.req.header('Content-Length') ?? 0) > 20_000_000) throw new HttpError(400, 'bad_input');
  const raw = await c.req.text(), cut = raw.indexOf('\n'), b = parseBody(cut < 0 ? raw : raw.slice(0, cut)) as Record<string, unknown>;
  const tests = cut < 0 ? JSON.stringify(b.tests ?? null) : raw.slice(cut + 1);
  const contest = readContest(b, tests), total = typeof b.total === 'string' ? parseAmount(b.total) : null, count = Number(b.count), even = b.even === true;
  const title = typeof b.title === 'string' ? b.title.trim() : '', ttlHours = Number(b.ttlHours), minLevel = Number(b.minLevel ?? 0), topicId = b.topicId == null ? null : Number(b.topicId);
  if (!contest || !total || total > MAX_TOTAL || !Number.isInteger(count) || count < 1 || count > 100 || total < count || !title || [...title].length > 40 || !TTL_HOURS.includes(ttlHours)
      || ![0, 1, 2, 3, 4].includes(minLevel) || (topicId !== null && (!Number.isSafeInteger(topicId) || topicId <= 0)) || typeof b.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(b.requestId)) throw new HttpError(400, 'bad_input');
  // Without a machine nobody would ever hear how they did.
  if (!(await judgesOnline(sql))) throw new HttpError(409, 'no_judge');
  const packet = { senderId: uid, kind: 'code', title, total, count, passwords: [] as string[], hint: null, public: b.public === true, openAt: null, ttlHours, topicId, minLevel, tokensOk: false } satisfies NewPacket;
  const made = await sendPacket(sql, packet, {
    request: { id: b.requestId, body: { ...packet, statement: contest.statement, score: contest.score, tests: createHash('sha256').update(tests).digest('hex'), even } }, held: (t) => heldFor(t, uid),
    make: async (t, p) => {
      await t`select 1 from wallets where user_id = ${uid} for update`;
      return createContest(t, p, contest, even, await heldFor(t, uid));
    },
  }).catch((e) => { if (e instanceof BadTests) throw new HttpError(400, 'bad_input'); throw e; });
  if (!made.ok) {
    if (made.reason !== 'balance') throw new HttpError(409, made.reason);
    if (await banOf(sql, uid)) throw new HttpError(403, 'banned');
    const [w] = await sql`select owed > 0 as owes, balance >= ${total} as enough from wallets where user_id = ${uid}`;
    throw new HttpError(409, w?.owes ? 'frozen' : w?.enough ? 'held' : 'balance');
  }
  return c.json({ code: made.code });
});
/** What is the same for everybody. */
const contestOf = (c: C, code: string) => memo(c).get(`con:${code}`, 4000, async () => {
  const sql = c.get('sql');
  const [p] = await sql`
    select p.id, p.expires_at <= now() as ended, p.refunded_at is not null as settled, c.score, c.total, c.statement, c.samples,
      (select to_json(array_agg(amount order by idx)) from (select amount, idx from shares where packet_id = p.id order by idx limit 100) s) as prizes,
      (select count(*)::int from entries where packet_id = p.id and state <> 'done') as waiting, (select count(distinct user_id)::int from entries where packet_id = p.id) as people,
      ${judgesUp(sql)} as judge
    from packets p join contests c on c.packet_id = p.id where p.code = ${code}`;
  return p ? { p, board: await boardOf(sql, p.id) } : null;
});
const shownOf = ({ p, board }: NonNullable<Awaited<ReturnType<typeof contestOf>>>) => ({
  score: p.score, tests: p.total, prizes: (p.prizes ?? []).map((x: number) => formatAmount(x)), settled: p.settled, waiting: p.waiting, people: p.people, judge: p.judge,
  board: board.map((r) => ({ id: r.id, place: Number(r.place), username: r.username, avatar: r.avatar, lang: r.lang, points: Number(r.points), at: r.created_at, amount: r.amount === null ? null : formatAmount(Number(r.amount)) })),
});
app.get('/api/contests/:code', async (c) => {
  // What cannot change is left out for a page that has it already.
  const uid = c.get('uid'), sql = c.get('sql'), code = c.req.param('code'), brief = c.req.query('part') === '1';
  let x = await contestOf(c, code);
  if (!x) throw new HttpError(404, 'missing');
  // Whoever looks first after the end, and when the last entry is judged, sets the paying off.
  if (x.p.ended && !x.p.settled && !x.p.waiting && (await settleContests(sql, code)).length) {
    memo(c).drop(`pkt:${code}`);
    await tellBoard(c, code, true);
    x = (await contestOf(c, code))!;
  }
  const mine = uid ? await sql`
    select e.id, e.lang, e.bytes, e.state, e.passed, e.total, e.fuel, e.why, e.detail, e.created_at, (count(*) over ())::int as used,
      case when e.state = 'queued' then (select count(*)::int from entries q where q.state <> 'done' and q.created_at < e.created_at) end as ahead
    from entries e where e.packet_id = ${x.p.id} and e.user_id = ${uid} order by e.created_at desc limit 20` : [];
  return c.json({
    ...(brief ? {} : { statement: x.p.statement, samples: x.p.samples }), ...shownOf(x), left: uid ? MAX_ENTRIES - (mine[0]?.used ?? 0) : null,
    mine: mine.map((e) => ({ id: e.id, lang: e.lang, bytes: e.bytes, state: e.state, passed: e.passed, total: e.total, fuel: e.fuel === null ? null : Number(e.fuel), why: e.why, detail: e.detail, at: e.created_at, ahead: e.ahead })),
  });
});
/** An open test in full; the page shows its beginning. */
app.get('/api/contests/:code/samples/:n{[1-9][0-9]?[0-9]?}/:side{in|out}', async (c) => {
  const n = Number(c.req.param('n')), side = c.req.param('side');
  const [t] = await c.get('sql')`select c.tests -> ${n - 1}::int ->> ${side} as text from contests c join packets p on p.id = c.packet_id where p.code = ${c.req.param('code')} and c.tests -> ${n - 1}::int -> 'show' = 'true'`;
  if (!t) throw new HttpError(404, 'missing');
  return c.body(t.text, 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="${n}.${side}"`, 'X-Content-Type-Options': 'nosniff' });
});
/** One's own code at any time; everybody's best once it is over. */
app.get('/api/contests/:code/entries/:id', async (c) => {
  const id = c.req.param('id');
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'missing');
  const [e] = await c.get('sql')`
    select e.source, e.lang from entries e join packets p on p.id = e.packet_id
    where e.id = ${id} and p.code = ${c.req.param('code')} and e.source <> '' and (e.user_id = ${c.get('uid') ?? 0} or (p.refunded_at is not null and e.why is null))`;
  if (!e) throw new HttpError(404, 'missing');
  return c.json({ source: e.source, lang: e.lang });
});
app.post('/api/contests/:code/entries', async (c) => {
  const uid = needUser(c), code = c.req.param('code');
  if (c.get('token')) throw new HttpError(403, 'token_scope');
  const b = (await body(c)) as { lang?: unknown; source?: unknown };
  const lang = LANGS.find((l) => l === b.lang);
  if (!lang || typeof b.source !== 'string' || !b.source.trim() || b.source.includes('\0') || new TextEncoder().encode(b.source).length > MAX_SOURCE) throw new HttpError(400, 'bad_input');
  const r = await enter(c.get('sql'), code, uid, lang, b.source);
  if (!r.ok) throw new HttpError(r.reason === 'missing' ? 404 : 409, r.reason);
  entered++; idle = 0;
  c.executionCtx.waitUntil(callJudges(c.env));
  return c.json({ id: r.id });
});

// ---------- 游戏 ----------
app.get('/api/games/open', async (c) => c.json({ open: !!(await c.get('sql')`select ${gamesUp(c.get('sql'))} as ok`)[0].ok }));
app.post('/api/games', async (c) => {
  const uid = needUser(c), sql = c.get('sql');
  if (c.get('token')) throw new HttpError(403, 'token_scope');
  if (Number(c.req.header('Content-Length') ?? 0) > 2_000_000) throw new HttpError(400, 'bad_input');
  const b = (await body(c)) as Record<string, unknown>, game = readGame(b);
  const total = typeof b.total === 'string' ? parseAmount(b.total) : null, count = Number(b.count), title = typeof b.title === 'string' ? b.title.trim() : '', ttlHours = Number(b.ttlHours), minLevel = Number(b.minLevel ?? 0), topicId = b.topicId == null ? null : Number(b.topicId);
  if (!game || !total || total > MAX_TOTAL || !Number.isInteger(count) || count < 1 || count > MAX_PLAYERS || total < count || !title || [...title].length > 40 || !GAME_HOURS.includes(ttlHours)
      || ![0, 1, 2, 3, 4].includes(minLevel) || (topicId !== null && (!Number.isSafeInteger(topicId) || topicId <= 0)) || typeof b.requestId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(b.requestId)) throw new HttpError(400, 'bad_input');
  if (!(await sql`select ${gamesUp(sql)} as ok`)[0].ok) throw new HttpError(409, 'no_judge');
  const packet = { senderId: uid, kind: 'game', title, total, count, passwords: [] as string[], hint: null, public: b.public === true, openAt: null, ttlHours, topicId, minLevel, tokensOk: false } satisfies NewPacket;
  const made = await sendPacket(sql, packet, {
    request: { id: b.requestId, body: { ...packet, game } }, held: (t) => heldFor(t, uid),
    make: async (t, p) => { await t`select 1 from wallets where user_id = ${uid} for update`; return createGame(t, p, game, await heldFor(t, uid)); },
  }).catch((e) => { if (e instanceof Full) throw new HttpError(409, e.message); throw e; });
  if (!made.ok) {
    if (made.reason !== 'balance') throw new HttpError(409, made.reason);
    if (await banOf(sql, uid)) throw new HttpError(403, 'banned');
    const [w] = await sql`select owed > 0 as owes, balance >= ${total} as enough from wallets where user_id = ${uid}`;
    throw new HttpError(409, w?.owes ? 'frozen' : w?.enough ? 'held' : 'balance');
  }
  c.executionCtx.waitUntil(callJudges(c.env));
  return c.json({ code: made.code });
});
app.get('/api/games/:code', async (c) => {
  const sql = c.get('sql'), uid = c.get('uid'), code = c.req.param('code');
  const g = await memo(c).get(`game:${code}`, 4000, async () => (await sql`
    select g.*, p.sender_id, p.refunded_at is not null as over, (select count(*)::int from game_players where packet_id = p.id) as people, coalesce((select sum(amount) from game_pays where packet_id = p.id), 0)::bigint as given, ${gamesUp(sql)} as up
    from games g join packets p on p.id = g.packet_id where p.code = ${code}`)[0] ?? null);
  if (!g) throw new HttpError(404, 'missing');
  const own = uid !== null && Number(g.sender_id) === uid, shown = g.open || g.over || own;
  return c.json({
    about: g.about, page: g.page, open: g.open, hash: g.hash, state: g.state, people: g.people, given: formatAmount(Number(g.given)), up: g.up, why: g.why,
    source: shown ? g.source : null, seed: g.over ? JSON.parse(g.seed) : null, wrong: own ? g.detail ?? g.wrong : null,
  });
});
/** A seat, and a ticket for the line to the table. */
app.post('/api/games/:code/join', async (c) => {
  const uid = needUser(c), code = c.req.param('code'), sql = c.get('sql');
  if (c.get('token')) throw new HttpError(403, 'token_scope');
  const r = await join(sql, code, uid);
  if (!r.ok) throw new HttpError(r.reason === 'missing' ? 404 : 409, r.reason);
  const [p] = await sql`select id from packets where code = ${code}`;
  return c.json({ seat: r.seat, name: r.name, ticket: await ticket(c.env, p.id, r.seat, r.name, 60) });
});

app.get('/api/admin/judges', async (c) => {
  needAdmin(c);
  const sql = c.get('sql');
  const now = await newest(c), held = await countingNow(sql);
  const rows = await sql`select version, counts, setup, want, note, id, name, pair, ok_at, seen_at, coalesce(seen_at > now() - interval '150 seconds', false) as online, (select count(*)::int from entries where judge_id = j.id and state = 'done') as done
    from judges j where gone_at is null and (ok_at is not null or created_at > now() - interval '1 hour') order by ok_at is not null, created_at desc`;
  const [q] = await sql`select count(*)::int as n from entries where state <> 'done'`;
  return c.json({ waiting: q.n, items: rows.map((j) => ({ id: j.id, name: j.name, pair: j.ok_at ? null : j.pair, online: j.online, seenAt: j.seen_at, done: j.done, update: j.ok_at ? standing(j as any, now, held) : null, note: j.note })), news: now.news });
});
app.post('/api/admin/judges/:id', async (c) => {
  needAdmin(c);
  const id = c.req.param('id'), b = (await body(c)) as { on?: unknown; update?: unknown }, on = b.on === true;
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new HttpError(404, 'missing');
  if (b.update === true) {
    const now = await newest(c);
    const [j] = await c.get('sql')`update judges set want = ${now.v}, want_at = now(), note = null where id = ${id} and ok_at is not null and gone_at is null and setup = ${now.setup} and version <> ${now.v} returning id`;
    if (!j) throw new HttpError(409, 'cannot');
    c.executionCtx.waitUntil(callJudges(c.env));
    return c.json({ ok: true });
  }
  await c.get('sql')`update judges set ${on ? c.get('sql')`ok_at = coalesce(ok_at, now())` : c.get('sql')`gone_at = now()`} where id = ${id} and gone_at is null`;
  return c.json({ ok: true });
});

app.post('/api/packets/:code/close', async (c) => {
  const uid = needUser(c);
  const code = c.req.param('code');
  const r = await closePacket(c.get('sql'), code, uid);
  if (r === 'missing') throw new HttpError(404, 'missing');
  if (r === 'entered') throw new HttpError(409, 'entered');
  if (r === 'ok') c.executionCtx.waitUntil(callJudges(c.env));
  if (r === 'ok') c.executionCtx.waitUntil(c.env.ROOM.get(c.env.ROOM.idFromName(code)).publish({ over: true }).catch(() => {}));
  return c.json({ balance: formatAmount(await balanceOf(c.get('sql'), uid)) });
});

app.post('/api/packets/:code/passwords', async (c) => {
  const uid = needUser(c);
  const b = (await body(c)) as { passwords?: unknown };
  const hashes = await readPasswords(b.passwords);
  if (!hashes?.length) throw new HttpError(400, 'bad_input');
  const n = await addPasswords(c.get('sql'), c.req.param('code'), uid, hashes);
  if (n === null) throw new HttpError(409, 'cannot_add');
  return c.json({ count: n });
});

/** What is the same for everybody. */
const packetOf = (c: C, code: string) => memo(c).get(`pkt:${code}`, 4000, async () => {
  const sql = c.get('sql');
  const [p] = await sql`
    select p.id, p.code, p.kind, p.title, p.total, p.count, p.public, p.open_at, p.expires_at, p.refunded_at, p.currency, p.paused, p.rule, p.spread, p.min_level, p.tokens_ok, to_json(p.checks) as checks,
      (select count(*)::int from payouts where packet_id = p.id and status in ('pending', 'failed')) as unpaid,
      p.passwords is not null as has_password, coalesce(cardinality(p.passwords), 0) as pw_count, p.hint, p.sender_id,
      u.username as sender, u.name as sender_name, u.avatar as sender_avatar,
      (select count(*)::int from shares where packet_id = p.id and taker_id is null) as left
    from packets p join users u on u.id = p.sender_id where p.code = ${code}`;
  if (!p) return null;
  const over = p.refunded_at !== null || new Date(p.expires_at) <= new Date();
  const [takers, k] = await Promise.all([sql`
    select u.username, u.avatar, s.amount, s.taken_at, s.token_id is not null as token from shares s join users u on u.id = s.taker_id
    where s.packet_id = ${p.id} and s.taker_id is not null order by s.taken_at desc limit 30`,
    // Prizes come by rank, all at once: nobody was lucky or fast.
    p.kind === 'code' || p.kind === 'game' ? { fastest: null, luckiest: null, unluckiest: null, slowest: null, twins: [] } : kings(sql, p.id, p.kind === 'lucky', over || p.left === 0)]);
  return { p, over, takers, k };
});
app.get('/api/packets/:code', async (c) => {
  const code = c.req.param('code'), uid = c.get('uid'), sql = c.get('sql');
  const x = await packetOf(c, code);
  if (!x) throw new HttpError(404, 'missing');
  const { over, takers, k } = x, [me] = uid ? await sql`
    select coalesce(p.min_level > (select trust_level from users where id = ${uid}), false) as too_low, exists (select 1 from blocks b where b.owner_id = p.sender_id and b.user_id = ${uid}) as blocked,
      (select status from payouts where packet_id = p.id and user_id = ${uid} and status <> 'void') as pay, (select amount from shares where packet_id = p.id and taker_id = ${uid}) as mine
    from packets p where p.id = ${x.p.id}` : [{ too_low: false, blocked: false, pay: null, mine: null }];
  const p = { ...x.p, ...me } as any, on = p.checks.length ? await checksFor(c) : [];
  // One the 站长 has turned off since then is not asked for: it could not be passed.
  const checks = on.filter((x) => p.checks.includes(x.kind));
  const king = (x: King | null) => x && { ...x, amount: formatAmount(x.amount) };
  return c.json({
    code: p.code, currency: p.currency, paused: p.paused !== null, pay: p.pay,
    // Why, and how many wait, is the sender's business.
    pausedWhy: Number(p.sender_id) === uid ? p.paused : null, unpaid: Number(p.sender_id) === uid ? p.unpaid : 0,
    kind: p.kind, rule: p.rule, spread: p.spread, title: p.title, total: formatAmount(p.total), count: p.count, left: p.left,
    openAt: p.open_at, expiresAt: p.expires_at, over, minLevel: p.min_level, tooLow: p.too_low, blocked: p.blocked, tokensOk: p.tokens_ok, hasPassword: p.has_password, hint: p.hint,
    checks: checks.map((x) => x.kind),
    /** What this page still has to get passes for. */
    human: checks.length && uid && !c.get('token') && !over && p.mine === null ? checks : null,
    isSender: uid !== null && Number(p.sender_id) === uid,
    passwordCount: Number(p.sender_id) === uid ? p.pw_count : null,
    sender: { username: p.sender, name: p.sender_name, avatar: p.sender_avatar },
    mine: p.mine === null ? null : formatAmount(p.mine),
    takers: takers.map((t) => ({ username: t.username, avatar: t.avatar, amount: formatAmount(t.amount), at: t.taken_at, token: t.token })),
    fastest: king(k.fastest), luckiest: king(k.luckiest), unluckiest: king(k.unluckiest), slowest: king(k.slowest), twins: k.twins,
  });
});

async function grabWithLdc(c: C, code: string, uid: number, pw: string | null) {
  const sql = c.get('sql');
  const r = await grabLdc(sql, code, uid, pw, c.get('token')?.id);
  if (!r.ok) return c.json({ error: r.reason }, 409);
  const [me] = await sql`select username, avatar from users where id = ${uid}`;
  const pay = await payShare(sql, r.pid, await openSecret(c.env.SESSION_SECRET, r.secretEnc), { id: r.payout, userId: uid, username: me.username, amount: r.amount });
  if (pay.status === 'void') return c.json({ error: 'no_credit' }, 409); // the share is free again, tell nobody
  const room = c.env.ROOM.get(c.env.ROOM.idFromName(code));
  c.executionCtx.waitUntil(room.publish({
    left: r.left, paused: pay.status === 'failed',
    taker: { username: me.username, avatar: me.avatar, amount: formatAmount(r.amount), at: new Date().toISOString(), ms: r.ms, token: !!c.get('token') },
  }).catch(() => {}));
  return c.json({ amount: formatAmount(r.amount), left: r.left, pay: pay.status });
}

/** The sender has topped up (or fixed the key): pay what is owed now instead of waiting for the cron. */
app.post('/api/packets/:code/resume', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const [p] = await sql`select id from packets where code = ${c.req.param('code')} and sender_id = ${uid} and currency = 'ldc'`;
  if (!p) throw new HttpError(404, 'missing');
  const r = await retryPayouts(sql, (s) => openSecret(c.env.SESSION_SECRET, s), { packetId: p.id, limit: 12, waitSeconds: 40 });
  const [n] = await sql`select paused, (select count(*)::int from payouts where packet_id = ${p.id} and status in ('pending', 'failed')) as unpaid from packets where id = ${p.id}`;
  return c.json({ paused: n.paused, unpaid: n.unpaid, tried: r.tried, done: r.done });
});

// ---------- the user's own Credit app, for LDC 红包 ----------
app.get('/api/merchant', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const [m] = await sql`select pid, updated_at from user_merchants where user_id = ${uid}`;
  const [u] = await sql`
    select count(*) filter (where o.status in ('pending', 'failed'))::int as unpaid
    from payouts o join packets p on p.id = o.packet_id where p.sender_id = ${uid}`;
  return c.json({ pid: m?.pid ?? null, updatedAt: m?.updated_at ?? null, unpaid: u.unpaid });
});

app.post('/api/merchant', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const b = (await body(c)) as { pid?: unknown; secret?: unknown };
  const pid = typeof b.pid === 'string' ? b.pid.trim() : '', secret = typeof b.secret === 'string' ? b.secret.trim() : '';
  if (!pid || !secret || pid.length > 100 || secret.length > 200) throw new HttpError(400, 'bad_input');
  // Credit answers "no such order" only to an app it knows.
  const q = await queryOrder(pid, secret, `drip_check_${crypto.randomUUID().replaceAll('-', '')}`);
  if (q.state !== 'missing') return c.json({ error: 'bad_key', why: q.state === 'unknown' ? q.why : null }, 400);
  const enc = await sealSecret(c.env.SESSION_SECRET, secret);
  await sql`
    insert into user_merchants (user_id, pid, secret_enc) values (${uid}, ${pid}, ${enc})
    on conflict (user_id) do update set pid = excluded.pid, secret_enc = excluded.secret_enc, updated_at = now()`;
  // The same app with a new secret: 红包 and orders already out need the new one too.
  await sql`update pay_legs set secret_enc = ${enc} where pid = ${pid} and secret_enc is not null and order_id in (select o.id from pay_orders o join pay_apps a on a.pid = o.pid where a.owner_id = ${uid})`;
  await sql`update packets set secret_enc = ${enc} where sender_id = ${uid} and currency = 'ldc' and pid = ${pid} and secret_enc is not null`;
  return c.json({ pid });
});

app.delete('/api/merchant', async (c) => {
  const uid = needUser(c);
  const sql = c.get('sql');
  const [r] = await sql`
    select exists (select 1 from packets p where p.sender_id = ${uid} and p.currency = 'ldc' and (
      (p.refunded_at is null and p.expires_at > now() and exists (select 1 from shares s where s.packet_id = p.id and s.taker_id is null))
      or exists (select 1 from payouts o where o.packet_id = p.id and o.status in ('pending', 'failed')
        and o.created_at > now() - interval '14 days')))
      -- somebody may be paying at Credit right now, or is owed what they paid twice
      or exists (select 1 from pay_legs l join pay_orders o on o.id = l.order_id join pay_apps a on a.pid = o.pid
        where a.owner_id = ${uid} and l.secret_enc is not null and (l.status = 'extra' or (l.status = 'pending' and l.created_at > now() - interval '30 minutes'))) as busy`; // older ones are given up, see forgetSecrets
  if (r.busy) throw new HttpError(409, 'busy');
  await sql`delete from user_merchants where user_id = ${uid}`;
  await sql`update packets set secret_enc = null where sender_id = ${uid} and currency = 'ldc'`;
  await sql`update pay_legs set secret_enc = null where secret_enc is not null and order_id in (select o.id from pay_orders o join pay_apps a on a.pid = o.pid where a.owner_id = ${uid})`;
  return c.json({ ok: true });
});

app.post('/api/packets/:code/grab', async (c) => {
  const uid = needUser(c);
  const code = c.req.param('code');
  const b = (await body(c)) as { password?: unknown; passes?: unknown };
  // Most people come to a popular 红包 when it is empty. They are told so from memory.
  const had = await memo(c).peek<Set<number> | null>(`gone:${code}`);
  if (had) return c.json({ error: had.has(uid) ? 'already' : 'gone' }, 409);
  const pw = typeof b.password === 'string' && b.password.trim() ? await hashPassword(b.password) : null;
  // Neither can change once it is sent.
  const [way, on] = await Promise.all([memo(c).get(`way:${code}`, 300_000, async () => (await c.get('sql')`select currency, to_json(checks) as checks from packets where code = ${code}`)[0] ?? null), checksFor(c)]);
  const kind = way && { currency: way.currency as string, checks: on.map((x) => x.kind).filter((k) => way.checks.includes(k)) };
  if (!way) memo(c).drop(`way:${code}`);
  // A program with a 令牌 says so openly, and the sender may refuse those.
  if (kind && !c.get('token') && !(await allPassed(c.env.SESSION_SECRET, b.passes, uid, code, kind.checks))) return c.json({ error: 'human' }, 403);
  if (kind?.currency === 'ldc') return grabWithLdc(c, code, uid, pw);
  const r = await grab(c.get('sql'), code, uid, pw, c.get('token')?.id);
  if (!r.ok || r.left === 0) {
    const all = await memo(c).get(`gone:${code}`, 600_000, () => takersOf(c.get('sql'), code)).catch(() => null);
    if (!all) memo(c).drop(`gone:${code}`);
  }
  if (!r.ok) return c.json({ error: r.reason }, r.reason === 'missing' ? 404 : 409);
  const room = c.env.ROOM.get(c.env.ROOM.idFromName(code));
  const me = await memo(c).get(`who:${uid}`, 60_000, async () => (await c.get('sql')`select username, avatar from users where id = ${uid}`)[0]);
  c.executionCtx.waitUntil(room.publish({
    left: r.left, taker: { username: me.username, avatar: me.avatar, amount: formatAmount(r.amount), at: new Date().toISOString(), ms: r.ms, token: !!c.get('token') },
  }).catch(() => {}));
  return c.json({ amount: formatAmount(r.amount), balance: formatAmount(r.balance), left: r.left });
});

// ---------- 人机验证: an answer in, a pass for this 红包 out ----------
const readCode = (c: C) => { const code = c.req.param('code') ?? ''; if (!/^[a-z0-9]{4,16}$/.test(code)) throw new HttpError(400, 'bad_input'); return code; };
const checksFor = (c: C) => memo(c).get('human', 60_000, () => checksOn(c.get('sql')));
app.get('/api/checks', async (c) => { const human = await checksFor(c); return c.json({ on: human.map((x) => x.kind), human }); });
// The two addresses Cap's own widget calls. The 站长 may try it before it is on.
app.post('/api/human/:code/challenge', async (c) => c.json(await capChallenge(c.env.SESSION_SECRET, needUser(c), readCode(c))));
app.post('/api/human/:code/redeem', async (c) => {
  const uid = needUser(c), code = readCode(c);
  if (!(await capSolved(c.env.SESSION_SECRET, uid, code, await body(c)))) return c.json({ success: false, error: 'human' }, 403);
  const { pass, expires } = await makePass(c.env.SESSION_SECRET, { uid, code, kind: 'cap' });
  return c.json({ success: true, token: pass, expires });
});
app.post('/api/human/:code/altcha', async (c) => c.json(await altchaChallenge(c.env.SESSION_SECRET, needUser(c), readCode(c))));
app.post('/api/human/:code/drop', async (c) => c.json(await dropChallenge(c.env.SESSION_SECRET, needUser(c), readCode(c))));
/** Is this answer to one of them good? For Cap it is the pass, which /redeem gave. */
async function solved(c: C, kind: Kind, code: string, token: unknown): Promise<{ ok: true } | { ok: false; down: boolean; why: string }> {
  if (typeof token !== 'string' || !token || token.length > 20000) throw new HttpError(400, 'bad_input');
  const S = c.env.SESSION_SECRET, uid = needUser(c);
  if (!isOutside(kind)) return (await (kind === 'cap' ? goodPass(S, token, uid, code, kind) : (kind === 'altcha' ? altchaSolved : dropped)(S, uid, code, token))) ? { ok: true } : { ok: false, down: false, why: kind };
  const sql = c.get('sql');
  const [h] = await sql`select ${sql(`${kind}_key`)} as key, ${sql(`${kind}_secret`)} as sealed from human`;
  const { sealed, key } = h ?? {};
  if (!sealed || !key) throw new HttpError(409, 'need_secret');
  return askService(kind, await openSecret(S, sealed), key, token, new URL(c.env.APP_ORIGIN).hostname, fetch, c.req.header('CF-Connecting-IP') ?? '127.0.0.1');
}
app.post('/api/human/:code', async (c) => {
  const uid = needUser(c), code = readCode(c);
  const b = (await body(c)) as { kind?: unknown; token?: unknown };
  const kind = KINDS.find((k) => k === b.kind);
  // Those answered here the 站长 may try before they are on, as Cap.
  if (!kind || kind === 'cap' || (isOutside(kind) && !(await checksFor(c)).some((x) => x.kind === kind))) throw new HttpError(409, 'human');
  const r = await solved(c, kind, code, b.token);
  if (!r.ok) {
    if (r.down || /secret|sitekey|auth|private/i.test(r.why)) console.error('human', kind, r.why);
    return c.json({ error: r.down ? 'human_down' : 'human' }, r.down ? 502 : 403);
  }
  return c.json(await makePass(c.env.SESSION_SECRET, { uid, code, kind }));
});

// Lists for the home search box: the 红包 of a forum topic, or the live 红包 behind a 口令.
const listCols = (sql: postgres.Sql) => sql`
  p.code, p.currency, p.kind, p.title, p.total, p.count, p.open_at, p.min_level, p.tokens_ok, p.passwords is not null as has_password, u.username as sender, u.avatar,
  (select count(*)::int from shares where packet_id = p.id and taker_id is null) as left`;
const listItem = (r: any) => ({ code: r.code, currency: r.currency, kind: r.kind, title: r.title, total: formatAmount(r.total), count: r.count, left: r.left, openAt: r.open_at, sender: r.sender, avatar: r.avatar, hasPassword: r.has_password, minLevel: r.min_level, tokensOk: r.tokens_ok });

app.get('/api/topic/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if (!Number.isSafeInteger(id) || id <= 0) throw new HttpError(400, 'bad_input');
  const sql = c.get('sql');
  const rows = await sql`
    select ${listCols(sql)} from packets p join users u on u.id = p.sender_id
    where p.topic_id = ${id} order by p.created_at desc limit 50`;
  return c.json({ items: rows.map(listItem) });
});

app.post('/api/lookup', async (c) => {
  const b = (await body(c)) as { password?: unknown };
  if (typeof b.password !== 'string' || !b.password.trim() || [...b.password].length > 64) throw new HttpError(400, 'bad_input');
  const sql = c.get('sql');
  const rows = await sql`
    select ${listCols(sql)} from packets p join users u on u.id = p.sender_id
    where p.passwords @> array[${await hashPassword(b.password)}]::text[] and p.refunded_at is null and p.expires_at > now()
    order by p.created_at desc limit 10`;
  return c.json({ items: rows.map(listItem) });
});

/** One 红包 a person, so that nobody can fill the page: their newest that can still be had, and how many more of those there are. ?by= lists somebody's. */
app.get('/api/square', async (c) => {
  const sql = c.get('sql'), by = c.req.query('by');
  const live = sql`p.public and p.refunded_at is null and p.expires_at > now()`;
  const free = sql`exists (select 1 from shares s where s.packet_id = p.id and s.taker_id is null)`;
  const rows = await memo(c).get(`sq:${by ?? ''}`, 4000, async () => by ? await sql`
    select ${listCols(sql)}, 0 as more from packets p join users u on u.id = p.sender_id
    where ${live} and ${free} and u.username = ${by.slice(0, 100)} order by p.created_at desc limit 100`
    : await sql`
    with l as (select p.id, p.sender_id, p.created_at, p.open_at <= now() as now, ${free} as free from packets p where ${live}),
      one as (select distinct on (sender_id) id, free, created_at, (count(*) filter (where free) over (partition by sender_id))::int - free::int as more
        from l order by sender_id, free desc, now desc, created_at desc)
    select ${listCols(sql)}, one.more from one join packets p on p.id = one.id join users u on u.id = p.sender_id
    order by one.free desc, one.created_at desc limit 30`);
  return c.json({ items: rows.map((r) => ({ ...listItem(r), more: r.more })) });
});

app.all('/api/*', (c) => c.notFound());

// ---------- /r/:code: the SPA page, with link-preview tags for the forum's Onebox ----------
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
app.use('/r/*', withDb);
app.get('/r/:code', async (c) => {
  const page = await c.env.ASSETS.fetch(new URL('/', c.req.url));
  let title = 'Drip 红包', desc = '来抢个红包', status = 200;
  try {
    const p = (await packetOf(c, c.req.param('code')))?.p;
    if (p) {
      title = `${p.title} · ${p.sender} 的${p.kind === 'code' ? '比赛' : p.kind === 'game' ? '游戏' : '红包'}`;
      desc = `${formatAmount(p.total)} ${p.currency === 'ldc' ? 'LDC' : '💧'}，${p.kind === 'code' ? `前 ${p.count} 名分` : p.kind === 'game' ? '玩着分' : `${p.count} 份，还剩 ${p.left} 份`}`;
    } else status = 404;
  } catch (e) {
    console.error('preview', e); // only the preview is lost; the page itself loads its own data
  }
  const tags = `<meta property="og:site_name" content="Drip"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${c.env.APP_ORIGIN}/icon-512.png">`;
  const out = new HTMLRewriter()
    .on('head', { element: (el) => { el.append(tags, { html: true }); } })
    .on('title', { element: (el) => { el.setInnerContent(title); } })
    .on('meta[property^="og:"], meta[name="description"]', { element: (el) => { el.remove(); } })
    .transform(page);
  return new Response(out.body, { status, headers: out.headers });
});

/** What has to be done without anybody asking. */
export async function tick(env: Env) {
  const sql = db(env);
  const open = opener(env);
  // One job failing must not stop the ones after it.
  const step = async (name: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { env.LINES?.failed(e); console.error('cron', name, e); } };
  await step('refundExpired', () => refundExpired(sql));
  await step('settleContests', async () => { for (const code of await settleContests(sql)) await env.ROOM.get(env.ROOM.idFromName(code)).publish({ over: true }).catch(() => {}); });
  await step('endLost', async () => { for (const code of await endLost(sql)) await env.ROOM.get(env.ROOM.idFromName(code)).publish({ over: true }).catch(() => {}); });
  await step('reconcile', () => reconcile(sql, open));
  await step('watchDeposits', () => watchDeposits(sql, open, { limit: 16 }));
  await step('askLegs', () => askLegs(sql, open, { limit: 2 }));
  await step('payWaiting', () => payWaiting(sql));
  await step('collectOwed', () => collectOwed(sql));
  await step('retryPayouts', () => retryPayouts(sql, open, { limit: 6, waitSeconds: 1500 }));
  await step('forgetSecrets', () => forgetSecrets(sql));
  await step('forgetDevices', () => forgetDevices(sql));
  await step('refundSilent', () => refundSilent(sql, 10));
  await step('sendNotifies', () => sendNotifies(sql, open, { limit: 8 }));
  if (env.MAIL_FROM && env.MAIL_TOKEN) {
    await step('writeLetters', () => writeLetters(sql, env.APP_ORIGIN));
    await step('sendLetters', () => sendLetters(sql, open, () => connect({ hostname: 'mail.linux.do', port: 465 }, { secureTransport: 'on', allowHalfOpen: false }), env.MAIL_FROM!, env.MAIL_TOKEN!));
  }
}

/** Is the answer to this the same for whoever asks? Then the Worker keeps it for two seconds, and a crowd that is not logged in
    does not reach the Site at all. 'nobody': who is this, asked by somebody without a cookie. */
function sameForAll(req: Request, url: URL): boolean | 'nobody' {
  if (req.method !== 'GET') return false;
  // The page of a 红包 itself: only its title is in there.
  if (/^\/r\/[a-z0-9]{4,16}\/?$/.test(url.pathname)) return !url.search;
  if (req.headers.has('Authorization') || (req.headers.get('Cookie') ?? '').includes(`${SESSION_COOKIE}=`)) return false;
  if (url.pathname === '/api/me') return 'nobody';
  return /^\/api\/(?:square|checks|contests\/open|topic\/\d+|(?:packets|contests)\/[a-z0-9]{4,16})$/.test(url.pathname);
}

/** Everything that needs the database happens in the Site. Out here is only what must not go through it. */
export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url), site = env.SITE.get(env.SITE.idFromName('main'));
    const line = req.headers.get('Upgrade') === 'websocket' ? /^\/api\/(?:packets\/([a-z0-9]{4,16})|(judge))\/live$/.exec(url.pathname) : null;
    if (line) {
      if (line[2]) {
        const may = await site.fetch(url, { headers: { Authorization: req.headers.get('Authorization') ?? '' } });
        if (may.status !== 204) return may;
      }
      return env.ROOM.get(env.ROOM.idFromName(line[1] ?? JUDGES)).fetch(req);
    }
    // A game's line: the ticket says whose it is.
    const table = req.headers.get('Upgrade') === 'websocket' && url.pathname === '/api/games/live';
    if (table) {
      const k = await verify<Ticket>(ticketKey(env), url.searchParams.get('k') ?? undefined);
      if (!k) return Response.json({ error: 'ticket' }, { status: 403 });
      const headers = new Headers({ Upgrade: 'websocket', 'x-drip-seat': String(k.seat), 'x-drip-name': encodeURIComponent(k.name) });
      return env.TABLE.get(env.TABLE.idFromName(k.id)).fetch(new Request('https://table/', { headers }));
    }
    if (url.pathname === '/api/games/frame') return frame();
    if (/^\/(?:pay|ui)\//.test(url.pathname)) return env.ASSETS.fetch(new URL('/', url));
    const same = sameForAll(req, url), keep = same && new Request(new URL(`https://same.drip${url.pathname}${url.search}`));
    if (same === 'nobody') return Response.json({ user: null }, { headers: { 'Cache-Control': 'no-store' } });
    if (keep) {
      const hit = await caches.default.match(keep);
      if (hit) { const r = new Response(hit.body, hit); r.headers.set('Cache-Control', 'no-store'); return r; }
    }
    const headers = new Headers(req.headers), cf = req.cf as { country?: string; city?: string } | undefined;
    headers.set(FROM, encodeURI(JSON.stringify({ country: cf?.country, city: cf?.city })));
    try {
      const r = await site.fetch(new Request(req, { headers, redirect: 'manual' }));
      if (keep && r.status === 200 && !r.headers.has('Set-Cookie')) {
        const copy = new Response(r.clone().body, r);
        copy.headers.set('Cache-Control', 'public, max-age=2');
        ctx.waitUntil(caches.default.put(keep, copy).catch(() => {}));
      }
      return r;
    } catch (e) {
      // The object itself is away: moved, or over some limit of its own.
      console.error('site', e);
      const until = /exceeded|limit/i.test(String(e)) ? new Date(Math.ceil(Date.now() / 86400_000) * 86400_000).toISOString() : null;
      if (!(req.headers.get('Accept') ?? '').includes('text/html') || url.pathname.startsWith('/api/')) return Response.json({ error: 'down', until }, { status: 503 });
      const page = await env.ASSETS.fetch(new URL('/', url));
      return new HTMLRewriter().on('head', { element: (el) => { el.append(`<meta name="drip-oops" content="${esc(JSON.stringify({ kind: 'down', until }))}">`, { html: true }); } }).transform(new Response(page.body, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } }));
    }
  },
  async scheduled(_e: ScheduledController, env: Env) { await env.SITE.get(env.SITE.idFromName('main')).tick(); },
} satisfies ExportedHandler<Env>;
