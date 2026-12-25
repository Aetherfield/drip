// Our own TLS to Postgres (worker/tls.ts, tls/). What matters most here is what it refuses.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Duplex } from 'node:stream';
import nodeTls from 'node:tls';
import { secure, socketOf, Tls, type Wire } from '../worker/tls.ts';

const wasm = new WebAssembly.Module(readFileSync(new URL('../worker/tls.wasm', import.meta.url)));
const dir = mkdtempSync(join(tmpdir(), 'drip-tls-')), at = (f: string) => join(dir, f), ssl = (...a: string[]) => execFileSync('openssl', a, { cwd: dir, stdio: 'pipe' });
const pem = (f: string) => readFileSync(at(f), 'utf8');
const wireTo = (port: number): Promise<Wire> => new Promise((ok, no) => { const s = net.connect(port, '127.0.0.1', () => { const d = Duplex.toWeb(s) as unknown as Wire; ok({ readable: d.readable, writable: d.writable, close: () => s.destroy() }); }); s.on('error', no); });

/** Speaks Postgres' "S", then TLS, then sends back whatever it gets. */
const servers: net.Server[] = [];
const echo = (cert: string, opts: nodeTls.TLSSocketOptions = {}, first: Buffer = Buffer.from('S')) => new Promise<number>((ok) => {
  const s = net.createServer((raw) => {
    raw.on('error', () => {});
    raw.once('data', () => {
      raw.pause();
      raw.write(first);
      if (first[0] !== 83) return;
      const t = new nodeTls.TLSSocket(raw, { isServer: true, secureContext: nodeTls.createSecureContext({ key: pem(`${cert}.key`), cert: pem(`${cert}.crt`), ...opts } as nodeTls.SecureContextOptions) });
      t.on('error', () => {}); t.pipe(t);
    });
  }).listen(0, '127.0.0.1', () => ok((s.address() as net.AddressInfo).port));
  servers.push(s);
});
const cert = (name: string, host: string, ca = 'ca', dates = ['-days', '20']) => {
  ssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${host}`);
  writeFileSync(at('ext'), `subjectAltName=DNS:${host}`);
  ssl('x509', '-req', '-in', `${name}.csr`, '-CA', `${ca}.crt`, '-CAkey', `${ca}.key`, '-CAcreateserial', '-out', `${name}.crt`, '-extfile', 'ext', ...dates);
};
before(() => {
  for (const ca of ['ca', 'other']) ssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${ca}.key`, '-out', `${ca}.crt`, '-days', '30', '-subj', `/CN=${ca}`, '-addext', 'basicConstraints=critical,CA:TRUE');
  cert('good', 'db.test'); cert('forged', 'db.test', 'other');
});
after(() => { for (const s of servers) s.close(); rmSync(dir, { recursive: true }); });

const dial = async (port: number, host = 'db.test', root: string | undefined = pem('ca.crt'), wait = 3000) => secure(new Tls(wasm), await wireTo(port), host, root, wait);

test('TLS: what is sent comes back, large and in pieces', async () => {
  const s = await dial(await echo('good')), want = Buffer.alloc(3_000_000, 'drip-0123456789'), got: Buffer[] = [];
  let n = 0;
  const all = new Promise<void>((ok) => s.on('data', (b: Buffer) => { got.push(b); if ((n += b.length) >= want.length) ok(); }));
  for (let i = 0; i < want.length; i += 70_001) s.write(want.subarray(i, i + 70_001));
  await all;
  assert.ok(Buffer.concat(got).equals(want));
  const closed = new Promise((ok) => s.once('close', ok)); s.end(); await closed;
  assert.equal(s.readyState, 'closed'); assert.equal(s.write('x'), false);
});

test('TLS: one module carries many connections at once', async () => {
  const port = await echo('good'), tls = new Tls(wasm);
  await Promise.all(Array.from({ length: 12 }, async (_, i) => {
    const s = await secure(tls, await wireTo(port), 'db.test', pem('ca.crt')), text = `number ${i} `.repeat(3000);
    let back = ''; const all = new Promise<void>((ok) => s.on('data', (b: Buffer) => { if ((back += b).length >= text.length) ok(); }));
    s.write(text); await all; assert.equal(back, text); s.end();
  }));
});

test('TLS: refuses everybody who is not the server we meant', async () => {
  const good = await echo('good'), forged = await echo('forged');
  await assert.rejects(dial(good, 'other.test'), /NotValidForName|not valid for name/i, 'another name');
  await assert.rejects(dial(forged), /UnknownIssuer|BadSignature/, 'another CA');
  await assert.rejects(dial(good, 'db.test', ''), /UnknownIssuer/, "without the tests' root only Supabase's two are trusted");
  await assert.rejects(dial(await echo('good', { maxVersion: 'TLSv1.2' } as nodeTls.TLSSocketOptions)), /tls:/, 'an old version');
  await assert.rejects(dial(await echo('good', {}, Buffer.from('N'))), /does not offer TLS/, 'no encryption: never goes on in the clear');
  await assert.rejects(dial(await echo('good', {}, Buffer.from('Sevil'))), /does not offer TLS/, 'words before the encryption');
  const now = Date.now;
  try { Date.now = () => now() + 60 * 86400_000; await assert.rejects(dial(good), /Expired|expired/, 'an expired certificate'); } finally { Date.now = now; }
  const mute = net.createServer(() => {}); servers.push(mute);
  await new Promise<void>((ok) => mute.listen(0, '127.0.0.1', ok));
  await assert.rejects(dial((mute.address() as net.AddressInfo).port, 'db.test', undefined, 300), { code: 'CONNECT_TIMEOUT' });
});

