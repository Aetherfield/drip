import { Hono, type Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import postgres from 'postgres';
import { adjust, balanceOf, createPacket, grab, mint, refundExpired, upsertUser } from './core.ts';
import { formatAmount, hashPassword, parseAmount } from './money.ts';
import { sign, verify } from './session.ts';
export { PacketRoom } from './room.ts';

type Env = {
  HYPERDRIVE: Hyperdrive;
  ROOM: DurableObjectNamespace<import('./room.ts').PacketRoom>;
  ASSETS: Fetcher;
  APP_ORIGIN: string;
  LD_CLIENT_ID: string;
  LD_CLIENT_SECRET: string;
  SESSION_SECRET: string;
  /** "1" only in the test environment: allows /api/dev/mint. */
  ALLOW_MINT?: string;
  /** Comma-separated LINUX DO user ids that may open /admin. */
  ADMIN_IDS?: string;
};
type Session = { uid: number; exp: number };
type C = Context<{ Bindings: Env; Variables: { sql: postgres.Sql; uid: number | null } }>;

const CONNECT = {
  authorize: 'https://connect.linux.do/oauth2/authorize',
  token: 'https://connect.linux.do/oauth2/token',
  user: 'https://connect.linux.do/api/user',
};
const SESSION_COOKIE = '__Host-drip';
const STATE_COOKIE = '__Host-drip-state';
const SESSION_DAYS = 30;

const app = new Hono<{ Bindings: Env; Variables: { sql: postgres.Sql; uid: number | null } }>();

const db = (env: Env) =>
  postgres(env.HYPERDRIVE.connectionString, { max: 5, fetch_types: false, onnotice: () => {} });

app.use('/api/*', async (c, next) => {
  // Writes must come from our own pages.
  if (c.req.method !== 'GET' && c.req.header('Origin') !== c.env.APP_ORIGIN) {
    return c.json({ error: 'bad_origin' }, 403);
  }
  const s = await verify<Session>(c.env.SESSION_SECRET, getCookie(c, SESSION_COOKIE));
  c.set('uid', s?.uid ?? null);
  const sql = db(c.env);
  c.set('sql', sql);
  try {
    await next();
  } finally {
    c.executionCtx.waitUntil(sql.end());
  }
});

const needUser = (c: C) => {
  const uid = c.get('uid');
  if (!uid) throw new HttpError(401, 'login');
  return uid;
};
class HttpError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409, public code: string) { super(code); }
}
app.onError((e, c) => {
  if (e instanceof HttpError) return c.json({ error: e.code }, e.status);
  console.error(c.req.method, new URL(c.req.url).pathname, e instanceof Error ? `${e.name}: ${e.message}\n${e.stack}` : e);
  return c.json({ error: 'server' }, 500);
});

// ---------- login with LINUX DO Connect ----------
app.get('/api/auth/login', async (c) => {
  const state = crypto.randomUUID();
  const back = c.req.query('back') ?? '/';
  setCookie(c, STATE_COOKIE, await sign(c.env.SESSION_SECRET, { state, back: back.startsWith('/') ? back : '/', exp: Date.now() / 1000 + 600 }), {
    path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: 600,
  });
  const u = new URL(CONNECT.authorize);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('client_id', c.env.LD_CLIENT_ID);
  u.searchParams.set('redirect_uri', `${c.env.APP_ORIGIN}/api/auth/callback`);
  u.searchParams.set('state', state);
  return c.redirect(u.toString());
});

