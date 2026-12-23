// Runs against a real Postgres: DATABASE_URL=postgres://... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { readFileSync, readdirSync } from 'node:fs';
import { createPacket, grab, mint, upsertUser, balanceOf, refundExpired } from '../worker/core.ts';
import { split, bandRange, MAX_TOTAL, parseAmount, formatAmount } from '../worker/money.ts';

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

test('拼手气 rules: sum, range, and nobody favoured by position', () => {
  for (let i = 0; i < 3000; i++) {
    const count = 1 + Math.floor(Math.random() * 200);
    const total = i % 9 === 0 ? MAX_TOTAL : count + Math.floor(Math.random() * (i % 2 ? 300 : 100000));
    const spread = 1 + Math.floor(Math.random() * 100);
    for (const rule of [{ name: 'double' }, { name: 'cut' }, { name: 'band', spread }] as const) {
      const a = split(total, count, 'lucky', rule);
      assert.equal(a.length, count);
      assert.equal(a.reduce((x, y) => x + y, 0), total, rule.name);
      assert.ok(a.every((x) => Number.isInteger(x) && x >= 1), rule.name);
      if (rule.name === 'band') {
        const [lo, hi] = bandRange(total, count, spread);
        assert.ok(a.every((x) => x >= lo && x <= hi), `${total}/${count} ±${spread}: ${Math.min(...a)}..${Math.max(...a)} not in ${lo}..${hi}`);
      }
    }
  }
  for (const rule of [{ name: 'double' }, { name: 'cut' }, { name: 'band', spread: 50 }] as const) {
    const sum = [0, 0, 0, 0, 0];
    for (let i = 0; i < 20000; i++) split(5000, 5, 'lucky', rule).forEach((x, k) => (sum[k] += x));
    for (const s of sum) assert.ok(Math.abs(s / 20000 - 1000) < 40, `${rule.name} ${sum}`);
  }
  assert.throws(() => split(MAX_TOTAL + 1, 2, 'lucky'));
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
    passwords: [], public: false, openAt: null, ttlHours: 24,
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
    passwords: [], public: false, openAt: null, ttlHours: 1,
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
    passwords: [], public: false, openAt: null, ttlHours: 1,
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
    passwords: [await hashPassword('冬至快乐')], public: false, openAt: null, ttlHours: 1,
  });
  assert.deepEqual(await grab(db, p!.code, 7, await hashPassword('冬至')), { ok: false, reason: 'password' });
  assert.deepEqual(await grab(db, p!.code, 7, null), { ok: false, reason: 'password' });
  const r = await grab(db, p!.code, 7, await hashPassword(' 冬至快乐 '));
  assert.ok(r.ok && r.amount === 1_00 && r.left === 0);
});

const ledgerOk = async (db: any) => {
  const [{ bad }] = await db`select count(*)::int as bad from wallets w
    where w.balance <> coalesce((select sum(delta) from ledger l where l.user_id = w.user_id), 0)`;
  assert.equal(bad, 0);
};

test('several 口令 open the same 红包; one share each; more can be added', { skip: !sql }, async () => {
  const db = sql!;
  const { hashPassword } = await import('../worker/money.ts');
  const { addPasswords } = await import('../worker/core.ts');
  for (const i of [20, 21, 22, 23]) await upsertUser(db, user(i));
  await mint(db, 20, 3_00);
  const [a, b, c] = await Promise.all(['第一个口令', '第二个口令', '第三个口令'].map(hashPassword));
  const p = await createPacket(db, { senderId: 20, kind: 'equal', title: 'x', total: 3_00, count: 3, passwords: [a, b], hint: '一楼', public: false, openAt: null, ttlHours: 1 });
  assert.ok((await grab(db, p!.code, 21, a)).ok);
  assert.ok((await grab(db, p!.code, 22, b)).ok);
  assert.deepEqual(await grab(db, p!.code, 21, b), { ok: false, reason: 'already' });
  assert.deepEqual(await grab(db, p!.code, 23, c), { ok: false, reason: 'password' });
  assert.equal(await addPasswords(db, p!.code, 21, [c]), null, 'only the sender');
  assert.equal(await addPasswords(db, p!.code, 20, [c, a]), 3, 'repeats do not count');
  assert.equal(await addPasswords(db, p!.code, 20, Array.from({ length: 30 }, (_, i) => `h${i}`)), null, 'over the limit');
  assert.ok((await grab(db, p!.code, 23, c)).ok);
});

const merchantOn = (db: any, daily = 1200_00) =>
  db`update merchant set pid = 'p', secret_enc = 'x', daily_out = ${daily}, fee_in = 14, fee_out = 14, deposit_on = true, withdraw_on = true`;
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