test('TLS: a changed byte on the way ends the connection', async () => {
  const port = await echo('good');
  let count = 0, spoil = false;
  const wire = await wireTo(port), bent = wire.readable.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({ transform(b, c) { count++; if (spoil) { b = b.slice(); b[b.length - 3] ^= 1; } c.enqueue(b); } }));
  const s = await secure(new Tls(wasm), { ...wire, readable: bent }, 'db.test', pem('ca.crt'));
  const heard: string[] = []; s.on('data', (b: Buffer) => heard.push(String(b))); s.on('error', () => {});
  const closed = new Promise((ok) => s.once('close', ok));
  spoil = true; s.write('pay bob 1'); await closed;
  assert.deepEqual(heard, []); assert.ok(count > 1);
});

test('TLS: postgres.js over it, and what becomes of it when the database goes away and comes back', async () => {
  const { default: postgres } = await import('postgres');
  // The database next door, behind our own TLS: this server takes it off again.
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://postgres:pg@127.0.0.1/drip_test');
  const start = (port = 0) => new Promise<net.Server>((ok) => {
    const all = new Set<net.Socket>(), s = net.createServer((raw) => {
      all.add(raw); raw.on('error', () => {});
      raw.once('data', () => {
        raw.pause(); raw.write('S');
        const t = new nodeTls.TLSSocket(raw, { isServer: true, secureContext: nodeTls.createSecureContext({ key: pem('good.key'), cert: pem('good.crt') }) }), db = net.connect(Number(url.port || 5432), url.hostname);
        t.on('error', () => db.destroy()); db.on('error', () => t.destroy()); db.on('close', () => t.destroy()); t.on('close', () => db.destroy());
        t.pipe(db); db.pipe(t);
      });
    }).listen(port, '127.0.0.1', () => ok(s));
    (s as any).kill = () => { s.close(); for (const x of all) x.destroy(); };
    servers.push(s);
  });
  let s = await start();
  const port = (s.address() as net.AddressInfo).port, tls = new Tls(wasm);
  const sql = postgres({ host: 'db.test', port, database: url.pathname.slice(1), username: url.username, password: url.password, ssl: false, max: 3, fetch_types: false, idle_timeout: 5, connect_timeout: 3, backoff: (n: number) => Math.min(1, n * 0.1),
    socket: () => socketOf(async () => secure(tls, await wireTo(port), 'db.test', pem('ca.crt'), 2000)) } as any);
  const n = async (k = 30) => (await Promise.all(Array.from({ length: k }, (_, i) => sql`select ${i}::int as i, repeat('x', 5000) as x`))).reduce((a, [r]) => a + r.i, 0);
  assert.equal(await n(), 435);
  assert.equal(await sql.begin(async (t) => { await t`select pg_sleep(0.05)`; return (await t`select 7 as n`)[0].n; }), 7);
  await assert.rejects(sql`select 1/0`, { code: '22012' });
  (s as any).kill();
  // More failures than there are connections: none may stay taken.
  for (let i = 0; i < 12; i++) await assert.rejects(sql`select 1`);
  s = await start(port);
  const until = Date.now() + 15_000;
  for (;;) { try { assert.equal(await n(), 435); break; } catch (e) { if (Date.now() > until) throw e; await new Promise((r) => setTimeout(r, 200)); } }
  await sql.end({ timeout: 1 });
});

test('the database login: Postgres takes the password that belongs to the verifier, and no other', async () => {
  const { default: postgres } = await import('postgres'), { dbPassword, verifierOf } = await import('../worker/login.ts');
  const url = new URL(process.env.DATABASE_URL ?? 'postgres://postgres:pg@127.0.0.1/drip_test'), boss = postgres(url.href, { max: 1, onnotice: () => {} });
  await boss`drop role if exists drip_login_test`; await boss.unsafe(`create role drip_login_test login password '${await verifierOf('a secret')}'`);
  const as = async (secret: string) => { const s = postgres({ host: url.hostname, port: Number(url.port || 5432), database: 'postgres', username: 'drip_login_test', password: await dbPassword(secret), max: 1 }); try { return (await s`select current_user as u`)[0].u; } finally { await s.end(); } };
  try { assert.equal(await as('a secret'), 'drip_login_test'); await assert.rejects(as('another'), { code: '28P01' }); } finally { await boss`drop role drip_login_test`; await boss.end(); }
});