app.get('/api/auth/callback', async (c) => {
  const saved = await verify<{ state: string; back: string; exp: number }>(c.env.SESSION_SECRET, getCookie(c, STATE_COOKIE));
  deleteCookie(c, STATE_COOKIE, { path: '/', secure: true });
  const code = c.req.query('code');
  if (!saved || !code || c.req.query('state') !== saved.state) return c.redirect('/?login=failed');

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
    return c.redirect('/?login=failed');
  }
  const { access_token } = (await tok.json()) as { access_token?: string };
  const prof = await fetch(CONNECT.user, { headers: { Authorization: `Bearer ${access_token}`, Accept: 'application/json' } });
  if (!prof.ok) {
    console.error('connect user', prof.status, (await prof.text()).slice(0, 300));
    return c.redirect('/?login=failed');
  }
  const p = (await prof.json()) as any;
  const id = Number(p.id);
  if (!Number.isSafeInteger(id) || id <= 0 || p.active !== true || typeof p.username !== 'string') {
    return c.redirect('/?login=failed');
  }
  await upsertUser(c.get('sql'), {
    id,
    username: String(p.username).slice(0, 100),
    name: typeof p.name === 'string' ? p.name.slice(0, 100) : null,
    avatar: typeof p.avatar_url === 'string' ? p.avatar_url : null,
    trust_level: Number.isInteger(p.trust_level) ? p.trust_level : 0,
  });
  setCookie(c, SESSION_COOKIE, await sign(c.env.SESSION_SECRET, { uid: id, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 }), {
    path: '/', secure: true, httpOnly: true, sameSite: 'Lax', maxAge: SESSION_DAYS * 86400,
  });
  return c.redirect(saved.back);
});

app.post('/api/auth/logout', (c) => {
  deleteCookie(c, SESSION_COOKIE, { path: '/', secure: true });
  return c.json({ ok: true });
});

// ---------- me & wallet ----------
app.get('/api/me', async (c) => {
  const uid = c.get('uid');
  if (!uid) return c.json({ user: null });
  const sql = c.get('sql');
  const [u] = await sql`
    select u.id, u.username, u.name, u.avatar, w.balance
    from users u join wallets w on w.user_id = u.id where u.id = ${uid}`;
  if (!u) return c.json({ user: null });
  return c.json({
    user: { id: Number(u.id), username: u.username, name: u.name, avatar: u.avatar },
    balance: formatAmount(u.balance),
    canMint: c.env.ALLOW_MINT === '1',
    isAdmin: isAdmin(c.env, uid),
  });
});

app.get('/api/wallet/ledger', async (c) => {
  const uid = needUser(c);
  const rows = await c.get('sql')`
    select l.id, l.delta, l.balance_after, l.kind, l.created_at, p.title, p.code
    from ledger l left join packets p on p.id::text = l.ref
    where l.user_id = ${uid} order by l.id desc limit 50`;
  return c.json({
    items: rows.map((r) => ({
      id: Number(r.id), delta: formatAmount(r.delta), after: formatAmount(r.balance_after),
      kind: r.kind, at: r.created_at, title: r.title, code: r.code,
    })),
  });
});

