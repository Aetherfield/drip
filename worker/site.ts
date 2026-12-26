// The whole site in one Durable Object, so that what was just read stays at hand and one place knows which line to the
// database works: Hyperdrive, or our own connection when Hyperdrive is out (lines.ts).
import { DurableObject } from 'cloudflare:workers';
import { connect } from 'cloudflare:sockets';
import postgres from 'postgres';
import { Memo } from './memo.ts';
import { Lines } from './lines.ts';
import { dbPassword, verifierOf } from './login.ts';
import { secure, socketOf, Tls } from './tls.ts';
import rustls from './tls.wasm';
import { app, tick, type Env } from './index.ts';

const tls = new Tls(rustls);
// An open connection keeps the object awake, and the free plan counts the time it is awake: about a day and a bit a day.
// The driver would wait up to 20 s before it tries a lost database again.
const SAME = { fetch_types: false, backoff: (n: number) => Math.min(2, n * 0.2), onnotice: () => {}, max: 6, idle_timeout: 8, max_lifetime: 1800 };
/** Past Hyperdrive, straight to the database. At home there may be none. */
function openSpare(env: Env): postgres.Sql | null {
  if (!env.DB_HOST) return null;
  const host = env.DB_HOST, port = Number(env.DB_PORT ?? 5432);
  return postgres({
    ...SAME, connect_timeout: 15, host, port, database: env.DB_NAME ?? 'postgres', username: env.DB_USER, password: () => env.DB_PASSWORD ?? dbPassword(env.SESSION_SECRET),
    // Encrypted already when the driver gets it, so the driver itself is told nothing of TLS.
    ssl: false, socket: () => socketOf(() => secure(tls, connect({ hostname: host, port }, { secureTransport: 'off', allowHalfOpen: false }), host, env.DB_ROOT)),
  } as postgres.Options<{}>);
}

/** Reading it twice does no harm, so when the main line breaks under it, it is simply read again on the other one. */
const readOnly = (req: Request) => req.method === 'GET' && !/^\/(?:api\/(?:auth|credit)|epay)\//.test(new URL(req.url).pathname);

export class Site extends DurableObject<Env> {
  #env: Env; #lines: Lines;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.#lines = new Lines(postgres(env.HYPERDRIVE.connectionString, { ...SAME, connect_timeout: 5 }), openSpare(env));
    this.#env = { ...env, SQL: this.#lines.sql, LINES: this.#lines, MEMO: new Memo() };
  }
  async fetch(req: Request): Promise<Response> {
    const l = this.#lines, was = l.spare, go = () => app.fetch(req, this.#env, { waitUntil: (p: Promise<unknown>) => this.ctx.waitUntil(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext);
    const look = l.look(); if (look) this.ctx.waitUntil(look);
    let r = await go();
    if (r.status === 503 && !was && l.spare && readOnly(req)) r = await go();
    // The page says so while we are on the spare line.
    const h = new Headers(r.headers); h.set('x-drip-line', l.spare ? `spare ${l.spare.until ?? ''}`.trim() : 'main');
    return new Response(r.body, { status: r.status, headers: h });
  }
  /** Every ten minutes. */
  async tick() {
    await this.#lines.check();
    // The database does not know our password yet, or SESSION_SECRET is a new one: say what it has to be told.
    if (this.#lines.spareOk === false && !this.#env.DB_PASSWORD) console.warn(`If it is the login, as the database's owner: alter role ${this.#env.DB_USER?.split('.')[0]} password '${await verifierOf(this.#env.SESSION_SECRET)}'`);
    try { await tick(this.#env); } finally { this.#env.MEMO!.drop(''); }
  }
}
