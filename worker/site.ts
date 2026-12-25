// The whole site in one Durable Object. A Worker may not keep a connection from one request to the next, and Hyperdrive,
// which would, counts every query of the free plan. In here the connections stay open, and so does what was just read.
import { DurableObject } from 'cloudflare:workers';
import { connect } from 'cloudflare:sockets';
import postgres from 'postgres';
import { Memo } from './memo.ts';
import { dbPassword, verifierOf } from './login.ts';
import { secure, socketOf, Tls } from './tls.ts';
import rustls from './tls.wasm';
import { app, tick, type Env } from './index.ts';

const tls = new Tls(rustls);
function openDb(env: Env): postgres.Sql {
  // An open connection keeps the object awake, and the free plan counts the time it is awake: about a day and a bit a day.
  // The driver would wait up to 20 s before it tries a lost database again.
  const same = { fetch_types: false, backoff: (n: number) => Math.min(2, n * 0.2), onnotice: () => {}, max: 6, idle_timeout: 8, max_lifetime: 1800, connect_timeout: 15 };
  // At home there is a Postgres next door.
  if (!env.DB_HOST) return postgres(env.HYPERDRIVE!.connectionString, same);
  const host = env.DB_HOST, port = Number(env.DB_PORT ?? 5432);
  return postgres({
    ...same, host, port, database: env.DB_NAME ?? 'postgres', username: env.DB_USER, password: () => env.DB_PASSWORD ?? dbPassword(env.SESSION_SECRET),
    // Encrypted already when the driver gets it, so the driver itself is told nothing of TLS.
    ssl: false, socket: () => socketOf(() => secure(tls, connect({ hostname: host, port }, { secureTransport: 'off', allowHalfOpen: false }), host, env.DB_ROOT)),
  } as postgres.Options<{}>);
}

export class Site extends DurableObject<Env> {
  #env: Env;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const sql = openDb(env);
    this.#env = { ...env, SQL: sql, MEMO: new Memo() };
    // The database does not know the password yet, or SESSION_SECRET is a new one: say what it has to be told.
    if (env.DB_HOST && !env.DB_PASSWORD) ctx.waitUntil(sql`select 1`.catch(async (e) => {
      if (/^28|password|auth|tenant|user/i.test(`${e?.code} ${e?.message}`)) console.warn(`database login: ${e?.message}. As its owner: alter role ${env.DB_USER?.split('.')[0]} password '${await verifierOf(env.SESSION_SECRET)}'`);
    }));
  }
  fetch(req: Request): Response | Promise<Response> {
    return app.fetch(req, this.#env, { waitUntil: (p: Promise<unknown>) => this.ctx.waitUntil(p), passThroughOnException() {}, props: {} } as unknown as ExecutionContext);
  }
  /** Every ten minutes. */
  async tick() { try { await tick(this.#env); } finally { this.#env.MEMO!.drop(''); } }
}