test('epay signature matches the documented rule', async () => {
  const { epaySign, epayVerify } = await import('../worker/credit.ts');
  const { createHash } = await import('node:crypto');
  const q = { pid: '001', type: 'epay', out_trade_no: 'M1', name: 'Test', money: '10', empty: '' };
  assert.equal(epaySign(q, 'SEC'), createHash('md5').update('money=10&name=Test&out_trade_no=M1&pid=001&type=epaySEC').digest('hex'));
  assert.ok(epayVerify({ ...q, sign: epaySign(q, 'SEC') }, 'SEC'));
  assert.ok(!epayVerify({ ...q, money: '1000', sign: epaySign(q, 'SEC') }, 'SEC'));
});

test('secret round-trips and is useless with another key', async () => {
  const { sealSecret, openSecret } = await import('../worker/credit.ts');
  const e = await sealSecret('k1', 'hello');
  assert.ok(!e.includes('hello'));
  assert.equal(await openSecret('k1', e), 'hello');
  await assert.rejects(openSecret('k2', e));
});

test('争议: takes back the full price, owes the rest, freezes, and undoes itself', { skip: !sql }, async () => {
  const db = sql!;
  const { createDeposit, getMerchant, settleDeposit, watchDeposits, collectOwed, startWithdraw, reserve } = await import('../worker/credit.ts');
  await merchantOn(db);
  await db`update merchant set fee_in = 12, fee_out = 14`;
  await upsertUser(db, user(70)); await upsertUser(db, user(71));
  const before = await reserve(db);
  const d = await createDeposit(db, await getMerchant(db), 'SEC', 70, 100_00, 'https://x');
  await settleDeposit(db, d.id, 100_00, 't');
  assert.equal(await balanceOf(db, 70), 88_00);
  assert.equal((await reserve(db)).total - before.total, 88_00);
  // sends 60 with one of two shares taken, keeps 28, then disputes
  const p = await createPacket(db, { senderId: 70, kind: 'equal', title: 'x', total: 60_00, count: 2, passwords: [], public: false, openAt: null, ttlHours: 24 });
  assert.ok((await grab(db, p!.code, 71)).ok);
  let paid = false;
  const f = (async () => reply(200, { code: 1, out_trade_no: d.id, trade_no: '1', money: '100.00', status: paid ? 1 : 0 })) as unknown as typeof fetch;
  await Promise.all([1, 2, 3].map(() => watchDeposits(db, 'p', 's', { userId: 70, limit: 10 }, f)));
  const owed = async () => Number((await db`select owed from wallets where user_id = 70`)[0].owed);
  assert.equal(await balanceOf(db, 70), 0);
  assert.equal(await owed(), 72_00);
  // the untaken 30 comes back and goes to the debt
  await refundExpired(db); await collectOwed(db);
  assert.equal(await balanceOf(db, 70), 0);
  assert.equal(await owed(), 42_00);
  await ledgerOk(db);
  // frozen: income arrives but nothing can leave
  await mint(db, 70, 5_00);
  assert.deepEqual(await startWithdraw(db, 70, 1_00), { ok: false, reason: 'frozen' });
  assert.equal(await createPacket(db, { senderId: 70, kind: 'equal', title: 'x', total: 1_00, count: 1, passwords: [], public: false, openAt: null, ttlHours: 1 }), null);
  // dispute withdrawn: 100 back, first against the debt
  paid = true;
  await Promise.all([1, 2].map(() => watchDeposits(db, 'p', 's', { userId: 70, limit: 10 }, f)));
  assert.equal(await owed(), 0);
  assert.equal(await balanceOf(db, 70), 5_00 + 58_00);
  await ledgerOk(db);
});

test('转入: credits the net once, and only for the exact amount', { skip: !sql }, async () => {
  const db = sql!;
  const { createDeposit, getMerchant, settleDeposit } = await import('../worker/credit.ts');
  await merchantOn(db);
  await upsertUser(db, user(30));
  const d = await createDeposit(db, await getMerchant(db), 'SEC', 30, 100_00, 'https://x');
  assert.equal(d.fields.money, '100.00');
  assert.equal(await settleDeposit(db, d.id, 1_00, 't'), false);
  const r = await Promise.all(Array.from({ length: 8 }, () => settleDeposit(db, d.id, 100_00, 't')));
  assert.equal(r.filter(Boolean).length, 1);
  assert.equal(await balanceOf(db, 30), 86_00);
  await ledgerOk(db);
});