app.post('/api/dev/mint', async (c) => {
  if (c.env.ALLOW_MINT !== '1') throw new HttpError(404, 'not_found');
  const uid = needUser(c);
  await mint(c.get('sql'), uid, 100_00);
  return c.json({ balance: formatAmount(await balanceOf(c.get('sql'), uid)) });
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
         where s.taker_id is null and p.refunded_at is null) as in_packets,
      (select count(*)::int from packets) as packets,
      (select count(*)::int from packets where refunded_at is null and expires_at > now()) as packets_live,
      (select count(*)::int from shares where taken_at > now() - interval '1 day') as grabs_today,
      (select coalesce(sum(delta), 0)::bigint from ledger where kind in ('mint', 'adjust')) as issued`;
  return c.json({
    users: r.users, usersToday: r.users_today, packets: r.packets, packetsLive: r.packets_live, grabsToday: r.grabs_today,
    inWallets: formatAmount(r.in_wallets), inPackets: formatAmount(r.in_packets), issued: formatAmount(r.issued),
  });
});

app.get('/api/admin/users', async (c) => {
  needAdmin(c);
  const q = (c.req.query('q') ?? '').trim().slice(0, 50);
  const like = '%' + q.replace(/[\\%_]/g, (m) => '\\' + m) + '%';
  const rows = await c.get('sql')`
    select u.id, u.username, u.name, u.avatar, u.trust_level, u.seen_at, w.balance
    from users u join wallets w on w.user_id = u.id
    where ${q} = '' or u.username ilike ${like} or u.id::text = ${q}
    order by u.seen_at desc limit 50`;
  return c.json({ items: rows.map((u) => ({ id: Number(u.id), username: u.username, name: u.name, avatar: u.avatar, trust: u.trust_level, seenAt: u.seen_at, balance: formatAmount(u.balance) })) });
});

app.post('/api/admin/adjust', async (c) => {
  needAdmin(c);
  const b = (await c.req.json().catch(() => ({}))) as { userId?: unknown; amount?: unknown; reason?: unknown };
  const raw = typeof b.amount === 'string' ? b.amount.trim() : '';
  const abs = parseAmount(raw.replace(/^[-+]/, ''));
  const reason = typeof b.reason === 'string' ? b.reason.trim().slice(0, 100) : '';
  const userId = Number(b.userId);
  if (!abs || !reason || !Number.isSafeInteger(userId)) throw new HttpError(400, 'bad_input');
  const bal = await adjust(c.get('sql'), userId, raw.startsWith('-') ? -abs : abs, reason);
  if (bal === null) throw new HttpError(409, 'balance');
  return c.json({ balance: formatAmount(bal) });
});

app.get('/api/admin/ledger', async (c) => {
  needAdmin(c);
  const rows = await c.get('sql')`
    select l.id, l.delta, l.balance_after, l.kind, l.ref, l.created_at, u.username
    from ledger l join users u on u.id = l.user_id order by l.id desc limit 100`;
  return c.json({ items: rows.map((r) => ({ id: Number(r.id), user: r.username, delta: formatAmount(r.delta), after: formatAmount(r.balance_after), kind: r.kind, ref: r.ref, at: r.created_at })) });
});

// ---------- packets ----------
app.post('/api/packets', async (c) => {
  const uid = needUser(c);
  const b = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const kind = b.kind === 'equal' ? 'equal' : b.kind === 'lucky' ? 'lucky' : null;
  const total = typeof b.total === 'string' ? parseAmount(b.total) : null;
  const count = Number(b.count);
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const pw = typeof b.password === 'string' && b.password.trim() ? b.password : null;
  const openAt = typeof b.openAt === 'string' ? new Date(b.openAt) : null;
  const topicId = b.topicId == null ? null : Number(b.topicId);
  if (!kind || !total || !Number.isInteger(count) || count < 1 || count > 1000 || total < count
      || !title || [...title].length > 40 || (pw && [...pw].length > 64)
      || (openAt && (isNaN(+openAt) || +openAt > Date.now() + 7 * 86400_000))
      || (topicId !== null && (!Number.isSafeInteger(topicId) || topicId <= 0))) {
    throw new HttpError(400, 'bad_input');
  }
  const made = await createPacket(c.get('sql'), {
    senderId: uid, kind, title, total, count,
    password: pw ? await hashPassword(pw) : null,
    public: b.public === true,
    openAt: openAt && +openAt > Date.now() ? openAt : null,
    ttlHours: 24,
    topicId,
  });
  if (!made) throw new HttpError(409, 'balance');
  return c.json({ code: made.code });
});

app.get('/api/packets/:code', async (c) => {
  const code = c.req.param('code');
  const uid = c.get('uid');
  const sql = c.get('sql');
  const [p] = await sql`
    select p.id, p.code, p.kind, p.title, p.total, p.count, p.public, p.open_at, p.expires_at, p.refunded_at,
      p.password is not null as has_password,
      u.username as sender, u.name as sender_name, u.avatar as sender_avatar,
      (select count(*)::int from shares where packet_id = p.id and taker_id is null) as left,
      (select amount from shares where packet_id = p.id and taker_id = ${uid ?? 0}) as mine
    from packets p join users u on u.id = p.sender_id where p.code = ${code}`;
  if (!p) throw new HttpError(404, 'missing');
  const takers = await sql`
    select u.username, u.avatar, s.amount, s.taken_at from shares s join users u on u.id = s.taker_id
    where s.packet_id = ${p.id} and s.taker_id is not null order by s.taken_at desc limit 30`;
  const over = p.refunded_at !== null || new Date(p.expires_at) <= new Date();
  return c.json({
    code: p.code, kind: p.kind, title: p.title, total: formatAmount(p.total), count: p.count, left: p.left,
    openAt: p.open_at, expiresAt: p.expires_at, over, hasPassword: p.has_password,
    sender: { username: p.sender, name: p.sender_name, avatar: p.sender_avatar },
    mine: p.mine === null ? null : formatAmount(p.mine),
    takers: takers.map((t) => ({ username: t.username, avatar: t.avatar, amount: formatAmount(t.amount), at: t.taken_at })),
  });
});

app.post('/api/packets/:code/grab', async (c) => {
  const uid = needUser(c);
  const code = c.req.param('code');
  const b = (await c.req.json().catch(() => ({}))) as { password?: unknown };
  const pw = typeof b.password === 'string' && b.password.trim() ? await hashPassword(b.password) : null;
  const r = await grab(c.get('sql'), code, uid, pw);
  if (!r.ok) return c.json({ error: r.reason }, r.reason === 'missing' ? 404 : 409);
  const room = c.env.ROOM.get(c.env.ROOM.idFromName(code));
  c.executionCtx.waitUntil(room.publish({ left: r.left }).catch(() => {}));
  return c.json({ amount: formatAmount(r.amount), balance: formatAmount(r.balance), left: r.left });
});

app.get('/api/packets/:code/live', (c) => {
  if (c.req.header('Upgrade') !== 'websocket') return c.text('expected websocket', 426);
  const room = c.env.ROOM.get(c.env.ROOM.idFromName(c.req.param('code')));
  return room.fetch(c.req.raw);
});

// Lists for the home search box: the 红包 of a forum topic, or the live 红包 behind a 口令.
const listCols = (sql: postgres.Sql) => sql`
  p.code, p.kind, p.title, p.total, p.count, p.open_at, u.username as sender,
  (select count(*)::int from shares where packet_id = p.id and taker_id is null) as left`;
const listItem = (r: any) => ({ code: r.code, kind: r.kind, title: r.title, total: formatAmount(r.total), count: r.count, left: r.left, openAt: r.open_at, sender: r.sender });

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
  const b = (await c.req.json().catch(() => ({}))) as { password?: unknown };
  if (typeof b.password !== 'string' || !b.password.trim() || [...b.password].length > 64) throw new HttpError(400, 'bad_input');
  const sql = c.get('sql');
  const rows = await sql`
    select ${listCols(sql)} from packets p join users u on u.id = p.sender_id
    where p.password = ${await hashPassword(b.password)} and p.refunded_at is null and p.expires_at > now()
    order by p.created_at desc limit 10`;
  return c.json({ items: rows.map(listItem) });
});

app.get('/api/square', async (c) => {
  const rows = await c.get('sql')`
    select p.code, p.kind, p.title, p.total, p.count, p.open_at, u.username as sender,
      (select count(*)::int from shares where packet_id = p.id and taker_id is null) as left
    from packets p join users u on u.id = p.sender_id
    where p.public and p.refunded_at is null and p.expires_at > now()
    order by p.created_at desc limit 30`;
  return c.json({
    items: rows.map((r) => ({ code: r.code, kind: r.kind, title: r.title, total: formatAmount(r.total), count: r.count, left: r.left, openAt: r.open_at, sender: r.sender })),
  });
});

app.all('/api/*', (c) => c.json({ error: 'not_found' }, 404));

// ---------- /r/:code: the SPA page, with link-preview tags for the forum's Onebox ----------
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);
app.get('/r/:code', async (c) => {
  const page = await c.env.ASSETS.fetch(new URL('/', c.req.url));
  let title = 'Drip 红包', desc = '来抢个红包';
  const sql = db(c.env);
  try {
    const [p] = await sql`
      select p.title, p.total, p.count, u.username,
        (select count(*)::int from shares where packet_id = p.id and taker_id is null) as left
      from packets p join users u on u.id = p.sender_id where p.code = ${c.req.param('code')}`;
    if (p) {
      title = `${p.title} · ${p.username} 的红包`;
      desc = `${formatAmount(p.total)} 💧，${p.count} 份，还剩 ${p.left} 份`;
    }
  } finally {
    c.executionCtx.waitUntil(sql.end());
  }
  const tags = `<meta property="og:site_name" content="Drip"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${c.env.APP_ORIGIN}/icon-512.png">`;
  return new HTMLRewriter()
    .on('head', { element: (el) => { el.append(tags, { html: true }); } })
    .on('title', { element: (el) => { el.setInnerContent(title); } })
    .transform(page);
});

export default {
  fetch: app.fetch,
  async scheduled(_e: ScheduledController, env: Env, ctx: ExecutionContext) {
    const sql = db(env);
    ctx.waitUntil(refundExpired(sql).finally(() => sql.end()));
  },
} satisfies ExportedHandler<Env>;
