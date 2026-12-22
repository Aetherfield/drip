// Runs against a real Postgres: DATABASE_URL=postgres://... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { readFileSync, readdirSync } from 'node:fs';
import { createPacket, grab, mint, upsertUser, balanceOf, refundExpired } from '../worker/core.ts';
import { split, parseAmount, formatAmount } from '../worker/money.ts';

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 40, fetch_types: false, onnotice: () => {} }) : null;

before(async () => {
  if (!sql) return;
  await sql.unsafe('drop schema public cascade; create schema public;');
  const dir = new URL('../db/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    await sql.unsafe(readFileSync(new URL(f, dir), 'utf8'));
  }
});
after(async () => { await sql?.end(); });

const user = (id: number) => ({ id, username: `u${id}`, name: null, avatar: null, trust_level: 1 });

test('split always sums and stays >= 1', () => {
  for (let i = 0; i < 2000; i++) {
    const count = 1 + Math.floor(Math.random() * 200);
    const total = count + Math.floor(Math.random() * 100000);
    for (const kind of ['lucky', 'equal'] as const) {
      const a = split(total, count, kind);
      assert.equal(a.length, count);
      assert.equal(a.reduce((x, y) => x + y, 0), total);
      assert.ok(a.every((x) => Number.isInteger(x) && x >= 1));
    }
  }
});

test('amount parsing', () => {
  assert.equal(parseAmount('12.5'), 1250);
  assert.equal(parseAmount('0.01'), 1);
  assert.equal(parseAmount('1.234'), null);
  assert.equal(parseAmount('-1'), null);
  assert.equal(formatAmount(1250), '12.50');
});

test('500 people grab 300 shares at once: no oversell, ledger matches', { skip: !sql }, async () => {
  const db = sql!;
  await upsertUser(db, user(1));
  await mint(db, 1, 100_00);
  const p = await createPacket(db, {
    senderId: 1, kind: 'lucky', title: '测试', total: 100_00, count: 300,
    password: null, public: false, openAt: null, ttlHours: 24,
  });
  assert.ok(p);
  for (let i = 0; i < 500; i++) await upsertUser(db, user(1000 + i));
  // every user also fires a second, duplicate grab at the same time
  const tries = [...Array(500).keys()].flatMap((i) => [grab(db, p!.code, 1000 + i), grab(db, p!.code, 1000 + i)]);
  const res = await Promise.all(tries);
  const won = res.filter((r) => r.ok);
  assert.equal(won.length, 300);
  const winners = new Set(res.map((r, i) => (r.ok ? 1000 + Math.floor(i / 2) : null)).filter(Boolean));
  assert.equal(winners.size, 300, 'nobody wins twice');
  assert.equal(won.reduce((s, r) => s + (r.ok ? r.amount : 0), 0), 100_00);
  const [{ bad }] = await db`
    select count(*)::int as bad from wallets w
    where w.balance <> coalesce((select sum(delta) from ledger l where l.user_id = w.user_id), 0)`;
  assert.equal(bad, 0);
  assert.equal(await balanceOf(db, 1), 0);
});

test('not enough balance: nothing happens', { skip: !sql }, async () => {
  const db = sql!;
  await upsertUser(db, user(2));
  await mint(db, 2, 5_00);
  const p = await createPacket(db, {
    senderId: 2, kind: 'equal', title: 'x', total: 6_00, count: 2,
    password: null, public: false, openAt: null, ttlHours: 1,
  });
  assert.equal(p, null);
  assert.equal(await balanceOf(db, 2), 5_00);
  const [{ n }] = await db`select count(*)::int as n from packets where sender_id = 2`;
  assert.equal(n, 0);
});

test('expired packets refund what is left', { skip: !sql }, async () => {
  const db = sql!;
  await upsertUser(db, user(3));
  await mint(db, 3, 10_00);
  const p = await createPacket(db, {
    senderId: 3, kind: 'equal', title: 'x', total: 10_00, count: 4,
    password: null, public: false, openAt: null, ttlHours: 1,
  });
  await upsertUser(db, user(4));
  assert.ok((await grab(db, p!.code, 4)).ok);
  await db`update packets set expires_at = now() - interval '1 second' where id = ${p!.id}`;
  assert.equal((await grab(db, p!.code, 5)).ok, false);
  await refundExpired(db);
  assert.equal(await balanceOf(db, 3), 7_50);
  assert.equal(await refundExpired(db), 0, 'refund only once');
  assert.equal(await balanceOf(db, 3), 7_50);
});

test('口令: wrong one is refused, right one works', { skip: !sql }, async () => {
  const db = sql!;
  const { hashPassword } = await import('../worker/money.ts');
  await upsertUser(db, user(6)); await upsertUser(db, user(7));
  await mint(db, 6, 1_00);
  const p = await createPacket(db, {
    senderId: 6, kind: 'equal', title: 'x', total: 1_00, count: 1,
    password: await hashPassword('冬至快乐'), public: false, openAt: null, ttlHours: 1,
  });
  assert.deepEqual(await grab(db, p!.code, 7, await hashPassword('冬至')), { ok: false, reason: 'password' });
  assert.deepEqual(await grab(db, p!.code, 7, null), { ok: false, reason: 'password' });
  const r = await grab(db, p!.code, 7, await hashPassword(' 冬至快乐 '));
  assert.ok(r.ok && r.amount === 1_00 && r.left === 0);
});