test('转出: daily cap holds under concurrency', { skip: !sql }, async () => {
  const db = sql!;
  const { startWithdraw, withdrawnToday } = await import('../worker/credit.ts');
  await merchantOn(db, 50_00);
  for (let i = 40; i < 60; i++) { await upsertUser(db, user(i)); await mint(db, i, 10_00); }
  const r = await Promise.all(Array.from({ length: 20 }, (_, i) => startWithdraw(db, 40 + i, 10_00)));
  assert.equal(r.filter((x) => x.ok).length, 5);
  assert.ok(r.every((x) => x.ok || x.reason === 'daily'));
  assert.equal(await withdrawnToday(db), 50_00);
  await ledgerOk(db);
});

test('转出: refund only when Credit says the order does not exist', { skip: !sql }, async () => {
  const db = sql!;
  const { startWithdraw, payOut, reconcile } = await import('../worker/credit.ts');
  await merchantOn(db);
  await upsertUser(db, user(61)); await mint(db, 61, 100_00);
  const run = async (post: () => Response, get: () => Response) => {
    const s = await startWithdraw(db, 61, 10_00);
    assert.ok(s.ok && s.net === 8_60);
    const f = (async (_u: any, i: any) => (i?.method === 'POST' ? post() : get())) as typeof fetch;
    return { id: s.id, r: await payOut(db, 'p', 's', { id: s.id, userId: 61, username: 'u61', gross: 10_00 }, f) };
  };
  const missing = () => reply(404, { code: -1, msg: '服务不存在或已完成' });
  // refused, and not there: refunded
  assert.equal((await run(() => reply(400, { error_msg: '已超过每日限额', data: null }), missing)).r.status, 'failed');
  assert.equal(await balanceOf(db, 61), 100_00);
  // gateway error, lookup says 404: it may still be on its way, so wait
  const w = await run(() => new Response('<html>', { status: 502 }), missing);
  assert.equal(w.r.status, 'pending');
  assert.equal(await balanceOf(db, 61), 90_00);
  // five minutes later still 404: refunded, once
  await db`update credit_orders set created_at = now() - interval '6 minutes' where id = ${w.id}`;
  const gone = (async () => missing()) as unknown as typeof fetch;
  await reconcile(db, 'p', 's', gone); await reconcile(db, 'p', 's', gone);
  assert.equal(await balanceOf(db, 61), 100_00);
  // timeout, but the lookup finds it paid: done, no refund
  let id = '';
  const s = await startWithdraw(db, 61, 10_00); assert.ok(s.ok); id = s.id;
  const f = (async (_u: any, i: any) => { if (i?.method === 'POST') throw new Error('timeout'); return reply(200, { code: 1, out_trade_no: id, trade_no: '9', money: '10.00', status: 1 }); }) as typeof fetch;
  assert.equal((await payOut(db, 'p', 's', { id, userId: 61, username: 'u61', gross: 10_00 }, f)).status, 'done');
  assert.equal(await balanceOf(db, 61), 90_00);
  await ledgerOk(db);
});

test('手速王 is the first taker, 手气王 the biggest share, earliest on a tie', { skip: !sql }, async () => {
  const db = sql!;
  const { kings } = await import('../worker/core.ts');
  for (const i of [80, 81, 82, 83]) await upsertUser(db, user(i));
  await mint(db, 80, 10_00);
  const p = await createPacket(db, { senderId: 80, kind: 'lucky', title: 'x', total: 10_00, count: 3, passwords: [], public: false, openAt: null, ttlHours: 1 });
  await db`update shares set amount = case idx when 0 then 200 when 1 then 400 else 400 end where packet_id = ${p!.id}`;
  const g = await grab(db, p!.code, 81);
  const one = await kings(db, p!.id, true);
  assert.equal(one.fastest!.username, 'u81', '手速王 from the first grab');
  assert.equal(one.luckiest!.username, 'u81', '手气王 for now');
  await grab(db, p!.code, 82); await grab(db, p!.code, 83);
  const k = await kings(db, p!.id, true);
  assert.equal(k.fastest!.username, 'u81');
  assert.equal(k.luckiest!.username, 'u82');
  assert.equal(k.luckiest!.amount, 4_00);
  assert.ok(g.ok && g.ms === k.fastest!.ms, 'the pushed time is the stored time');
  assert.equal((await kings(db, p!.id, false)).luckiest, null);
});

test('LDC 红包: pays each taker once, never touches 💧, and keeps its promises', { skip: !sql }, async () => {
  const db = sql!;
  const { createLdcPacket, grabLdc, payShare, retryPayouts, forgetSecrets } = await import('../worker/ldc.ts');
  const { reserve } = await import('../worker/credit.ts');
  for (let i = 90; i < 130; i++) await upsertUser(db, user(i));
  const base = { kind: 'equal' as const, title: 'x', passwords: [], public: false, openAt: null, ttlHours: 1 };
  assert.equal(await createLdcPacket(db, { ...base, senderId: 90, total: 10_00, count: 10 }), null, 'no 商户 yet');
  await db`insert into user_merchants (user_id, pid, secret_enc) values (90, 'pid90', 'sealed')`;
  const before = await reserve(db);
  const p = (await createLdcPacket(db, { ...base, senderId: 90, total: 10_00, count: 10 }))!;

  // A pretend Credit: each out_trade_no once, a balance, and one person without an account.
  const paid = new Map<string, number>(); let balance = 5_00, calls = 0;
  const credit = (async (u: any, i: any) => {
    if (i?.method === 'POST') {
      calls++;
      const b = JSON.parse(i.body);
      const no = (m: string) => reply(400, { error_msg: m, data: null });
      if (b.user_id === 91) return no('收款人不存在');
      if (paid.has(b.out_trade_no)) return no('duplicate key value');
      if (balance < b.amount * 100) return no('余额不足');
      balance -= b.amount * 100; paid.set(b.out_trade_no, b.user_id);
      return reply(200, { error_msg: '', data: { trade_no: '7', out_trade_no: b.out_trade_no } });
    }
    const id = new URL(String(u)).searchParams.get('out_trade_no')!;
    return paid.has(id) ? reply(200, { code: 1, out_trade_no: id, trade_no: '7', money: '1.00', status: 1 }) : reply(404, { code: -1, msg: 'x' });
  }) as typeof fetch;
  const take = async (uid: number) => {
    const g = await grabLdc(db, p.code, uid);
    if (!g.ok) return g.reason;
    return (await payShare(db, g.pid, 's', { id: g.payout, userId: uid, username: `u${uid}`, amount: g.amount }, credit)).status;
  };

  assert.equal(await take(90), 'own');
  assert.equal((await grab(db, p.code, 95)).ok, false, 'the 💧 path never takes an LDC share');
  assert.equal(await take(91), 'void');
  const [{ n }] = await db`select count(*)::int as n from shares where packet_id = ${p.id} and taker_id is null`;
  assert.equal(n, 10, 'the share of someone without Credit goes back');

  const res = await Promise.all(Array.from({ length: 5 }, (_, i) => take(100 + i)));
  assert.deepEqual(res, Array(5).fill('done'));
  assert.equal(balance, 0);
  assert.equal(await take(100), 'already');
  assert.equal(await take(110), 'failed');
  assert.equal(await take(111), 'paused');

  // topped up: the promise is kept, by the same order number, and it opens again
  const open = async () => 's';
  await db`update payouts set tried_at = now() - interval '1 hour' where status = 'failed'`;
  assert.equal((await retryPayouts(db, open, { packetId: p.id, limit: 9, waitSeconds: 40 }, credit)).done, 0);
  balance = 100_00;
  await db`update payouts set tried_at = now() - interval '1 hour' where status = 'failed'`;
  const both = await Promise.all([1, 2].map(() => retryPayouts(db, open, { packetId: p.id, limit: 9, waitSeconds: 40 }, credit)));
  assert.equal(both[0].done + both[1].done, 1);
  assert.equal(await take(111), 'done');

  // paid, but the answer was lost: found again, not paid twice
  const g = await grabLdc(db, p.code, 112); assert.ok(g.ok);
  const lost = (async (u: any, i: any) => { const r = await credit(u, i); if (i?.method === 'POST') throw new Error('timeout'); throw new Error('timeout'); }) as typeof fetch;
  assert.equal((await payShare(db, g.pid, 's', { id: g.payout, userId: 112, username: 'u112', amount: g.amount }, lost)).status, 'pending');
  await db`update payouts set tried_at = now() - interval '1 hour' where status = 'pending'`;
  assert.equal((await retryPayouts(db, open, { limit: 9, waitSeconds: 40 }, credit)).done, 1);
  assert.equal([...paid.values()].filter((u) => u === 112).length, 1);

  // over: nothing is refunded in 💧, the copied secret is erased
  await db`update packets set expires_at = now() - interval '1 second' where id = ${p.id}`;
  await refundExpired(db); await forgetSecrets(db);
  const [e] = await db`select secret_enc, refunded_at is not null as over from packets where id = ${p.id}`;
  assert.equal(e.secret_enc, null); assert.equal(e.over, true);
  assert.equal(await balanceOf(db, 90), 0);
  assert.deepEqual((await reserve(db)).total, before.total, 'the site keeps no LDC for it');
  await ledgerOk(db);
});
