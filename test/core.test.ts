// Runs against a real Postgres: DATABASE_URL=postgres://... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { readFileSync, readdirSync } from 'node:fs';
import { adjust, createPacket, grab, mint, upsertUser, balanceOf, refundExpired } from '../worker/core.ts';
import { ban, banOf, block, blocksOf, unblock } from '../worker/blocks.ts';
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

const open = async (sealed: string) => sealed;
const merchantOn = async (db: any, daily = 1200_00) => {
  await db`insert into credit_apps (pid, secret_enc) values ('p', 'x') on conflict do nothing`;
  await db`update merchant set pid = 'p', secret_enc = 'x', daily_out = ${daily}, fee_in = 14, fee_out = 14, deposit_on = true, withdraw_on = true`;
};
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
  const d = (await createDeposit(db, await getMerchant(db), 'SEC', 70, 100_00, 'https://x'))!;
  await settleDeposit(db, d.id, 100_00, 't');
  assert.equal(await balanceOf(db, 70), 88_00);
  assert.equal((await reserve(db)).total - before.total, 88_00);
  // sends 60 with one of two shares taken, keeps 28, then disputes
  const p = await createPacket(db, { senderId: 70, kind: 'equal', title: 'x', total: 60_00, count: 2, passwords: [], public: false, openAt: null, ttlHours: 24 });
  assert.ok((await grab(db, p!.code, 71)).ok);
  let paid = false;
  const f = (async () => reply(200, { code: 1, out_trade_no: d.id, trade_no: '1', money: '100.00', status: paid ? 1 : 0 })) as unknown as typeof fetch;
  await Promise.all([1, 2, 3].map(() => watchDeposits(db, open, { userId: 70, limit: 10 }, f)));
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
  await Promise.all([1, 2].map(() => watchDeposits(db, open, { userId: 70, limit: 10 }, f)));
  assert.equal(await owed(), 0);
  assert.equal(await balanceOf(db, 70), 5_00 + 58_00);
  await ledgerOk(db);
});

test('转入: credits the net once, and only for the exact amount', { skip: !sql }, async () => {
  const db = sql!;
  const { createDeposit, getMerchant, settleDeposit } = await import('../worker/credit.ts');
  await merchantOn(db);
  await upsertUser(db, user(30));
  const d = (await createDeposit(db, await getMerchant(db), 'SEC', 30, 100_00, 'https://x'))!;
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
  await reconcile(db, open, gone); await reconcile(db, open, gone);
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
  // 手气亡 while it runs, 手速亡 and 撞车 only at the end.
  assert.deepEqual([k.unluckiest?.username, k.slowest, k.twins], ['u81', null, []]);
  const end = await kings(db, p!.id, true, true);
  assert.deepEqual([end.slowest?.username, end.twins.sort()], ['u83', ['u82', 'u83']]);
  const even = await kings(db, p!.id, false, true);
  assert.deepEqual([even.unluckiest, even.slowest?.username, even.twins], [null, 'u83', []], 'equal shares: nobody is unlucky');
});

test('the sender takes part in no title, and two takers are too few to lose', { skip: !sql }, async () => {
  const db = sql!;
  const { kings } = await import('../worker/core.ts');
  for (const i of [84, 85, 86]) await upsertUser(db, user(i));
  await mint(db, 84, 10_00);
  const p = await createPacket(db, { senderId: 84, kind: 'lucky', title: 'x', total: 10_00, count: 3, passwords: [], public: false, openAt: null, ttlHours: 1 });
  await db`update shares set amount = case idx when 0 then 700 when 1 then 100 else 200 end where packet_id = ${p!.id}`;
  await grab(db, p!.code, 84);
  assert.deepEqual(await kings(db, p!.id, true), { fastest: null, luckiest: null, unluckiest: null, slowest: null, twins: [] });
  await grab(db, p!.code, 85); await grab(db, p!.code, 86);
  const k = await kings(db, p!.id, true, true);
  assert.deepEqual([k.fastest?.username, k.luckiest?.username, k.unluckiest, k.slowest], ['u85', 'u86', null, null]);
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

test('lafish 三方积分: the eleven self-test steps, races, daily limit', { skip: !sql }, async () => {
  const db = sql!;
  const { createKey, pointsBalance, pointsTransfer, pointsQuery } = await import('../worker/open.ts');
  for (let i = 200; i < 240; i++) await upsertUser(db, user(i));
  await mint(db, 200, 10_00);
  const key = (await createKey(db, 200, 'lafish', null))!;
  const send = (no: string, amount: string, to: unknown = 201, k = key) => pointsTransfer(db, k, { out_trade_no: no, to: { id: to, username: 'x' }, amount, remark: '红包站 · 新年快乐' });
  const avail = async (k = key) => ((await pointsBalance(db, k)) as any).available;

  assert.deepEqual(await pointsBalance(db, 'hb-self-test-wrong-1'), { result: 'key_invalid' });
  assert.deepEqual(await pointsBalance(db, key), { result: 'ok', account: { id: 200, username: 'u200' }, available: '1000' });
  assert.deepEqual(await pointsQuery(db, key, { out_trade_no: 'never' }), { result: 'not_found' });
  const one = await send('hbt_1', '1');
  assert.equal(one.result, 'ok'); assert.equal(one.amount, '1'); assert.deepEqual(one.to, { id: 201 });
  assert.deepEqual(await pointsQuery(db, key, { out_trade_no: 'hbt_1' }), one);
  assert.deepEqual(await send('hbt_1', '1', '201'), one);
  assert.equal(await avail(), '999');
  assert.deepEqual(await send('hbt_1', '2'), { result: 'conflict' });
  assert.deepEqual(await send('hbt_9', '1', 9007199254000123), { result: 'no_recipient' });
  assert.deepEqual(await pointsQuery(db, key, { out_trade_no: 'hbt_9' }), { result: 'not_found' });
  assert.deepEqual(await send('hbt_10', '9007199254740991'), { result: 'insufficient' });
  assert.deepEqual(await pointsQuery(db, key, { out_trade_no: 'hbt_10' }), { result: 'not_found' });
  assert.equal((await send('hbt_self', '5', 200)).result, 'ok');
  assert.equal(await avail(), '999', 'to oneself: nothing moves');
  for (const bad of ['0', '-1', '1.5', '01', 1, null]) assert.equal((await send('hbt_b', bad as any)).result, 'bad_request');

  // the same number many times at once, by two keys of one account: one transfer
  const key2 = (await createKey(db, 200, 'other', null))!;
  const same = await Promise.all(Array.from({ length: 12 }, (_, i) => send('race', '10', 202, i % 2 ? key : key2)));
  assert.equal(new Set(same.map((r) => r.trade_no)).size, 1); assert.ok(same.every((r) => r.result === 'ok'));
  assert.equal(await avail(), '989');
  // more than there is
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => send(`m${i}`, '100', 210 + i)));
  assert.equal(many.filter((r) => r.result === 'ok').length, 9);
  assert.equal(many.filter((r) => r.result === 'insufficient').length, 3);
  assert.equal(await balanceOf(db, 200), 89);

  await mint(db, 200, 100_00);
  const small = (await createKey(db, 200, 'small', 50))!;
  assert.equal(await avail(small), '50');
  assert.equal((await send('self_lim', '1', 200, small)).result, 'ok');
  assert.equal(await avail(small), '50', 'to oneself does not use up the daily limit (step 7)');
  const lim = await Promise.all(Array.from({ length: 8 }, (_, i) => send(`l${i}`, '10', 230, small)));
  assert.equal(lim.filter((r) => r.result === 'ok').length, 5);
  assert.equal(await avail(small), '0');
  await db`update api_keys set revoked_at = now() where name = 'small'`;
  assert.deepEqual(await pointsBalance(db, small), { result: 'key_invalid' });

  // two people paying each other at once must not deadlock
  await mint(db, 201, 10_00);
  const back = (await createKey(db, 201, 'b', null))!;
  const cross = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? send(`x${i}`, '1', 201) : send(`x${i}`, '1', 200, back))));
  assert.ok(cross.every((r) => r.result === 'ok'));
  await db`update wallets set owed = 1 where user_id = 200`;
  assert.equal(await avail(), '0');
  assert.equal((await send('frozen', '1')).result, 'insufficient');
  await db`update wallets set owed = 0 where user_id = 200`;
  await ledgerOk(db);
});

test('收款应用: sign, pay once, notify until heard, refund once', { skip: !sql }, async () => {
  const db = sql!;
  const { cancelOrder, submitOrder, payOrder, refundOrder, sendNotifies, wayBack, appOf, readUrl } = await import('../worker/open.ts');
  const { epaySign, epayVerify } = await import('../worker/credit.ts');
  const self = 'https://drip.abnt.it', open = async (s: string) => s;
  for (const i of [300, 301, 302]) await upsertUser(db, user(i));
  await mint(db, 301, 10_00);
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc) values ('p1', 300, '小店', 'https://shop.test/', 'https://shop.test/n?a=1', 'https://shop.test/back', 'sec')`;
  const order = (x: Record<string, string>, secret = 'sec') => {
    const q: Record<string, string> = { pid: 'p1', type: 'epay', out_trade_no: 'A1', name: '贴纸', money: '3', ...x };
    return submitOrder(db, open, { ...q, sign: epaySign(q, secret), sign_type: 'MD5' }, self);
  };
  assert.equal((await order({}, 'nope')).ok, false);
  assert.equal((await order({ money: '-1' })).ok, false);
  assert.equal((await order({ return_url: 'javascript:alert(1)' })).ok, false);
  assert.equal(readUrl('https://drip.abnt.it/api', self), null);
  const a = await order({ type: 'drip' }); assert.ok(a.ok);
  assert.deepEqual(await order({ type: 'drip' }), a, 'sent twice: one order');
  assert.equal((await order({ money: '4' })).ok, false);

  assert.equal(await payOrder(db, a.id, 302), 'balance');
  const r = await Promise.all(Array.from({ length: 6 }, () => payOrder(db, a.id, 301)));
  assert.equal(r.filter((x) => x === 'ok').length, 1); assert.equal(r.filter((x) => x === 'done').length, 5);
  assert.equal(await balanceOf(db, 301), 7_00); assert.equal(await balanceOf(db, 300), 3_00);
  assert.equal(await wayBack(db, open, a.id, 302), null, 'only the payer gets the signed way back');
  const b = Object.fromEntries(new URL((await wayBack(db, open, a.id, 301))!).searchParams);
  assert.ok(epayVerify(b, 'sec')); assert.equal(b.money, '3.00'); assert.equal(b.out_trade_no, 'A1');
  assert.equal(b.type, 'drip', 'the shop gets back what it called this');

  let calls: string[] = [];
  const f = (body: string, status = 200) => (async (u: any) => { calls.push(String(u)); return new Response(body, { status }); }) as typeof fetch;
  await sendNotifies(db, open, { limit: 9 }, f('oops', 500));
  let [n] = await db`select notified_at, notify_note, notify_next > now() as later from pay_orders where id = ${a.id}`;
  assert.equal(n.notified_at, null); assert.equal(n.later, true); assert.match(n.notify_note, /500/);
  assert.equal(await sendNotifies(db, open, { limit: 9 }, f('success')), 0, 'waits its turn');
  await sendNotifies(db, open, { id: a.id, limit: 1 }, f('Success'));
  [n] = await db`select notified_at, notify_next from pay_orders where id = ${a.id}`;
  assert.ok(n.notified_at); assert.equal(n.notify_next, null);
  const got = Object.fromEntries(new URL(calls[1]).searchParams);
  assert.equal(got.a, '1', 'the url keeps its own query'); delete got.a; assert.ok(epayVerify(got, 'sec'));

  assert.equal(await appOf(db, open, 'p1', 'wrong'), null); assert.equal(await appOf(db, open, 'p1', 'sec'), 'p1');
  assert.equal(await refundOrder(db, 'p1', a.id, 1_00), 'amount');
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => refundOrder(db, 'p1', a.id, 3_00))), ['ok', 'ok', 'ok']);
  assert.equal(await balanceOf(db, 301), 10_00); assert.equal(await balanceOf(db, 300), 0);
  assert.equal(await payOrder(db, a.id, 301), 'done', 'a refunded order cannot be paid again');

  const c = await order({ out_trade_no: 'A2' }); assert.ok(c.ok);
  await db`update pay_orders set expires_at = now() - interval '1 second' where id = ${c.id}`;
  assert.equal(await payOrder(db, c.id, 301), 'expired');
  assert.equal(await cancelOrder(db, c.id), 'expired');
  await order({ out_trade_no: 'A2' });
  // 取消: not payable by anybody, until it is undone or ordered again. A paid one stays paid.
  assert.equal(await cancelOrder(db, c.id), 'ok'); assert.equal(await cancelOrder(db, c.id), 'ok');
  assert.equal(await payOrder(db, c.id, 301), 'expired'); assert.equal(await balanceOf(db, 301), 10_00);
  assert.equal(await cancelOrder(db, c.id, true), 'ok'); assert.equal(await cancelOrder(db, c.id), 'ok');
  assert.equal((await order({ out_trade_no: 'A2' })).ok, true); assert.equal((await db`select cancelled_at from pay_orders where id = ${c.id}`)[0].cancelled_at, null, 'ordered again');
  assert.equal(await cancelOrder(db, a.id), 'done'); assert.equal(await cancelOrder(db, 'nope'), 'missing');
  const both = await order({ out_trade_no: 'A3' }); assert.ok(both.ok);
  const [p, q] = await Promise.all([payOrder(db, both.id, 301), cancelOrder(db, both.id)]);
  assert.ok((p === 'ok' && q === 'done') || (p === 'expired' && q === 'ok'), `${p} ${q}`);
  await db`update pay_apps set closed_at = now() where pid = 'p1'`;
  assert.equal(await payOrder(db, c.id, 301), 'missing');
  await ledgerOk(db);
});

test('争议追踪: the 💧 is frozen in whoever holds it, all of it, everywhere', { skip: !sql }, async () => {
  const db = sql!;
  const { traceDisputes, heldFor, noticesFor } = await import('../worker/trace.ts');
  const { createDeposit, getMerchant, settleDeposit, takeBack, giveBack, collectOwed, startWithdraw, failWithdraw } = await import('../worker/credit.ts');
  const { createKey, pointsTransfer, pointsBalance, payOrder, refundOrder } = await import('../worker/open.ts');
  await db`update merchant set pid = 'p', secret_enc = 'x', deposit_on = true, withdraw_on = true, daily_out = 100000000, fee_in = 12`;
  for (let i = 400; i < 480; i++) await upsertUser(db, user(i));
  const m = await getMerchant(db);
  const deposit = async (uid: number, gross: number) => { const d = (await createDeposit(db, m, 's', uid, gross, 'https://x'))!; assert.ok(await settleDeposit(db, d.id, gross, 't')); return d.id; };
  const keys = new Map<number, string>(); let n = 0;
  const keyOf = async (u: number) => keys.get(u) ?? keys.set(u, (await createKey(db, u, 'k', null))!).get(u)!;
  const pay = async (from: number, to: number, amount: number) =>
    (await pointsTransfer(db, await keyOf(from), { out_trade_no: `tr${n++}`, to: { id: to }, amount: String(amount) })).result;
  const of = async (payer: number) => (await traceDisputes(db)).find((c) => c.userId === payer)!;
  const out = async (u: number, x: number) => { const r = await startWithdraw(db, u, x); return r.ok ? 'ok' : r.reason; };
  const base = { title: 'x', passwords: [], public: false, openAt: null, ttlHours: 1 };

  // They still have it: taken straight from their wallet, nobody else is touched.
  await mint(db, 470, 100_00);
  const own = await deposit(470, 30_00);
  assert.equal(await pay(470, 471, 20_00), 'ok');
  assert.ok(await takeBack(db, own));
  assert.equal(await balanceOf(db, 470), 76_40); assert.equal(await heldFor(db, 471), 0);

  // 400 → 401 → a 红包 split between 402 and 403 → 402 passes theirs on to 404
  const id = await deposit(400, 100_00); // 88.00 arrives
  await mint(db, 402, 5_00); await mint(db, 404, 7_00);
  assert.equal(await pay(400, 401, 88_00), 'ok');
  const pk = (await createPacket(db, { ...base, senderId: 401, kind: 'equal', total: 88_00, count: 2 }))!;
  for (const u of [402, 403]) assert.ok((await grab(db, pk.code, u)).ok);
  assert.equal(await pay(402, 404, 44_00), 'ok');
  assert.equal(await out(403, 40_00), 'ok');                        // gone before the dispute
  const f = await startWithdraw(db, 404, 1_00); assert.ok(f.ok); await failWithdraw(db, f.id, 'x'); // came back
  assert.equal(await heldFor(db, 404), 0, 'nothing disputed, nothing frozen');

  assert.ok(await takeBack(db, id));
  const c = await of(400);
  assert.equal(c.disputed, 88_00); assert.equal(c.owed, 100_00);
  assert.deepEqual(c.holders.map((h) => [h.userId, h.here, h.gone, h.held]).sort(), [[403, 4_00, 40_00, 4_00], [404, 44_00, 0, 44_00]]);
  assert.deepEqual(c.holders.find((h) => h.userId === 404)!.path, [400, 401, 402, 404]);
  assert.equal(await heldFor(db, 402), 0, 'passed on: the middleman is free');
  const [note] = await noticesFor(db, 404);
  assert.equal(note.payer, 'u400'); assert.deepEqual(note.via, ['u402']); assert.equal((await noticesFor(db, 402)).length, 0);
  assert.equal((await noticesFor(db, 403))[0].packets[0].code, pk.code);

  // 404 has 51.00, 44.00 of it frozen: no 转出, no transfer, no 红包 beyond the other 7.00
  assert.equal(((await pointsBalance(db, await keyOf(404))) as any).available, '700');
  assert.equal(await out(404, 8_00), 'held'); assert.equal(await out(404, 60_00), 'balance');
  assert.equal(await pay(404, 405, 8_00), 'insufficient');
  assert.equal(await createPacket(db, { ...base, senderId: 404, kind: 'equal', total: 8_00, count: 1 }, await heldFor(db, 404)), null);
  assert.equal(await out(404, 1_00), 'ok');
  assert.equal(await pay(404, 405, 2_00), 'ok');
  assert.ok(await createPacket(db, { ...base, senderId: 404, kind: 'equal', total: 4_00, count: 1 }, await heldFor(db, 404)));
  assert.equal(await heldFor(db, 404), 44_00, 'spending their own does not loosen the freeze');
  assert.equal(await heldFor(db, 405), 0, 'and does not freeze whoever they paid');
  assert.equal(await pay(404, 405, 1), 'insufficient');

  await db`update credit_orders set released_at = now() where id = ${id}`;
  assert.equal(await heldFor(db, 404), 0);
  await db`update credit_orders set released_at = null where id = ${id}`;
  // The payer pays it back: free again.
  await mint(db, 400, 100_00); await collectOwed(db);
  assert.equal(await heldFor(db, 404), 0);

  // The owner refuses the dispute at Credit.
  const id2 = await deposit(410, 100_00);
  const big = (await createPacket(db, { ...base, senderId: 410, kind: 'equal', total: 88_00, count: 50 }))!;
  for (let i = 0; i < 50; i++) assert.ok((await grab(db, big.code, 415 + i)).ok);
  assert.ok(await takeBack(db, id2));
  assert.equal((await of(410)).holders.reduce((a, h) => a + h.held, 0), 88_00, 'scattered over 50 people: all of it is frozen');
  assert.ok(await giveBack(db, id2, true));
  assert.equal(await heldFor(db, 420), 0);
  const { watchDeposits } = await import('../worker/credit.ts');
  await watchDeposits(db, open, { userId: 410, limit: 9 }, (async () => { throw new Error('must not ask again'); }) as any);

  // round and round between two people
  const id3 = await deposit(411, 100_00);
  for (let i = 0; i < 5; i++) { await pay(411, 412, 88_00); await pay(412, 411, 88_00); }
  await pay(411, 412, 88_00);
  assert.ok(await takeBack(db, id3));
  assert.equal(await heldFor(db, 412), 88_00);

  // A seller is told which order to undo, and refunding it is allowed and unfreezes them.
  const id4 = await deposit(465, 100_00);
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc) values ('p2', 466, '节点', 'https://n.test/', 'https://n.test/n', 'https://n.test/b', 'sec')`;
  await db`insert into pay_orders (id, pid, out_trade_no, name, amount, notify_url, return_url, expires_at) values ('o2', 'p2', 'N7', '一个月', 8800, 'https://n.test/n', 'https://n.test/b', now() + interval '1 hour')`;
  assert.equal(await payOrder(db, 'o2', 465), 'ok');
  assert.ok(await takeBack(db, id4)); await mint(db, 466, 50_00);
  const [sale] = await noticesFor(db, 466);
  assert.equal(sale.held, 88_00); assert.equal(sale.orders[0].no, 'N7'); assert.equal(sale.orders[0].buyer, 'u465');
  assert.equal(await refundOrder(db, 'p2', 'o2', 88_00), 'ok'); await collectOwed(db);
  assert.equal(await heldFor(db, 466), 0); assert.equal(await balanceOf(db, 466), 50_00, 'the fee the payer lost is not the seller\'s to cover');

  await db`update wallets set owed = 0`;
  await ledgerOk(db);
});

test('收款争议: frozen while open, silence refunds, a seller without 💧 pays when they have it', { skip: !sql }, async () => {
  const db = sql!;
  const { payOrder, openDispute, withdrawDispute, refuseDispute, refundSilent } = await import('../worker/open.ts');
  const { heldFor } = await import('../worker/trace.ts');
  for (const i of [500, 501, 502]) await upsertUser(db, user(i));
  await mint(db, 501, 100_00);
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc) values ('p3', 500, 's', 'https://n.test/', 'https://n.test/n', 'https://n.test/b', 'sec')`;
  let k = 0;
  const buy = async (payer = 501) => {
    const id = `d${k++}`;
    await db`insert into pay_orders (id, pid, out_trade_no, name, amount, notify_url, return_url, expires_at) values (${id}, 'p3', ${id}, 'x', 1000, 'https://n.test/n', 'https://n.test/b', now() + interval '1 hour')`;
    assert.equal(await payOrder(db, id, payer), 'ok'); return id;
  };
  const a = await buy();
  assert.equal(await openDispute(db, a, 502, 'not mine'), false);
  assert.equal(await openDispute(db, a, 501, '没发货'), true);
  assert.equal(await openDispute(db, a, 501, 'again'), false);
  assert.equal(await heldFor(db, 500), 10_00);
  assert.equal(await withdrawDispute(db, a, 502), false); assert.equal(await withdrawDispute(db, a, 501), true);
  assert.equal(await heldFor(db, 500), 0);
  assert.equal(await openDispute(db, a, 501, '还是没发'), true);
  assert.equal(await refuseDispute(db, a, 501, 'x'), false, 'only the seller refuses'); assert.equal(await refuseDispute(db, a, 500, '发了'), true);
  assert.equal(await heldFor(db, 500), 0); assert.equal(await openDispute(db, a, 501, 'third'), false, 'refused is final');

  const b = await buy();
  await db`update pay_orders set paid_at = now() - interval '8 days' where id = ${b}`;
  assert.equal(await openDispute(db, b, 501, 'late'), false);

  // The seller spends everything, then says nothing for a week.
  const c = await buy();
  await adjust(db, 500, -(await balanceOf(db, 500)), 'spent');
  assert.equal(await openDispute(db, c, 501, 'c'), true);
  assert.equal(await refundSilent(db, 10), 0, 'not due yet');
  await db`update pay_orders set dispute_at = now() - interval '8 days' where id = ${c}`;
  assert.equal(await refundSilent(db, 10), 0, 'nothing to take');
  await mint(db, 500, 4_00); assert.equal(await refundSilent(db, 10), 0);
  assert.equal(await createPacket(db, { senderId: 500, kind: 'equal', title: 'x', total: 1_00, count: 1, passwords: [], public: false, openAt: null, ttlHours: 1 }, await heldFor(db, 500)), null, 'new income is frozen for it');
  await mint(db, 500, 6_00);
  const before = await balanceOf(db, 501);
  assert.equal(await refundSilent(db, 10), 1);
  assert.equal(await balanceOf(db, 501), before + 10_00); assert.equal(await balanceOf(db, 500), 0); assert.equal(await heldFor(db, 500), 0);
  await ledgerOk(db);
});

test('私信: one letter an event, spoken as real SMTP, spaced, capped, only to relay addresses', { skip: !sql }, async () => {
  const db = sql!;
  const { writeLetters, sendLetters, DAILY } = await import('../worker/letters.ts');
  const { openDispute, refuseDispute, payOrder } = await import('../worker/open.ts');
  const open = async (s: string) => s;
  // A pretend mail server. `rcpt` decides about an address.
  const got: { to: string; raw: string }[] = []; let dials = 0, auth = '', rcpt = (_: string) => '250 ok';
  const dial = () => {
    dials++;
    let out!: ReadableStreamDefaultController<Uint8Array>, buf = '', data = false, to = '';
    const say = (s: string) => { const b = new TextEncoder().encode(s + '\r\n'); out.enqueue(b.slice(0, 5)); out.enqueue(b.slice(5)); }; // in pieces, as a network does
    return {
      readable: new ReadableStream<Uint8Array>({ start(c) { out = c; say('220 hi'); } }),
      writable: new WritableStream<Uint8Array>({ write(chunk) {
        buf += new TextDecoder().decode(chunk);
        for (;;) {
          const end = data ? '\r\n.\r\n' : '\r\n', i = buf.indexOf(end);
          if (i < 0) return;
          const line = buf.slice(0, i); buf = buf.slice(i + end.length);
          if (data) { got.push({ to, raw: line }); data = false; say('250 queued'); }
          else if (line.startsWith('EHLO')) say('250-mail\r\n250-SIZE 1\r\n250 AUTH PLAIN');
          else if (line.startsWith('AUTH')) { auth = Buffer.from(line.split(' ')[2], 'base64').toString(); say('235 ok'); }
          else if (line.startsWith('RCPT')) { to = line.slice(9, -1); say(rcpt(to)); }
          else if (line === 'DATA') { data = true; say('354 go'); }
          else say('250 ok');
        }
      } }),
    };
  };
  const send = (gap = 0) => sendLetters(db, open, dial, 'me@linux.do', 'tok', gap);
  for (const i of [600, 601]) await upsertUser(db, user(i));
  await mint(db, 601, 100_00);
  await db`update users set mail_enc = 'aa.bb+' || id || '@privaterelay.linux.do' where id in (600, 601)`;
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc) values ('p6', 600, '小店', 'https://n.test/', 'https://n.test/n', 'https://n.test/b', 'sec')`;
  const buy = async (id: string) => {
    await db`insert into pay_orders (id, pid, out_trade_no, name, amount, notify_url, return_url, expires_at) values (${id}, 'p6', ${id}, 'x', 100, 'https://n.test/n', 'https://n.test/b', now() + interval '1 hour')`;
    assert.equal(await payOrder(db, id, 601), 'ok'); assert.ok(await openDispute(db, id, 601, '骂人的话'));
  };
  await buy('L1');
  await writeLetters(db, 'https://drip.abnt.it'); await writeLetters(db, 'https://drip.abnt.it');
  assert.equal(await send(), 1); assert.equal(await send(), 0, 'once');
  assert.equal(auth, '\0me@linux.do\0tok'); assert.equal(got[0].to, 'aa.bb+600@privaterelay.linux.do');
  const head = got[0].raw.split('\r\n\r\n')[0], text = Buffer.from(got[0].raw.split('\r\n\r\n')[2].split('\r\n--')[0], 'base64').toString();
  const title = [...head.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)].map((m) => Buffer.from(m[1], 'base64').toString()).join('');
  assert.equal(title, 'Drip：买家发起了争议，7 天内要处理'); assert.ok(head.split('\r\n').every((l) => !l.includes('=?') || l.length <= 76));
  assert.match(text, /L1/); assert.match(text, /自动发的/); assert.ok(!text.includes('骂人'), 'nobody\'s words travel under the owner\'s name');

  // the end, for the buyer; and the gap
  assert.ok(await refuseDispute(db, 'L1', 600, 'no'));
  await writeLetters(db, 'https://x'); const t0 = Date.now();
  assert.equal(await send(700), 1); assert.ok(Date.now() - t0 > 400, 'waits for the gap since the last one'); assert.match(got[1].to, /601/);

  // full for the day at the server: kept for later; a refused address: given up
  await buy('L2'); await writeLetters(db, 'https://x');
  rcpt = () => '450 4.2.1 too many emails too fast';
  assert.equal(await send(), 0);
  let [l] = await db`select status, note, next_at > now() as later from letters order by id desc limit 1`;
  assert.equal(l.status, 'waiting'); assert.equal(l.later, true); assert.match(l.note, /too many/);
  rcpt = () => '550 no such user';
  await db`update letters set next_at = now() where status = 'waiting'`; await send();
  [l] = await db`select status from letters order by id desc limit 1`; assert.equal(l.status, 'failed');
  rcpt = () => '250 ok';

  // switched off, or a real address: nothing
  await db`update users set letters = false where id = 600`; await buy('L3'); await writeLetters(db, 'https://x'); assert.equal(await send(), 0);
  await db`update users set letters = true, mail_enc = 'me@gmail.com' where id = 600`; await writeLetters(db, 'https://x');
  const n = got.length; assert.equal(await send(), 0); assert.equal(got.length, n);
  // the day's allowance
  await db`insert into letters (user_id, key, title, body, status, sent_at) select 601, 'f' || i, 't', 'b', 'sent', now() from generate_series(1, ${DAILY}) i`;
  await db`insert into letters (user_id, key, title, body) values (601, 'last', 't', 'b')`;
  const d = dials; assert.equal(await send(), 0); assert.equal(dials, d);
});

test('a grab still finishing when the packet expires is not refunded as well', { skip: !sql }, async () => {
  const db = sql!;
  for (const id of [701, 702]) await upsertUser(db, user(id));
  await mint(db, 701, 10_00);
  const p = await createPacket(db, { senderId: 701, kind: 'equal', title: 't', total: 10_00, count: 1, passwords: [], public: false, openAt: null, ttlHours: 1 } as any);
  assert.ok(p);
  // Every wallet update waits here, so the grab hangs after taking its share, before it commits.
  const lock = await db.reserve();
  await lock`begin`; await lock`select 1 from wallets where user_id = 702 for update`;
  const taking = grab(db, p.code, 702);
  await new Promise((ok) => setTimeout(ok, 200));
  await db`update packets set expires_at = now() where id = ${p.id}`;
  const refunding = refundExpired(db);
  await new Promise((ok) => setTimeout(ok, 200));
  await lock`commit`; lock.release();
  assert.ok((await taking).ok); await refunding; await refundExpired(db);
  assert.equal(await balanceOf(db, 702), 10_00);
  assert.equal(await balanceOf(db, 701), 0);
  const [left] = await db`select refunded_at is not null as closed from packets where id = ${p.id}`;
  assert.ok(left.closed);
});

test('unpaid 转入 cannot delay looking up a 转出, and each order is asked of its own app', { skip: !sql }, async () => {
  const db = sql!;
  const { createDeposit, getMerchant, settleDeposit, startWithdraw, reconcile, watchDeposits, rememberApp, unpaidDeposits } = await import('../worker/credit.ts');
  await merchantOn(db, 100000_00);
  await upsertUser(db, user(710)); await upsertUser(db, user(711)); await mint(db, 710, 50_00);
  await db`update credit_orders set status = 'failed' where status = 'pending'`;
  await db`insert into credit_orders (id, user_id, dir, gross, net, pid, created_at) select 'junk' || i, 711, 'in', 100, 86, 'p', now() - interval '2 hours' from generate_series(1, 200) i`;
  const s = await startWithdraw(db, 710, 10_00); assert.ok(s.ok);
  await db`update credit_orders set created_at = now() - interval '6 minutes' where id = ${s.id}`;
  const m = await getMerchant(db);
  const d = (await createDeposit(db, m, 'x', 710, 100_00, 'https://x'))!; assert.ok(await settleDeposit(db, d.id, 100_00, 't'));
  assert.equal(await unpaidDeposits(db, 711), 0); // only the last hour counts
  // Another app takes over.
  await db`update merchant set pid = 'p2', secret_enc = 'y'`; await rememberApp(db);
  const asked: string[] = [];
  const f = (async (u: string) => {
    const q = new URL(u).searchParams, id = q.get('out_trade_no')!;
    asked.push(`${q.get('pid')}:${q.get('key')}:${id}`);
    return id === s.id ? new Response('{"code":-1}', { status: 404 }) : Response.json({ code: 1, out_trade_no: id, status: 0, money: '100.00', trade_no: 't' });
  }) as any;
  await reconcile(db, open, f);
  assert.equal(asked[0], `p:x:${s.id}`);
  assert.equal((await db`select status from credit_orders where id = ${s.id}`)[0].status, 'failed');
  await watchDeposits(db, open, { userId: 710, limit: 5 }, f);
  assert.ok(asked.includes(`p:x:${d.id}`));
  assert.equal((await db`select status from credit_orders where id = ${d.id}`)[0].status, 'disputed');
  await db`update merchant set pid = 'p', secret_enc = 'x'`;
});

const basic = (senderId: number, total: number, count: number, more: object = {}) =>
  ({ senderId, kind: 'equal', title: 't', total, count, passwords: [], public: false, openAt: null, ttlHours: 1, ...more }) as any;

test('one requestId makes one 红包, however often and however fast it arrives', { skip: !sql }, async () => {
  const db = sql!;
  const { sendPacket } = await import('../worker/tokens.ts');
  await upsertUser(db, user(720)); await mint(db, 720, 10_00);
  const go = (id: string, total = 6_00) => sendPacket(db, basic(720, total, 2), { request: { id, body: { total } } });
  const all = await Promise.all(Array.from({ length: 12 }, () => go('same-request')));
  assert.ok(all.every((r) => r.ok), JSON.stringify(all));
  assert.equal(new Set(all.map((r) => r.ok && r.code)).size, 1);
  assert.equal(all.filter((r) => r.ok && !r.again).length, 1);
  assert.equal(await balanceOf(db, 720), 4_00);
  assert.deepEqual(await go('same-request', 3_00), { ok: false, reason: 'conflict' });
  assert.deepEqual(await go('another-one'), { ok: false, reason: 'balance' });
  await mint(db, 720, 10_00);
  assert.ok((await go('another-one')).ok); // a refusal made nothing, so the number is still free
});

test('令牌: opens only its routes, keeps its daily limit under a rush, stops when deleted', { skip: !sql }, async () => {
  const db = sql!;
  const { allowed, createToken, readToken, sendPacket, sentToday, MAX_TOKENS } = await import('../worker/tokens.ts');
  for (const [m, path] of [['GET', '/api/me'], ['GET', '/api/packets/abcd1234'], ['POST', '/api/packets/abcd1234/grab'], ['POST', '/api/packets']]) assert.ok(allowed(m, path), path);
  for (const [m, path] of [['POST', '/api/credit/withdraw'], ['POST', '/api/tokens'], ['POST', '/api/keys'], ['GET', '/api/connect'], ['POST', '/api/packets/x/close'], ['POST', '/api/packets/x/passwords'], ['POST', '/api/admin/adjust'], ['GET', '/api/packets/x/live'], ['DELETE', '/api/me'], ['POST', '/api/merchant'], ['POST', '/api/packets/../credit/withdraw/grab']]) assert.ok(!allowed(m, path), path);
  await upsertUser(db, user(730)); await mint(db, 730, 100_00);
  const looks = (await readToken(db, (await createToken(db, 730, 'looks', null))!))!;
  const raw = (await createToken(db, 730, 'hb', 10_00))!;
  const sends = (await readToken(db, raw))!;
  assert.equal(sends.userId, 730);
  assert.equal(await readToken(db, raw.slice(0, -1) + (raw.endsWith('0') ? '1' : '0')), null);
  const go = (token: any, id: string) => sendPacket(db, basic(730, 3_00, 1), { token, request: { id, body: {} } });
  assert.deepEqual(await go(looks, 'req-looks'), { ok: false, reason: 'no_token' });
  const rush = await Promise.all(Array.from({ length: 10 }, (_, i) => go(sends, `req-rush-${i}`)));
  assert.equal(rush.filter((r) => r.ok).length, 3);
  assert.ok(rush.every((r) => r.ok || r.reason === 'limit'));
  assert.equal(await sentToday(db, sends.id), 9_00);
  assert.equal(await balanceOf(db, 730), 91_00);
  const again = await go(sends, `req-rush-${rush.findIndex((r) => r.ok)}`);
  assert.ok(again.ok && again.again); // over the limit now, but nothing new is sent
  await db`update tokens set revoked_at = now() where id = ${sends.id}`;
  assert.equal(await readToken(db, raw), null);
  assert.deepEqual(await go(sends, 'req-late'), { ok: false, reason: 'no_token' }); // read before it was deleted
  for (let i = 0; i < MAX_TOKENS; i++) await createToken(db, 730, 'x', null);
  assert.equal(await createToken(db, 730, 'one too many', null), null);
});

test('the sender decides who may grab: trust level, and whether programs may', { skip: !sql }, async () => {
  const db = sql!;
  const { createToken, readToken } = await import('../worker/tokens.ts');
  await upsertUser(db, user(740)); await mint(db, 740, 10_00);
  await upsertUser(db, { ...user(741), trust_level: 1 }); await upsertUser(db, { ...user(742), trust_level: 2 });
  const token = (await readToken(db, (await createToken(db, 742, 'hb', null))!))!.id;
  const p = (await createPacket(db, basic(740, 3_00, 3, { minLevel: 2, tokensOk: false })))!;
  assert.deepEqual(await grab(db, p.code, 741), { ok: false, reason: 'level' });
  assert.deepEqual(await grab(db, p.code, 742, null, token), { ok: false, reason: 'token' });
  assert.ok((await grab(db, p.code, 742)).ok);
  await upsertUser(db, { ...user(741), trust_level: 2 }); // logged in again after going up
  assert.ok((await grab(db, p.code, 741)).ok);
  const open = (await createPacket(db, basic(740, 1_00, 1)))!;
  assert.ok((await grab(db, open.code, 742, null, token)).ok);
  assert.equal((await db`select token_id from shares where packet_id = ${open.id}`)[0].token_id, token);
});

test('ending a 红包 early while people grab: every 分 goes to exactly one of them', { skip: !sql }, async () => {
  const db = sql!;
  const { closePacket } = await import('../worker/core.ts');
  await upsertUser(db, user(750)); await mint(db, 750, 100_00);
  for (let i = 0; i < 40; i++) await upsertUser(db, user(7500 + i));
  const p = (await createPacket(db, basic(750, 40_00, 40)))!;
  assert.equal(await closePacket(db, p.code, 7500), 'missing'); // not theirs
  const grabs = Array.from({ length: 40 }, (_, i) => new Promise((ok) => setTimeout(ok, i)).then(() => grab(db, p.code, 7500 + i)));
  await new Promise((ok) => setTimeout(ok, 12));
  const [ends, ...rs] = await Promise.all([Promise.all([closePacket(db, p.code, 750), closePacket(db, p.code, 750), refundExpired(db)]), ...grabs]);
  assert.deepEqual([ends[0], ends[1]].filter((x) => x === 'ok').length <= 1, true);
  const took = rs.filter((r) => r.ok).length;
  assert.equal(await balanceOf(db, 750), 100_00 - took * 1_00);
  assert.ok(rs.every((r) => r.ok || r.reason === 'expired'), JSON.stringify(rs.filter((r) => !r.ok)));
  assert.equal(await closePacket(db, p.code, 750), 'over');
  const [sum] = await db`select (select sum(balance) from wallets)::bigint as w, (select sum(delta) from ledger)::bigint as l, (select coalesce(sum(s.amount), 0) from shares s join packets p on p.id = s.packet_id where s.taker_id is null and p.refunded_at is null and p.currency = 'drip')::bigint as open`;
  assert.equal(sum.w, sum.l);
});

test('黑名单 and 封禁: kept out of 💧 and LDC 红包, cannot send or use a 密钥, and all of it comes undone', { skip: !sql }, async () => {
  const db = sql!;
  const { createLdcPacket, grabLdc } = await import('../worker/ldc.ts');
  const { createKey, pointsBalance, pointsTransfer } = await import('../worker/open.ts');
  const [A, B, C] = [9701, 9702, 9703];
  for (const id of [A, B, C]) await upsertUser(db, user(id));
  await mint(db, A, 50_00); await mint(db, B, 50_00);
  const pk = (senderId: number) => createPacket(db, { senderId, kind: 'equal', title: 'x', total: 4_00, count: 4, passwords: [], public: false, openAt: null, ttlHours: 1 });

  assert.equal(await block(db, A, 'nobody'), 'missing');
  assert.equal(await block(db, A, `u${A}`), 'self');
  assert.equal(await block(db, A, `U${B}`), 'ok');
  assert.equal(await block(db, A, `u${B}`), 'ok'); // twice is once
  assert.deepEqual((await blocksOf(db, A)).map((r) => Number(r.id)), [B]);
  const mine = (await pk(A))!, theirs = (await pk(B))!;
  assert.deepEqual(await grab(db, mine.code, B), { ok: false, reason: 'blocked' });
  assert.equal((await grab(db, mine.code, C)).ok, true);
  assert.equal((await grab(db, theirs.code, A)).ok, true); // one way only
  await db`insert into user_merchants (user_id, pid, secret_enc) values (${A}, 'p', 's'), (${B}, 'p', 's')`;
  const ldc = (id: number) => createLdcPacket(db, { senderId: id, kind: 'equal', title: 'x', total: 4_00, count: 4, passwords: [], public: false, openAt: null, ttlHours: 1 });
  const l = (await ldc(A))!;
  assert.deepEqual(await grabLdc(db, l.code, B), { ok: false, reason: 'blocked' });
  await unblock(db, A, B);
  assert.equal((await grab(db, mine.code, B)).ok, true);

  const key = (await createKey(db, B, 'k', null))!;
  assert.notEqual((await pointsBalance(db, key)).available, '0');
  const had = await balanceOf(db, B);
  assert.equal(await ban(db, B, '脚本'), true);
  assert.equal(await ban(db, 999999, 'x'), false);
  await upsertUser(db, user(B)); // logging in again changes nothing
  assert.deepEqual(await banOf(db, B), { reason: '脚本' });
  const other = (await pk(A))!;
  assert.deepEqual(await grab(db, other.code, B), { ok: false, reason: 'banned' });
  assert.deepEqual(await grabLdc(db, l.code, B), { ok: false, reason: 'banned' });
  assert.equal(await pk(B), null);
  assert.equal(await ldc(B), null);
  assert.equal((await pointsBalance(db, key)).available, '0');
  assert.equal((await pointsTransfer(db, key, { to: { id: C }, amount: '100', out_trade_no: 'ban1' })).result, 'insufficient');
  assert.equal(await balanceOf(db, B), had);
  await ban(db, B, null);
  assert.equal((await grab(db, other.code, B)).ok, true);
  assert.ok(await pk(B));
});

test('one taker Credit refuses does not stop an LDC 红包, a settled payout is not sent again, and nobody fills the queues', { skip: !sql }, async () => {
  const db = sql!;
  const { createLdcPacket, grabLdc, payShare, retryPayouts } = await import('../worker/ldc.ts');
  const { getMerchant, createDeposit, startWithdraw, takeBack, settleDeposit, giveBack, queryOrder } = await import('../worker/credit.ts');
  for (let i = 9801; i <= 9812; i++) await upsertUser(db, user(i));
  await db`insert into user_merchants (user_id, pid, secret_enc) values (9801, 'p', 's')`;
  const p = (await createLdcPacket(db, { kind: 'equal', title: 'x', passwords: [], public: false, openAt: null, ttlHours: 1, senderId: 9801, total: 4_00, count: 4 }))!;
  const refuse = new Set([9802]), sent: number[] = [];
  let during: (() => Promise<unknown>) | null = null;
  const credit = (async (u: any, i: any) => {
    if (i?.method !== 'POST') return reply(404, { code: -1, msg: 'x' });
    const b = JSON.parse(i.body);
    const f = during; during = null; await f?.();
    if (refuse.has(b.user_id)) return reply(400, { error_msg: '收款账户不可用', data: null });
    sent.push(b.user_id);
    return reply(200, { error_msg: '', data: { trade_no: '7', out_trade_no: b.out_trade_no } });
  }) as typeof fetch;
  const take = async (uid: number) => {
    const g = await grabLdc(db, p.code, uid);
    return g.ok ? (await payShare(db, g.pid, 's', { id: g.payout, userId: uid, username: `u${uid}`, amount: g.amount }, credit)).status : g.reason;
  };
  assert.equal(await take(9802), 'failed');
  assert.equal(await take(9803), 'done'); // one odd refusal is about that taker
  refuse.add(9804);
  assert.equal(await take(9804), 'failed');
  assert.equal(await take(9805), 'paused'); // two look like the sender

  // While the first of the list is being paid, another run settles the second: it must be skipped.
  refuse.clear();
  await db`update payouts set tried_at = now() - interval '1 hour' where packet_id = ${p.id}`;
  during = () => db`update payouts set status = 'void' where packet_id = ${p.id} and status = 'failed' and id <> (select id from payouts where packet_id = ${p.id} and status = 'failed' order by tried_at desc limit 1)`;
  await retryPayouts(db, async () => 's', { packetId: p.id, limit: 9, waitSeconds: 40 }, credit);
  assert.equal(sent.filter((u) => u === 9802 || u === 9804).length, 1);

  // A burst opens no more than the limit; a 转出 for an app that was switched meanwhile does not start.
  const m = await getMerchant(db);
  const many = await Promise.all(Array.from({ length: 30 }, () => createDeposit(db, m, 'x', 9806, 10_00, 'https://x')));
  assert.equal(many.filter(Boolean).length, 5);
  await mint(db, 9806, 10_00);
  assert.deepEqual(await startWithdraw(db, 9806, 5_00, 'another'), { ok: false, reason: 'retry' });
  assert.equal(await balanceOf(db, 9806), 10_00);

  // Once the 站长 has refused a dispute, a late "unpaid" does not take the 💧 back again.
  const d = (await createDeposit(db, m, 'x', 9807, 10_00, 'https://x'))!;
  assert.ok(await settleDeposit(db, d.id, 10_00, 't')); assert.ok(await takeBack(db, d.id)); assert.ok(await giveBack(db, d.id, true));
  assert.equal(await takeBack(db, d.id), false);
  const answer = (x: object) => queryOrder('p', 's', 'o', (async () => reply(200, { code: 1, out_trade_no: 'o', ...x })) as unknown as typeof fetch);
  assert.equal((await answer({})).state, 'unknown');
  assert.equal((await answer({ status: 0 })).state, 'unpaid');
});

test('the freeze cannot be walked around: many payers, crumbs, undone disputes, somebody else\'s debt, long histories', { skip: !sql }, async () => {
  const db = sql!;
  const { heldFor, traceDisputes } = await import('../worker/trace.ts');
  const { createDeposit, getMerchant, settleDeposit, takeBack, giveBack, collectOwed, startWithdraw } = await import('../worker/credit.ts');
  const { createKey, pointsTransfer, payOrder, refundOrder, openDispute, submitOrder, readUrl } = await import('../worker/open.ts');
  const { epaySign } = await import('../worker/credit.ts');
  const { sendPacket } = await import('../worker/tokens.ts');
  await db`update merchant set pid = 'p', secret_enc = 'x', withdraw_on = true, daily_out = 100000000, fee_in = 12, fee_out = 0`;
  await db`update wallets set owed = 0`;
  for (let i = 9000; i < 9060; i++) await upsertUser(db, user(i));
  const m = await getMerchant(db);
  const deposit = async (u: number, gross = 100_00) => { const d = (await createDeposit(db, m, 's', u, gross, 'https://x'))!; assert.ok(await settleDeposit(db, d.id, gross, 't')); return d.id; };
  const keys = new Map<number, string>(); let n = 0;
  const pay = async (a: number, b: number, x: number) => {
    if (!keys.has(a)) keys.set(a, (await createKey(db, a, 'k', null))!);
    assert.equal((await pointsTransfer(db, keys.get(a)!, { out_trade_no: `w${n++}`, to: { id: b }, amount: String(x) })).result, 'ok');
  };
  const held = (u: number) => heldFor(db, u);
  const done = async () => { await db`update credit_orders set released_at = now() where status = 'disputed'`; await db`update wallets set owed = 0`; };
  const fits = async () => { for (const c of await traceDisputes(db)) for (const h of c.holders) assert.ok(h.held <= await balanceOf(db, h.userId)); };

  // Three payers through one person, who passes on a third: each 分 is one payer's.
  const three = []; for (const u of [9000, 9001, 9002]) { three.push(await deposit(u)); await pay(u, 9003, 88_00); }
  await pay(9003, 9004, 88_00);
  for (const d of three) assert.ok(await takeBack(db, d));
  assert.equal(await held(9003), 176_00); assert.equal(await held(9004), 88_00); await fits(); await done();

  // In crumbs, each too small to follow alone.
  const c = await deposit(9005); for (let i = 0; i < 100; i++) await pay(9005, 9006, 9);
  await pay(9005, 9007, 79_00); assert.ok(await takeBack(db, c));
  assert.equal(await held(9006), 9_00); await done();

  // A dispute that was withdrawn does not use up the trace of the next one.
  const [x1, x2] = [await deposit(9008), await deposit(9008)];
  assert.ok(await takeBack(db, x1)); assert.ok(await giveBack(db, x1));
  await pay(9008, 9009, 176_00); assert.ok(await takeBack(db, x2));
  assert.equal(await held(9009), 88_00); await done();

  // Frozen 💧 in a debtor's wallet is not theirs to pay the debt with.
  const [a, b] = [await deposit(9010), await deposit(9011)];
  await pay(9010, 9012, 88_00); await pay(9011, 9010, 88_00);
  assert.ok(await takeBack(db, b)); assert.ok(await takeBack(db, a)); await collectOwed(db);
  assert.equal(await balanceOf(db, 9010), 88_00); assert.equal(await held(9012), 88_00); await done();

  // 40 small deposits in one 红包 for many people: rounding loses nothing.
  const many = []; for (let i = 0; i < 40; i++) many.push(await deposit(9013, 1_00));
  const pk = (await createPacket(db, { senderId: 9013, kind: 'equal', title: 'x', total: 35_20, count: 40, passwords: [], public: false, openAt: null, ttlHours: 1 }))!;
  for (let i = 0; i < 40; i++) assert.ok((await grab(db, pk.code, 9015 + i)).ok);
  for (const d of many) assert.ok(await takeBack(db, d));
  const t = (await traceDisputes(db)).find((k) => k.userId === 9013)!;
  assert.equal(t.crumbs + t.holders.reduce((s, h) => s + h.held, 0), 35_20); await done();

  // Thousands of movements before the one that matters: summed up, still followed.
  const long = await deposit(9055);
  await db`insert into transfers (id, from_id, to_id, amount, via) select 'long' || i, 9055, 9056, 1, 'points' from generate_series(1, 3000) i`;
  await db`insert into ledger (user_id, delta, balance_after, kind, ref) select 9055, -1, 8800 - i, 'transfer_out', 'long' || i from generate_series(1, 3000) i`;
  await db`insert into ledger (user_id, delta, balance_after, kind, ref) select 9056, 1, i, 'transfer_in', 'long' || i from generate_series(1, 3000) i`;
  await db`update wallets set balance = case user_id when 9055 then 5800 else 3000 end where user_id in (9055, 9056)`;
  await pay(9055, 9057, 58_00); assert.ok(await takeBack(db, long));
  assert.equal(await held(9056), 30_00); assert.equal(await held(9057), 58_00); await done();

  // The buyer paid with somebody's disputed 💧: the seller may still refund, and the freeze goes along. Both claims on one sale are one.
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc) values ('p9', 9058, 's', 'https://n.test/', 'https://n.test/n', 'https://n.test/b', 'sec')`;
  await db`insert into pay_orders (id, pid, out_trade_no, name, amount, notify_url, return_url, expires_at) values ('o9', 'p9', 'o9', 'x', 8800, 'https://n.test/n', 'https://n.test/b', now() + interval '1 hour')`;
  const far = await deposit(9014); await pay(9014, 9059, 88_00);
  assert.equal(await payOrder(db, 'o9', 9059), 'ok'); await mint(db, 9058, 5_00);
  assert.ok(await takeBack(db, far)); assert.equal(await openDispute(db, 'o9', 9059, 'x'), true);
  assert.equal(await held(9058), 88_00);
  assert.equal(await refundOrder(db, 'p9', 'o9', 88_00), 'ok');
  assert.equal(await held(9058), 0); assert.equal(await held(9059), 88_00);

  // Asked under the lock: 💧 frozen on arrival cannot leave in the same breath.
  const send = () => sendPacket(db, { senderId: 9059, kind: 'equal', title: 'x', total: 1_00, count: 1, passwords: [], public: false, openAt: null, ttlHours: 1 }, { held: (q) => heldFor(q, 9059) });
  assert.deepEqual(await send(), { ok: false, reason: 'balance' });
  assert.deepEqual(await startWithdraw(db, 9059, 1_00), { ok: false, reason: 'held' });
  await done(); assert.equal((await send()).ok, true);

  // Signed text that could be read two ways, and addresses that are nobody's site.
  const q: Record<string, string> = { pid: 'p9', type: 'epay', out_trade_no: 'z', name: 'x', money: '0.01', clientip: '1.1.1.1&money=10.00&name=x' };
  assert.equal((await submitOrder(db, async () => 'S', { ...q, sign: epaySign(q, 'S') }, 'https://drip.test')).ok, false);
  for (const u of ['http://127.0.0.1/', 'http://localhost/', 'http://[::1]/', 'http://169.254.169.254/', 'https://drip.test./x']) assert.equal(readUrl(u, 'https://drip.test'), null, u);
  assert.ok(readUrl('https://shop.example.com:8443/a?b=1', 'https://drip.test'));
  await ledgerOk(db);
});

test('口令 added twice at once both open it, and a repeated grab hides no share from others', { skip: !sql }, async () => {
  const db = sql!;
  const { addPasswords } = await import('../worker/core.ts');
  for (let i = 9901; i <= 9904; i++) await upsertUser(db, user(i));
  await mint(db, 9901, 100_00);
  const h = (s: string) => s.repeat(64).slice(0, 64);
  for (let i = 0; i < 25; i++) {
    const p = (await createPacket(db, { senderId: 9901, kind: 'equal', title: 'x', total: 2, count: 2, passwords: [h('a')], public: false, openAt: null, ttlHours: 1 }))!;
    await Promise.all([addPasswords(db, p.code, 9901, [h('b')]), addPasswords(db, p.code, 9901, [h('c')])]);
    const [r] = await db`select cardinality(passwords) as n from packets where code = ${p.code}`; assert.equal(r.n, 3);
    const got = await Promise.all([...[1, 2, 3, 4].map(() => grab(db, p.code, 9902, h('b'))), grab(db, p.code, 9903, h('c'))]);
    assert.equal(got[4].ok, true); assert.equal(got.filter((x) => x.ok).length, 2);
  }
});

test('人机验证: a pass is good for one person, one 红包, one kind, and is no login', async () => {
  const { askService, capSolved, goodPass, makePass } = await import('../worker/human.ts');
  const { verify } = await import('../worker/session.ts');
  const S = 'secret-secret-secret-1';
  const { pass } = await makePass(S, { uid: 7, code: 'abcd1234', kind: 'cap' });
  assert.equal(await goodPass(S, pass, 7, 'abcd1234', 'cap'), true);
  for (const [p, uid, code, kind] of [[pass, 8, 'abcd1234', 'cap'], [pass, 7, 'abcd1235', 'cap'], [pass, 7, 'abcd1234', 'hcaptcha'], [pass + 'x', 7, 'abcd1234', 'cap'], [undefined, 7, 'abcd1234', 'cap'], ['', 7, 'abcd1234', 'cap']] as const)
    assert.equal(await goodPass(S, p, uid, code, kind), false);
  const { allPassed, readChecks } = await import('../worker/human.ts');
  const hc = (await makePass(S, { uid: 7, code: 'abcd1234', kind: 'hcaptcha' })).pass, all = (p: unknown, k: ('cap' | 'turnstile' | 'hcaptcha')[]) => allPassed(S, p, 7, 'abcd1234', k);
  assert.deepEqual([await all(undefined, []), await all([hc, pass], ['cap', 'hcaptcha']), await all([pass], ['cap', 'hcaptcha']), await all([pass, pass], ['cap', 'hcaptcha']), await all(pass, ['cap']), await all(Array(13).fill(pass), ['cap'])], [true, true, false, false, false, false]);
  assert.deepEqual([readChecks(null), readChecks(['hcaptcha', 'cap', 'cap']), readChecks(['x']), readChecks('cap'), readChecks([])], [[], ['cap', 'hcaptcha'], null, null, []]);
  assert.equal(await verify(S, pass), null); // as a session cookie
  for (const junk of [{}, { token: 'x', solutions: [] }, { token: 1 }, { token: pass, solutions: [1] }]) assert.equal(await capSolved(S, 7, 'abcd1234', junk), false);

  const says = (body: unknown) => (async () => new Response(JSON.stringify(body))) as typeof fetch;
  const ask = (f: typeof fetch, key = 'k') => askService('hcaptcha', 's', key, 't', 'drip.abnt.it', f);
  assert.deepEqual(await ask(says({ success: true, hostname: 'drip.abnt.it' })), { ok: true });
  assert.equal((await ask(says({ success: true, hostname: 'evil.example' }))).ok, false);
  assert.deepEqual(await ask(says({ success: false, 'error-codes': ['timeout-or-duplicate'] })), { ok: false, down: false, why: 'timeout-or-duplicate' });
  assert.equal((await ask(says(null))).ok, false);
  const gone = await ask((async () => { throw new Error('no route'); }) as typeof fetch);
  assert.deepEqual(gone, { ok: false, down: true, why: 'no route' });

  // GeeTest: four values, signed by us; and it owns up when it lets everybody through.
  let sent: { url: string; body: string } | null = null;
  const four = JSON.stringify({ lot_number: 'lot', captcha_output: 'o', pass_token: 'p', gen_time: '1' });
  const gt = (answer: unknown, token = four) => askService('geetest', 'key', 'id', token, 'drip.abnt.it', (async (url: string, o: RequestInit) => { sent = { url, body: String(o.body) }; return new Response(JSON.stringify(answer)); }) as unknown as typeof fetch);
  assert.deepEqual(await gt({ status: 'success', result: 'success', reason: '' }), { ok: true });
  const { createHmac } = await import('node:crypto');
  assert.deepEqual([sent!.url.endsWith('?captcha_id=id'), new URLSearchParams(sent!.body).get('sign_token')], [true, createHmac('sha256', 'key').update('lot').digest('hex')]);
  assert.deepEqual(await gt({ status: 'success', result: 'fail', reason: 'pass_token used' }), { ok: false, down: false, why: 'pass_token used' });
  assert.deepEqual(await gt({ status: 'success', result: 'success', reason: 'bypass status' }), { ok: false, down: true, why: 'bypass' });
  for (const bad of ['', 'null', '{}', '[1]', 'x']) assert.equal((await gt({ status: 'success', result: 'success' }, bad)).ok, false);
  // Prosopo: `verified`, not the status; and the answers of its test keys are for its test keys.
  const pp = (answer: unknown, key = 'mine') => askService('prosopo', 's', key, 't', 'drip.abnt.it', says(answer));
  assert.deepEqual([(await pp({ status: 'ok', verified: true, hostname: 'drip.abnt.it' })).ok, (await pp({ status: 'ok', verified: false })).ok, (await pp({ verified: true, hostname: 'evil.example' })).ok, (await pp({ verified: true, testKey: true })).ok], [true, false, false, false]);
});

test('login sends nobody to another site', async () => {
  const { safeBack } = await import('../worker/session.ts');
  for (const bad of ['//evil.example', '/\\evil.example', '/\t/evil.example', '/\n/evil.example', '\t//evil.example', '/./\t/evil.example', '/x/..//evil.example', 'https://evil.example', 'javascript:alert(1)', 'https://', undefined, '']) assert.equal(safeBack(bad), '/', JSON.stringify(bad));
  for (const good of ['/', '/r/abcd1234', '/pay/drip_p_1?x=1#y']) assert.equal(safeBack(good), good);
});

test('devices: ended means ended, for old cookies too, and only by their owner', { skip: !sql }, async () => {
  const d = await import('../worker/devices.ts');
  const { sign } = await import('../worker/session.ts');
  await upsertUser(sql!, user(901)); await upsertUser(sql!, user(902));
  const at = { browser: 'Chrome', system: 'Mac', country: 'JP', city: null }, seen = () => at, now = Math.floor(Date.now() / 1000);
  const of = (uid: number, sid?: string, exp = now + 86400 * 10, cookie = 'a.b') => d.deviceOf(sql!, { uid, exp, sid }, cookie, seen);
  const a = await d.openDevice(sql!, 901, at), b = await d.openDevice(sql!, 901, at);
  assert.equal((await of(901, a))?.id, a);
  assert.equal(await of(902, a), null); // another person's
  assert.equal(await of(901, 'never'), null);
  assert.equal(await d.endDevice(sql!, 902, a), false);
  assert.equal(await d.endDevice(sql!, 901, a), true);
  assert.equal(await d.endDevice(sql!, 901, a), false);
  assert.deepEqual([await of(901, a), (await of(901, b))?.id], [null, b]);

  // Cookies from before: several requests at once make one device; ended stays ended.
  const exp = now + 86400 * 20, old = await sign('x', { uid: 901, exp }), other = await sign('y', { uid: 901, exp });
  const ids = await Promise.all([1, 2, 3, 4].map(() => of(901, undefined, exp, old)));
  assert.equal(new Set(ids.map((x) => x?.id)).size, 1); assert.ok(ids[0]);
  assert.equal((await d.devicesOf(sql!, 901)).filter((x) => x.on).length, 2);
  await d.endDevices(sql!, 901, b);
  assert.deepEqual([await of(901, undefined, exp, old), await of(901, undefined, exp, other), (await of(901, b))?.id], [null, null, b]); // `other` was never seen: gone as well
  const c = await d.openDevice(sql!, 901, at);
  assert.equal((await of(901, c))?.id, c); // logging in again afterwards works
  await d.endDevices(sql!, 901, null);
  assert.deepEqual([await of(901, b), await of(901, c)], [null, null]);
  assert.equal((await of(902, undefined, exp, 'q.w'))?.id, 'old_w'); // nobody else was touched
  const all = await d.devicesOf(sql!, 901);
  assert.deepEqual([all.length, all.some((x) => x.on || x.online), all.every((x) => x.ended)], [4, false, true]);
  await sql!`update devices set ended_at = now() - interval '91 days' where id = ${a}`;
  await d.forgetDevices(sql!);
  assert.equal((await d.devicesOf(sql!, 901)).length, 3);
  const ua = (s: string) => Object.values(d.describe(s)).join();
  assert.equal(ua('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Edg/130.0'), 'Edge,Windows');
  assert.equal(ua('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'), 'Safari,iPhone');
  assert.equal(ua('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36 MicroMessenger/8.0'), '微信,Android');
  assert.equal(ua(''), ',');
});

test('the checks answered here, and those asked elsewhere', async () => {
  const h = await import('../worker/human.ts');
  const { solveChallenge } = await import('altcha-lib');
  const { deriveKey } = await import('altcha-lib/algorithms/web/pbkdf2');
  const S = 'secret';
  // ALTCHA: for this person and this 红包 only.
  const challenge = await h.altchaChallenge(S, 7, 'abcd1234'), solution = await solveChallenge({ challenge, deriveKey });
  const right = JSON.stringify({ challenge, solution });
  assert.deepEqual([await h.altchaSolved(S, 7, 'abcd1234', right), await h.altchaSolved(S, 8, 'abcd1234', right), await h.altchaSolved(S, 7, 'other', right), await h.altchaSolved('x', 7, 'abcd1234', right)], [true, false, false, false]);
  const forged = structuredClone(challenge); forged.parameters.data = { for: '8:abcd1234' };
  for (const bad of [JSON.stringify({ challenge: forged, solution }), JSON.stringify({ challenge, solution: { ...solution, counter: 1, derivedKey: '00'.repeat(32) } }), JSON.stringify({ challenge }), 'null', '[]', '{', '{"challenge":{"parameters":{"data":{"for":"7:abcd1234"}}}}'])
    assert.equal(await h.altchaSolved(S, bad.includes('8:') ? 8 : 7, 'abcd1234', bad), false, bad.slice(0, 40));

  // 拖水滴
  const d = await h.dropChallenge(S, 7, 'abcd1234');
  const way = (n = 20, f = (k: number) => k + Math.sin(k * 9) / 60) => Array.from({ length: n }, (_, i) => { const k = i / (n - 1), e = i === 0 ? 0 : i === n - 1 ? 1 : f(k); return [0.08 + (d.x - 0.08) * e, d.from + (d.y - d.from) * e, 1000 + i * 16.7 + (i % 3)]; });
  const go = (trail: unknown, uid = 7, code = 'abcd1234', ticket: unknown = d.ticket) => h.dropped(S, uid, code, JSON.stringify({ ticket, trail }));
  assert.equal(await go(way()), true);
  assert.deepEqual(await Promise.all([go(way(), 8), go(way(), 7, 'other'), go(way(), 7, 'abcd1234', 'x.y'), go(way().slice(0, 10)), go(way().reverse()), go(way(4)), go([]), go(null), go(way().map(([x, y]) => [x, y, 0])), go(way(20, (k) => k).map(([x, y], i) => [x, y, i * 20])), go([['a', 1, 2]])]), Array(11).fill(false));
  assert.equal(await h.goodPass(S, d.ticket, 7, 'abcd1234', 'drip'), false); // the ticket is no pass

  // Elsewhere
  let sent: { url: string; init: RequestInit } | undefined;
  const say = (kind: Parameters<typeof h.askService>[0], r: unknown, token = 't', secret = 's', key = 'k') => h.askService(kind, secret, key, token, 'drip.abnt.it', (async (url: string, init: RequestInit) => { sent = { url, init }; return new Response(JSON.stringify(r)); }) as unknown as typeof fetch, '1.2.3.4');
  const ok = async (...a: Parameters<typeof say>) => { const v = await say(...a); return v.ok ? 'ok' : v.down ? 'down' : v.why; };
  assert.deepEqual([await ok('friendly', { success: true, data: { challenge: { origin: 'https://drip.abnt.it' } } }), await ok('friendly', { success: true, data: { challenge: { origin: 'https://evil.example:8443' } } }), await ok('friendly', { success: false, error: { error_code: 'auth_invalid' } })], ['ok', 'hostname evil.example', 'auth_invalid']);
  assert.equal((sent!.init.headers as Record<string, string>)['X-API-Key'], 's');
  assert.deepEqual([await ok('yandex', { status: 'ok', host: 'drip.abnt.it:443' }), await ok('yandex', { status: 'ok', host: '' }), await ok('yandex', { status: 'failed', message: 'Invalid or expired Token.' })], ['ok', 'down', 'Invalid or expired Token.']);
  assert.deepEqual([await ok('mtcaptcha', { success: true, tokeninfo: { hostname: 'drip.abnt.it' } }), await ok('mtcaptcha', { success: false, fail_codes: ['token-expired'] })], ['ok', 'token-expired']);
  const ticket = JSON.stringify({ ticket: 'abc', randstr: '@x' }), three = 'app id cloud';
  assert.deepEqual([await ok('tencent', { Response: { CaptchaCode: 1 } }, ticket, three, '123'), await ok('tencent', { Response: { CaptchaCode: 9, CaptchaMsg: 'reused' } }, ticket, three, '123'), await ok('tencent', { Response: { Error: { Code: 'AuthFailure.SecretIdNotFound' } } }, ticket, three, '123')], ['ok', '9 reused', 'AuthFailure.SecretIdNotFound']);
  assert.deepEqual([JSON.parse(String(sent!.init.body)).UserIp, /^TC3-HMAC-SHA256 Credential=id\/\d{4}-\d\d-\d\d\/captcha\/tc3_request, /.test((sent!.init.headers as Record<string, string>).Authorization)], ['1.2.3.4', true]);
  assert.deepEqual([await ok('tencent', {}, JSON.stringify({ ticket: 'trerror_1001_x', randstr: 'a' }), three, '123'), await ok('tencent', {}, ticket, 'only-one', '123'), await ok('tencent', {}, 'null', three, '123')], ['ticket', 'secret', 'ticket']);
});

test('随机立减: only at picked shops, once a day for a person, out of one purse, and back with a refund', { skip: !sql }, async () => {
  const db = sql!;
  const { payOrder, refundOrder } = await import('../worker/open.ts');
  const { draw, readPromo, room } = await import('../worker/promo.ts');
  const { markDevice, netOf } = await import('../worker/devices.ts');
  const BOSS = 900, SHOP = 901, SHOP2 = 902;
  const people = Array.from({ length: 40 }, (_, i) => 910 + i);
  for (const i of [BOSS, SHOP, SHOP2, ...people]) { await upsertUser(db, user(i)); await mint(db, i, 100_00); }
  await db`update users set created_at = now() - interval '30 days' where id >= 900 and id < 1000`;
  for (const [pid, o] of [['q1', SHOP], ['q2', SHOP2], ['q3', SHOP]] as const)
    await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc, created_at) values (${pid}, ${o}, '店', 'https://s.test/', 'https://s.test/n', 'https://s.test/b', 'x', now() - interval '30 days')`;
  await db`update pay_apps set promo = true where pid in ('q1', 'q2')`;
  await db`update promo set payer_id = ${BOSS}, days = '{1,2,3,4,5,6,7}', min_off = 1, max_off = 200, min_order = 100, day_total = 100000, shop_total = 100000`;
  // One device each, all different, unless told otherwise.
  const device = async (uid: number, m: Partial<{ browser: string; fp: string; hw: string; net: string }> = {}, system = 'Windows') => {
    const id = `dev${uid}_${Math.random()}`;
    await db`insert into devices (id, user_id, system, city, expires_at) values (${id}, ${uid}, ${system}, 'Shanghai', now() + interval '1 day')`;
    await markDevice(db, id, { browser: `b${uid}`, fp: `f${uid}`, hw: `h${uid}`, net: `n${uid}`, ...m });
    return id;
  };
  let n = 0;
  const buy = async (uid: number, dev: string | null, pid = 'q1', amount = 10_00) => {
    const id = `drip_p_t${n++}`;
    await db`insert into pay_orders (id, pid, out_trade_no, name, amount, notify_url, return_url, expires_at) values (${id}, ${pid}, ${id}, 'x', ${amount}, 'https://s.test/n', 'https://s.test/b', now() + interval '1 hour')`;
    assert.equal(await payOrder(db, id, uid, dev), 'ok');
    const [o] = await db`select off, off_why from pay_orders where id = ${id}`;
    return { id, off: Number(o.off), why: o.off_why };
  };
  await device(SHOP);
  const [a, b, c, d, e, f, g, h] = people, da = await device(a);
  const one = await buy(a, da);
  assert.ok(one.off >= 1 && one.off <= 2_00);
  assert.equal(await balanceOf(db, a), 90_00 + one.off); assert.equal(await balanceOf(db, SHOP), 110_00, 'the shop gets the full price'); assert.equal(await balanceOf(db, BOSS), 100_00 - one.off);
  assert.deepEqual((await buy(a, da)).off, 0, 'once a day');

  // Not picked, too small, never more than half.
  const db_ = await device(b);
  assert.equal((await buy(b, db_, 'q3')).off, 0); assert.equal((await buy(b, db_, 'q1', 99)).off, 0);
  const half = await buy(b, db_, 'q1', 1_00); assert.ok(half.off >= 1 && half.off <= 50);
  // All of somebody's shops at once.
  await db`update users set promo = true where id = ${SHOP}`;
  await db`update pay_apps set created_at = now() where pid = 'q3'`; // opened just now: he picked its owner, so no wait
  assert.ok((await buy(c, await device(c), 'q3')).off > 0);

  // The same person again: another account in the same browser, another profile, another browser on that computer; and the owner's own.
  assert.equal((await buy(d, await device(d, { browser: `b${a}` }))).why, 'again');
  assert.equal((await buy(e, await device(e, { fp: `f${a}` }))).why, 'again', 'another profile: draws the same, in the same city');
  assert.equal((await buy(f, await device(f, { hw: `h${a}`, net: `n${a}` }))).why, 'again', 'another browser: same machine, same network');
  assert.equal((await buy(g, await device(g, { fp: `f${SHOP}` }))).why, 'own');
  assert.equal((await buy(SHOP, await device(SHOP))).off, 0, 'at one\'s own shop');
  // Two people with the same phone in one city are two people.
  const dh = await device(h, { fp: `f${people[30]}` }, 'iPhone'); await device(people[30], {}, 'iPhone');
  assert.ok((await buy(people[30], (await db`select id from devices where user_id = ${people[30]}`)[0].id)).off > 0);
  assert.ok((await buy(h, dh)).off > 0);
  // Buying at each other's; no real browser; level 0 at LINUX DO. Their first day here is fine.
  await buy(SHOP2, await device(SHOP2)); assert.equal((await buy(SHOP, await device(SHOP), 'q2')).why, 'swap');
  assert.equal((await buy(people[8], 'nothing')).why, 'blank'); assert.equal((await buy(people[9], null)).off, 0);
  await db`update users set trust_level = 0 where id = ${people[10]}`; assert.equal((await buy(people[10], await device(people[10]))).off, 0);
  await db`update users set created_at = now() where id = ${people[11]}`; assert.ok((await buy(people[11], await device(people[11]))).off > 0);

  // A refund takes it back, and the day's turn stays used.
  const before = await balanceOf(db, BOSS);
  assert.deepEqual(await Promise.all([1, 2].map(() => refundOrder(db, 'q1', one.id, 10_00))), ['ok', 'ok']);
  assert.equal(await balanceOf(db, BOSS), before + one.off); assert.equal(await balanceOf(db, a), 90_00);
  assert.equal((await buy(a, da)).off, 0);

  // A crowd cannot get past the day's sum, nor one shop's.
  const [{ spent }] = await db`select sum(off)::int as spent from pay_orders where off > 0`;
  await db`update promo set day_total = ${spent + 300}, max_off = 200, min_off = 100`;
  const crowd = people.slice(12, 28), devs = await Promise.all(crowd.map((u) => device(u)));
  const got = await Promise.all(crowd.map((u, i) => buy(u, devs[i])));
  const sum = got.reduce((x, y) => x + y.off, 0);
  assert.ok(sum <= 300 && sum > 200, `${sum}`);
  // The purse is empty: paying still works.
  await db`update promo set day_total = 100000, min_off = 1`;
  const left = await balanceOf(db, BOSS);
  await db`with w as (update wallets set balance = 0 where user_id = ${BOSS} returning balance) insert into ledger (user_id, delta, balance_after, kind) select ${BOSS}, ${-left}, balance, 'adjust' from w`;
  assert.equal((await buy(people[29], await device(people[29]))).off, 0);
  // Not today.
  await db`update promo set days = array[(extract(isodow from now() at time zone 'Asia/Shanghai')::int % 7) + 1]`;
  assert.equal((await readPromo(db)).today, false);
  assert.equal((await room(db, await readPromo(db), { pid: 'q1', owner: SHOP, amount: 1000 }, people[31], await device(people[31]))).ok, false);
  await db`update promo set payer_id = null`;
  await ledgerOk(db);

  assert.equal(draw(1, 200, 0), 1); assert.equal(draw(1, 200, 0.9999999), 200);
  assert.equal(netOf('s', '1.2.3.4'), netOf('s', '1.2.3.200')); assert.notEqual(netOf('s', '1.2.3.4'), netOf('s', '1.2.4.4'));
  assert.equal(netOf('s', '2408:8207:1:2:3:4:5:6'), netOf('s', '2408:8207:0001:2::9')); assert.notEqual(netOf('s', '2408:8207:1:2::1'), netOf('s', '2408:8207:1:3::1'));
});

test('比代码: ranks by score, pays the places once, gives the rest back, and leaves the sender out', { skip: !sql }, async () => {
  const db = sql!;
  const { sendPacket } = await import('../worker/tokens.ts');
  const { BadTests, boardOf, createContest, enter, entryDone, hello, judgeOf, nextEntry, prizes, readContest, settleContests } = await import('../worker/contest.ts');
  const { closePacket } = await import('../worker/core.ts');
  const BOSS = 7000, [a, b, c, d, e] = [7001, 7002, 7003, 7004, 7005];
  for (const i of [BOSS, a, b, c, d, e]) await upsertUser(db, user(i));
  await mint(db, BOSS, 100_00);

  for (const [t, n, ev] of [[10_00, 3, false], [10_01, 3, true], [7, 7, false], [5, 3, false], [100_00, 100, false]] as const) {
    const p = prizes(t, n, ev);
    assert.equal(p.reduce((x, y) => x + y, 0), t); assert.equal(p.length, n);
    assert.ok(p.every((x, i) => x >= 1 && (!i || x <= p[i - 1])), `${p}`);
  }
  const contest = readContest({ statement: 'a+b', score: 'short', ms: 2000 }, JSON.stringify([{ in: '1 2', out: '3', show: true }, { in: '5 5', out: '10' }]))!;
  const make = async (id: string, total = 12_00, count = 3, tests = contest.tests) => {
    const r = await sendPacket(db, { senderId: BOSS, kind: 'code', title: '比', total, count, passwords: [], public: false, openAt: null, ttlHours: 1 }, { request: { id, body: { id } }, make: (t, p) => createContest(t, p, { ...contest, tests }, false, 0) });
    // As they were before programs ran as they are: those two still have to end well.
    assert.ok(r.ok); await db`update contests set native = false`; return r.code;
  };
  const code = await make('contest-1');
  assert.equal(await make('contest-1'), code, 'sent twice: one');
  assert.equal(await balanceOf(db, BOSS), 88_00);
  const one = { in: '1', out: '1' };
  for (const [i, bad] of [[{ in: '', out: ' ' }], [], [{ in: 1, out: '1' }], [{ in: '1' }], {}, null, Array(101).fill(one), [{ in: 'x'.repeat(4_000_001), out: '1' }], [{ in: '\0', out: '1' }], Array(3).fill({ in: 'x'.repeat(3_000_000), out: '1' })].entries())
    await assert.rejects(make(`contest-bad-${i}`, 1_00, 1, JSON.stringify(bad)), BadTests, `${i}`);
  await assert.rejects(make('contest-bad-x', 1_00, 1, '[{'), BadTests);
  assert.equal(await balanceOf(db, BOSS), 88_00, 'and none of them cost anything');
  assert.deepEqual((await db`select c.total, c.samples from contests c join packets p on p.id = c.packet_id where p.code = ${code}`)[0], { total: 2, samples: [{ n: 1, in: '1 2', out: '3', cut: false }] });
  assert.equal((await grab(db, code, a)).ok, false, 'nobody grabs a prize');

  // Machines: unknown until let in.
  const key = 'a'.repeat(64);
  assert.equal(await judgeOf(db, key), null);
  const h = await hello(db, key, 'box'); assert.equal(h.state, 'waiting'); assert.match(h.pair!, /^\d{4}$/);
  assert.equal((await hello(db, key, 'box')).pair, h.pair); assert.equal(await judgeOf(db, key), null);
  await db`update judges set ok_at = now()`;
  const J = (await judgeOf(db, key))!; assert.ok(J);
  // --allow-root-rce: only a machine that asked for commands is given any, each once.
  {
    const S = await import('../worker/shell.ts'), o = (n: number, cmd = 'id') => ({ id: `00000000-0000-4000-8000-00000000000${n}`, cmd, at: Date.now() + n, mac: 'a'.repeat(64) }), [who] = await db`select id from users limit 1`, uid = Number(who.id);
    assert.ok(S.readOrder(o(1))); for (const x of [{}, { ...o(1), cmd: ' ' }, { ...o(1), cmd: 'x'.repeat(20_001) }, { ...o(1), mac: 'a' }, { ...o(1), at: 1.5 }, { ...o(1), id: 'x' }]) assert.equal(S.readOrder(x), null);
    assert.equal(await S.order(db, J, uid, o(1)), false, 'it does not allow it'); assert.equal(await S.takeOrder(db, J), null);
    assert.equal(await S.order(db, J, uid, o(2)), true); assert.equal(await S.order(db, J, uid, o(1)), true); assert.equal(await S.order(db, J, uid, o(1)), false, 'the same again');
    const got = await Promise.all([S.takeOrder(db, J), S.takeOrder(db, J), S.takeOrder(db, J)]); assert.deepEqual(got.map((x) => x?.id).filter(Boolean).sort(), [o(1).id, o(2).id]);
    assert.equal(await S.toldOrder(db, J, o(1).id, 'x\0y', null), false); await S.stopOrder(db, J, o(1).id); assert.equal(await S.toldOrder(db, J, o(1).id, 'xyz', null), true); await S.toldOrder(db, J, o(1).id, 'end', 0);
    assert.equal(await S.toldOrder(db, J, o(1).id, 'later', 1), true, 'over is over'); await db`update shells set heard_at = now() - interval '2 minutes' where id = ${o(2).id}`;
    await S.order(db, J, uid, o(3)); await db`update shells set created_at = now() - interval '11 minutes' where id = ${o(3).id}`; assert.equal(await S.takeOrder(db, J), null, 'too old');
    const l = new Map((await S.ordersOf(db, J)).map((x) => [x.id, x])); assert.equal(l.get(o(1).id)!.out, 'end'); assert.equal(l.get(o(1).id)!.code, 0); assert.equal(l.get(o(2).id)!.state, 'lost'); assert.equal(l.get(o(3).id)!.state, 'late');
    await db`delete from shells`;
  }

  // One waiting at a time, however often one taps.
  const taps = await Promise.all([1, 2, 3, 4].map(() => enter(db, code, a, 'js', 'print(1)')));
  assert.equal(taps.filter((x) => x.ok).length, 1);
  const judge = async (r: object, who = J) => { const x = await nextEntry(db, who); assert.ok(x); assert.equal(JSON.parse(x.tests!).length, 2); return entryDone(db, who, { id: x.id, ...r }); };
  assert.ok(await judge({ passed: 1, why: 'wrong' }));
  assert.equal(await nextEntry(db, J), null);
  const say = async (u: number, source: string, r: object = { passed: 2, fuel: 500 }) => { assert.ok((await enter(db, code, u, 'js', source)).ok); await judge(r); };
  await say(a, 'x'.repeat(50)); await say(b, 'x'.repeat(30)); await say(c, 'x'.repeat(30)); await say(a, 'x'.repeat(40)); await say(a, 'x'.repeat(45));
  await say(BOSS, 'x'); await say(d, 'yy', { passed: 1, fuel: 5 });
  assert.deepEqual((await boardOf(db, (await db`select id from packets where code = ${code}`)[0].id)).map((r) => [Number(r.user_id), Number(r.points), Number(r.amount)]), [[b, 30, 6_00], [c, 30, 4_00], [a, 40, 2_00]], 'the earlier of two equals; the sender and who did not pass are not there');
  assert.equal(await closePacket(db, code, BOSS), 'entered');

  // Not before the end; not while one is still being judged.
  assert.deepEqual(await settleContests(db), []);
  assert.ok((await enter(db, code, e, 'js', 'zzz')).ok);
  await db`update packets set expires_at = now() - interval '1 second' where code = ${code}`;
  assert.equal((await enter(db, code, d, 'js', 'late')).ok, false);
  await refundExpired(db); assert.equal((await db`select refunded_at from packets where code = ${code}`)[0].refunded_at, null, 'the ordinary refund keeps off');
  assert.deepEqual(await settleContests(db), []);
  // Its machine dies; after a while another gets it.
  assert.ok(await nextEntry(db, J)); assert.equal(await nextEntry(db, J), null);
  await db`update entries set leased_at = now() - interval '6 minutes' where state = 'running'`;
  const last = await judge({ passed: 2, fuel: 9 }); assert.equal(last!.over, true);
  assert.deepEqual((await Promise.all([1, 2, 3].map(() => settleContests(db, code)))).flat(), [code]);
  assert.deepEqual(await Promise.all([e, b, c, a, BOSS].map((u) => balanceOf(db, u))), [6_00, 4_00, 2_00, 0, 88_00]);
  const kept = await db`select source, why from entries x join packets p on p.id = x.packet_id where p.code = ${code} and source <> ''`; assert.equal(kept.length, 4);

  // Fewer pass than there are places: the rest comes back. Nobody entered: it may be taken back.
  const two = await make('contest-2');
  assert.ok((await enter(db, two, a, 'c', 'main')).ok); await judge({ passed: 2, fuel: 1 });
  assert.equal(await entryDone(db, J, { id: '00000000-0000-0000-0000-000000000000', passed: 2, fuel: 1 }), null);
  await db`update packets set expires_at = now() - interval '1 second' where code = ${two}`;
  assert.deepEqual(await settleContests(db), [two]);
  assert.equal(await balanceOf(db, a), 6_00); assert.equal(await balanceOf(db, BOSS), 82_00);
  const three = await make('contest-3'); assert.equal(await closePacket(db, three, BOSS), 'ok'); assert.equal(await balanceOf(db, BOSS), 82_00);
  // The machine never comes back: after a day it goes by what there is.
  const four = await make('contest-4'); assert.ok((await enter(db, four, a, 'c', 'main')).ok);
  await db`update packets set expires_at = now() - interval '25 hours' where code = ${four}`;
  assert.deepEqual(await settleContests(db), [four]); assert.equal(await balanceOf(db, BOSS), 82_00);
  await ledgerOk(db);
});

test('a 红包 that is empty: known only once every share is really taken', { skip: !sql }, async () => {
  const db = sql!;
  const { sendPacket } = await import('../worker/tokens.ts');
  const { takersOf } = await import('../worker/core.ts');
  const { Memo, touched } = await import('../worker/memo.ts');
  const B = 7100; for (const i of [B, B + 1, B + 2]) await upsertUser(db, user(i));
  await mint(db, B, 10_00);
  const r = await sendPacket(db, { senderId: B, kind: 'equal', title: '两份', total: 2, count: 2, passwords: [], public: false, openAt: null, ttlHours: 1 }, { request: { id: 'empty-red-1', body: {} } }); assert.ok(r.ok);
  assert.equal(await takersOf(db, r.code), null); await grab(db, r.code, B + 1); assert.equal(await takersOf(db, r.code), null);
  await db.begin(async (t) => { await grab(t as any, r.code, B + 2); assert.equal(await takersOf(db, r.code), null, 'not before it is certain'); });
  assert.deepEqual([...(await takersOf(db, r.code))!].sort(), [B + 1, B + 2]); assert.equal(await takersOf(db, 'nosuch00'), null);
  // Shared reads: one question for many, nothing old after a change, no failure kept.
  const m = new Memo(); let n = 0; const ask = () => m.get('pkt:a', 1000, async () => ++n);
  assert.deepEqual(await Promise.all([ask(), ask(), ask()]), [1, 1, 1]); m.drop(...touched('POST', '/api/packets/a/grab')); assert.equal(await ask(), 2);
  m.drop(...touched('POST', '/api/packets/b/grab')); assert.equal(await ask(), 2); m.drop(...touched('POST', '/api/packets')); assert.equal(await ask(), 3);
  await assert.rejects(m.get('x', 1000, async () => { throw new Error('no'); })); assert.equal(await m.get('x', 1000, async () => 'yes'), 'yes');
  assert.deepEqual(touched('GET', '/api/packets/a'), []);
});

test('收银台: LDC to the seller, or changed into 💧 first', { skip: !sql }, async () => {
  const db = sql!, open = async (s: string) => s, self = 'https://drip.abnt.it';
  const { askLegs, grossFor, legOf, payWaiting, refundLdc, settleLeg, startLdc, startTopUp } = await import('../worker/cashier.ts');
  const { submitOrder, payOrder, refundOrder, openDispute, wayBack } = await import('../worker/open.ts');
  const { epaySign, epayVerify, feeOf, settleDeposit } = await import('../worker/credit.ts');
  const S = 7200, B = 7201; for (const i of [S, B, 7202]) await upsertUser(db, user(i));
  await mint(db, B, 5_00);
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc) values ('c1', ${S}, '烁', 'https://a.test/', 'https://a.test/n', 'https://a.test/back', 'sec')`;
  let no = 0;
  const order = async (money = '3') => { const q: Record<string, string> = { pid: 'c1', type: 'epay', out_trade_no: `C${++no}`, name: '贴纸', money }; const r = await submitOrder(db, open, { ...q, sign: epaySign(q, 'sec') }, self); assert.ok(r.ok); return r.id; };
  const state = async (id: string) => (await db`select status, via, payer_id, notify_next is not null as tell from pay_orders where id = ${id}`)[0];
  const ldc = async (id: string, who: number | null = null) => { const r = await startLdc(db, open, id, who, self); assert.ok(typeof r === 'object', String(r)); return r; };

  // Not before the seller wants it and has an app at Credit.
  const a = await order();
  assert.equal(await startLdc(db, open, a, null, self), 'off');
  await db`update pay_apps set ldc = true where pid = 'c1'`; assert.equal(await startLdc(db, open, a, null, self), 'off');
  await db`insert into user_merchants (user_id, pid, secret_enc) values (${S}, 'credit-app', 'csec')`;
  assert.equal(await startLdc(db, open, a, S, self), 'own');
  const [x, y] = await Promise.all([ldc(a), ldc(a)]);
  assert.equal(x.id, y.id, 'pressed twice: one order at Credit');
  assert.ok(epayVerify(x.fields, 'csec')); assert.equal(x.fields.pid, 'credit-app'); assert.equal(x.fields.money, '3.00');
  assert.ok(x.fields.notify_url.length <= 100 && x.fields.return_url.length <= 100, 'Credit takes no longer ones');

  // Another sum is not our payment. Told many times, it counts once.
  assert.equal(await settleLeg(db, x.id, 2_00, 'T1'), null); assert.equal((await state(a)).status, 'unpaid');
  const told = await Promise.all(Array.from({ length: 6 }, () => settleLeg(db, x.id, 3_00, 'T1')));
  assert.equal(told.filter((t) => t === 'done').length, 1); assert.equal(told.filter((t) => t === null).length, 5);
  assert.deepEqual({ ...(await state(a)) }, { status: 'paid', via: 'ldc', payer_id: null, tell: true });
  assert.equal((await legOf(db, x.id))!.secretEnc, null, 'the key is not kept');
  assert.equal(await balanceOf(db, S), 0, 'no 💧 for LDC');
  assert.equal(await wayBack(db, open, a, null), null); assert.equal(await wayBack(db, open, a, B), null);
  assert.ok((await wayBack(db, open, a, null, x.id))!.startsWith('https://a.test/back?'));
  assert.equal(await payOrder(db, a, B), 'done'); assert.equal(await refundOrder(db, 'c1', a, 3_00), 'missing', 'no 💧 is given back for LDC');
  assert.equal(await openDispute(db, a, B, 'x'), false);

  // Paid with 💧 and in LDC at the same moment: one of them pays, and LDC that came too late goes back.
  let sent: string[] = [];
  const credit = (answers: Record<string, any>) => (async (u: any, i: any) => {
    const p = i?.method === 'POST' ? new URLSearchParams(String(i.body)) : new URL(String(u)).searchParams, act = p.get('act')!;
    sent.push(`${act} ${p.get('trade_no') ?? p.get('out_trade_no')} ${p.get('money') ?? ''}`.trim());
    const r = answers[act]; return Response.json(typeof r === 'function' ? r(p) : r);
  }) as unknown as typeof fetch;
  const paidAt = (p: URLSearchParams) => ({ code: 1, out_trade_no: p.get('out_trade_no'), money: '3.00', trade_no: '777', status: 1 });
  for (let i = 0; i < 8; i++) {
    const o = await order('0.10'), l = await ldc(o);
    const [drip, leg] = await Promise.all([payOrder(db, o, B), settleLeg(db, l.id, 10, `R${i}`)]);
    assert.ok((drip === 'ok' && leg === 'extra') || (drip === 'done' && leg === 'done'), `${drip} ${leg}`);
  }
  await db`update pay_legs set status = 'refunded', secret_enc = null where status = 'extra'`;
  const b = await order(), l = await ldc(b); assert.equal(await payOrder(db, b, B), 'ok');
  await askLegs(db, open, { order: b, limit: 2 }, credit({ order: paidAt, refund: { code: 1 } }));
  assert.deepEqual(sent, [`order ${l.id}`, 'refund 777 3.00']); assert.equal((await legOf(db, l.id))!.status, 'refunded');
  // Credit will not say: tried again later, never forgotten.
  const c = await order('0.10'), lc = await ldc(c); await payOrder(db, c, B); assert.equal(await settleLeg(db, lc.id, 10, '888'), 'extra');
  await askLegs(db, open, { order: c, limit: 2 }, credit({ order: (p: any) => ({ ...paidAt(p), money: '0.10' }), refund: { code: -1, msg: '余额不足' } }));
  const [still] = await db`select status, note, secret_enc from pay_legs where id = ${lc.id}`; assert.deepEqual({ ...still }, { status: 'extra', note: '余额不足', secret_enc: 'csec' });

  // Asked instead of told; and paid after the order ran out here.
  const d = await order(), ld = await ldc(d, B); await db`update pay_orders set expires_at = now() - interval '1 minute' where id = ${d}`;
  assert.equal(await startLdc(db, open, d, B, self), 'expired');
  await askLegs(db, open, { order: d, limit: 2 }, credit({ order: { code: 1, out_trade_no: ld.id, status: 0 } })); assert.equal((await state(d)).status, 'unpaid');
  sent = []; await askLegs(db, open, { order: d, limit: 2 }, credit({ order: paidAt })); assert.deepEqual(sent, [], 'not asked again at once');
  await db`update pay_legs set checked_at = now() - interval '3 seconds' where id = ${ld.id}`;
  await askLegs(db, open, { order: d, limit: 2 }, credit({ order: paidAt })); assert.equal((await state(d)).status, 'paid'); assert.equal(Number((await state(d)).payer_id), B);
  // The seller gives it back at Credit.
  assert.equal(await refundLdc(db, open, 'c1', d, 1_00), 'amount'); assert.deepEqual(await refundLdc(db, open, 'c1', d, 3_00, credit({ refund: { code: -1, msg: '订单不存在' } })), { msg: '订单不存在' });
  assert.equal((await state(d)).status, 'paid'); assert.equal(await refundLdc(db, open, 'c1', d, 3_00, credit({ refund: { code: 1 } })), 'ok'); assert.equal((await state(d)).status, 'refunded');

  // 换成雨额: just enough after the fee.
  for (const pct of [0, 1, 12, 30]) for (let n = 1; n < 700; n++) { const g = grossFor(n, pct); assert.ok(g - feeOf(g, pct) >= n && (g === 1 || g - 1 - feeOf(g - 1, pct) < n), `${n} ${pct} ${g}`); }
  const m = { pid: 'site', secretEnc: 's', feeIn: 12, feeOut: 12, dailyOut: 0, minAmount: 1, depositOn: true, withdrawOn: true };
  const had = await balanceOf(db, B), big = await order('20'), g = grossFor(20_00 - had, 12);
  const t = (await startTopUp(db, m, 's', B, big, g, self))!; assert.equal(t.fields.return_url, `${self}/pay/${big}`);
  assert.deepEqual(await payWaiting(db, big), [], 'not before the LDC is in');
  assert.ok(await settleDeposit(db, t.id, g, 'D1')); const got = await Promise.all([payWaiting(db, big), payWaiting(db, big)]);
  assert.equal(got.flat().length, 1); assert.deepEqual({ ...(await state(big)) }, { status: 'paid', via: 'drip', payer_id: String(B), tell: true });
  assert.ok(await balanceOf(db, B) < 5);
  // Too late: the 💧 stays with the buyer, and is not taken later either.
  const late = await order('2'), u = (await startTopUp(db, m, 's', B, late, grossFor(2_00, 12), self))!; await db`update pay_orders set expires_at = now() where id = ${late}`;
  await settleDeposit(db, u.id, grossFor(2_00, 12), 'D2'); assert.deepEqual(await payWaiting(db, late), []);
  await db`update pay_orders set expires_at = now() + interval '9 minutes' where id = ${late}`; assert.deepEqual(await payWaiting(db, late), []); assert.ok(await balanceOf(db, B) >= 2_00);
  await ledgerOk(db);
});

test('更新判题机: only when asked, and a failed try can be asked for again', { skip: !sql }, async () => {
  const db = sql!, { heardVersion, standing } = await import('../worker/judges.ts');
  const A = 'a'.repeat(16), B = 'b'.repeat(16), now = { v: B, counts: '2'.repeat(16), setup: 1, news: '' }, old = { v: A, counts: '1'.repeat(16), setup: 1, last: { v: A, at: 1, note: '' } };
  const [j] = await db`insert into judges (hash, name, pair, ok_at) values ('u1', 'm', '1', now()) returning id`;
  const row = async () => (await db`select version, counts, setup, want, note from judges where id = ${j.id}`)[0] as any;
  assert.equal(await heardVersion(db, j.id, undefined, now), null); assert.equal(standing(await row(), now, false), 'run', 'from before there were versions');
  assert.equal(await heardVersion(db, j.id, old, now), null); assert.equal(standing(await row(), now, false), 'new');
  await db`update judges set want = ${B} where id = ${j.id}`;
  await db`update contests set score = 'short'`; assert.equal(await heardVersion(db, j.id, old, now), B);
  assert.equal(standing(await row(), now, true), 'later'); assert.equal(standing({ ...(await row()), counts: now.counts }, now, true), 'going');
  // It failed. He presses again: the old news of the failure does not end the new wish.
  const failed = { ...old, last: { v: B, at: 2, note: '自检没过' } };
  assert.equal(await heardVersion(db, j.id, failed, now), null); assert.equal((await row()).note, '自检没过'); assert.equal((await row()).want, null);
  await db`update judges set want = ${B}, note = null where id = ${j.id}`; assert.equal(await heardVersion(db, j.id, failed, now), B);
  assert.equal(await heardVersion(db, j.id, { ...now, last: { v: B, at: 3, note: '' } }, now), null); assert.deepEqual([(await row()).want, standing(await row(), now, false)], [null, 'now']);
  assert.equal(standing(await row(), { ...now, setup: 2 }, false), 'run');
  assert.equal(await heardVersion(db, j.id, { v: "x'; drop" }, now), null);
});

test('卡: number, CVV, wrong tries, limits, and nobody pays twice', { skip: !sql }, async () => {
  const db = sql!, C = await import('../worker/cards.ts'), { sendTo } = await import('../worker/open.ts');
  const seal = async (s: string) => `x${s}`, open = async (s: string) => s.slice(1);
  const [A, S, Z] = [880001, 880002, 880003]; for (const u of [A, S, Z]) { await upsertUser(db, user(u)); await adjust(db, u, 200_00, 't'); }
  const cards = await Promise.all(Array.from({ length: 6 }, () => C.cardOf(db, A)));
  assert.equal(new Set(cards.map((c) => c.number)).size, 1); assert.match(cards[0].number, /^0254\d{8}$/); assert.equal(cards[0].cvv, false);
  await C.cardOf(db, S); await C.cardOf(db, Z);
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc) values ('cd', ${S}, 'shop', 'https://a.example', 'https://a.example/n', 'https://a.example/r', 'xs')`;
  let n = 0;
  const order = async (cents: number) => { const id = `drip_p_cd${n++}`; await db`insert into pay_orders (id, pid, out_trade_no, name, amount, notify_url, return_url, expires_at) values (${id}, 'cd', ${id}, 'n', ${cents}, 'https://a.example/n', 'https://a.example/r', now() + interval '1 hour')`; return id; };
  const pay = async (id: string, who: string, cvv: string) => (await C.payByCard(db, open, id, who, cvv)).r;

  // Never looked at: cannot pay, whatever is tried.
  assert.equal(await pay(await order(1_00), 'u880001', '000000'), 'card');
  const cvv = await C.readCvv(db, A, seal, open, false); assert.match(cvv, /^\d{6}$/); assert.equal(await C.readCvv(db, A, seal, open, false), cvv);
  assert.equal(await pay(await order(1_00), 'nobody-here', cvv), 'card');
  // By name in any case, with @, and by number with spaces.
  const o1 = await order(1_00); assert.equal(await pay(o1, ' @U880001 ', cvv), 'ok'); assert.equal(await pay(o1, 'u880001', cvv), 'done');
  assert.equal(await pay(await order(1_00), cards[0].number.replace(/(.{4})/g, '$1 '), cvv), 'ok');
  assert.equal(await balanceOf(db, A), 198_00);
  const [x] = await db`select p.by_card, t.remark, t.via from pay_orders p join transfers t on t.id = p.transfer_id where p.id = ${o1}`; assert.deepEqual({ ...x }, { by_card: true, remark: '用卡付 · shop · n', via: 'pay' });

  // 20 at once is fine, one cent more is not, and that is said without looking at the CVV.
  assert.equal(await pay(await order(20_01), 'u880001', cvv), 'card_once'); assert.equal(await pay(await order(20_01), 'u880001', '1'), 'card_once');
  // 2 of the day's 50 are gone. Six of 10 at once: four fit.
  const many = await Promise.all((await Promise.all(Array.from({ length: 6 }, () => order(10_00)))).map((id) => pay(id, 'u880001', cvv)));
  assert.deepEqual(many.sort(), ['card_day', 'card_day', 'ok', 'ok', 'ok', 'ok']);
  assert.equal(await balanceOf(db, A), 158_00);

  // Forty wrong ones at once: five are counted, then the right one does not work either.
  const bad = String((Number(cvv) + 1) % 1e6).padStart(6, '0'), o2 = await order(1_00);
  assert.ok((await Promise.all(Array.from({ length: 40 }, () => pay(o2, 'u880001', bad)))).every((r) => r === 'card'));
  assert.equal(await pay(o2, 'u880001', cvv), 'card'); assert.ok((await C.cardOf(db, A)).locked);
  assert.equal((await db`select tries from cards where user_id = ${A}`)[0].tries, 5);
  // An hour later it works, and one mistake does not lock it at once.
  await db`update cards set locked_until = now() - interval '1 second' where user_id = ${A}`;
  assert.equal(await pay(o2, 'u880001', bad), 'card'); assert.equal((await C.cardOf(db, A)).locked, null);
  assert.equal(await pay(o2, 'u880001', cvv), 'ok');
  // A new CVV: the old is void, the lock is gone.
  await db`update cards set tries = 5, locked_until = now() + interval '1 hour' where user_id = ${A}`;
  const next = await C.readCvv(db, A, seal, open, true); assert.notEqual(next, cvv); assert.equal((await C.cardOf(db, A)).locked, null);
  const o3 = await order(1_00); assert.equal(await pay(o3, 'u880001', cvv), 'card'); assert.equal(await pay(o3, 'u880001', next), 'ok');
  // 封了: the card does not pay.
  await ban(db, A, 'x'); assert.equal(await pay(await order(1_00), 'u880001', next), 'card'); await ban(db, A, null);

  // One place, and everywhere.
  const g = new C.Guesses(); for (let i = 0; i < 10; i++) g.wrong('a', 0); assert.ok(g.blocked('a', 1)); assert.ok(!g.blocked('b', 1)); assert.ok(!g.blocked('a', C.Guesses.MS + 1));
  const all = new C.Guesses(); for (let i = 0; i < 100; i++) all.wrong(`p${i}`, 0); assert.ok(all.blocked('new', 1)); all.right('p5'); assert.ok(!all.blocked('new', 1));

  // 转给别人: the same number twice is once.
  const no = crypto.randomUUID(), was = await balanceOf(db, A);
  assert.deepEqual(await Promise.all([1, 2, 3].map(() => sendTo(db, A, Z, 5_00, 'hi', no))), ['ok', 'ok', 'ok']);
  assert.equal(await balanceOf(db, A), was - 5_00); assert.equal(await sendTo(db, A, Z, 6_00, 'hi', no), 'conflict');
  assert.equal(await sendTo(db, A, A, 1, '', crypto.randomUUID()), 'self'); assert.equal(await sendTo(db, A, 999999999, 1, '', crypto.randomUUID()), 'missing'); assert.equal(await sendTo(db, A, Z, 9999_00, '', crypto.randomUUID()), 'balance');
  await ledgerOk(db);
});

test('邀请: seats, quotas, who may, and admins', { skip: !sql }, async () => {
  const db = sql!, C = await import('../worker/cards.ts');
  const [O, P, M, X, Y] = [881000, 881001, 881002, 881003, 881004], crowd = Array.from({ length: 12 }, (_, i) => 881100 + i);
  for (const u of [O, P, M, X, Y, ...crowd]) { await upsertUser(db, user(u)); await C.cardOf(db, u); }
  const boss = async () => { const s = await C.adminsOf(db); return (u: number) => u === O || s.has(u); };
  const take = async (code: string, u: number) => C.acceptInvite(db, code, u, await boss());
  const make = async (u: number, look: any, who: string | null, most = 1, minutes = 60) => C.invite(db, u, (await boss())(u), { look, who, most, minutes }) as Promise<any>;

  assert.equal(await make(X, 'pro', null), 'not_yours');
  // Twelve want five seats.
  const five = await make(O, 'pro', null, 5), got = await Promise.all(crowd.map((u) => take(five.code, u)));
  assert.equal(got.filter((r) => r === 'ok').length, 5); assert.equal(got.filter((r) => r === 'full').length, 7);
  assert.equal((await C.invitesOf(db, O))[0].taken.length, 5);
  const in1 = crowd[got.indexOf('ok')], out1 = crowd[got.indexOf('full')];
  assert.equal(await take(five.code, in1), 'taken'); assert.equal((await C.cardOf(db, in1)).inviter, 'u881000');

  // For one person.
  const p = await make(O, 'pro', 'U881001'); assert.equal(await take(p.code, X), 'other'); assert.equal(await take(p.code, O), 'self'); assert.equal(await take(p.code, P), 'ok');
  // Somebody who has not been here yet.
  const later = await make(O, 'pro', 'u881999'); await upsertUser(db, user(881999)); assert.equal(await take(later.code, X), 'other'); assert.equal(await take(later.code, 881999), 'ok');
  // Pro brings three, also when asked all at once; an ended one gives its seats back.
  const all = await Promise.all(Array.from({ length: 6 }, () => make(P, 'pro', null))); assert.equal(all.filter((r) => r === 'quota').length, 3);
  assert.equal(await make(P, 'max', null), 'not_yours'); assert.equal(await make(P, 'staff', 'u881003'), 'not_yours');
  const live = all.find((r) => typeof r !== 'string')!; assert.ok(await C.endInvite(db, P, live.id)); assert.equal(await take(live.code, X), 'over'); assert.ok(!(await C.moveInvite(db, P, live.id, 99)));
  assert.deepEqual(await C.rights(db, P, false), [{ look: 'pro', left: 1 }]);
  assert.ok(!(await C.endInvite(db, X, all.filter((r) => typeof r !== 'string')[1]!.id)), 'not mine');

  // Up, down, and up again; never above what was given.
  const m = await make(O, 'max', 'u881002'); assert.equal(await take(m.code, M), 'ok');
  assert.deepEqual((await C.rights(db, M, false)).map((r) => r.left), [10, 2]);
  // 签名: a PNG and nothing else, one for each, only its owner's.
  const png = (w = 8, h = 4, more = 40) => { const b = Buffer.alloc(33 + more + 12); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); b.write('IEND', b.length - 8, 'latin1'); return b.toString('base64'); };
  assert.ok(C.readSign(png())); for (const x of ['', 'x', '<svg>', png(0), png(5000), png(8, 4, 262_144), png().slice(0, 60), 'R0lGODlhAQABAAAAACw=' + png()]) assert.equal(C.readSign(x), null, x.slice(0, 20));
  await db`update cards set sign = '1,2 3,4;5,6' where user_id = ${M}`; assert.equal((await C.cardOf(db, M)).sign, '1,2 3,4;5,6', 'one of the first still shows');
  await C.setSign(db, M, C.readSign(png())); const s1 = (await C.cardOf(db, M)).sign; assert.match(s1!, /^\/api\/card\/sign\?v=\d+$/); assert.equal(Buffer.from((await C.signOf(db, M))!).toString('base64'), png()); assert.equal((await C.cardOf(db, P)).sign, null); assert.equal(await C.signOf(db, P), null);
  await new Promise((ok) => setTimeout(ok, 5)); await C.setSign(db, M, C.readSign(png(9))); assert.notEqual((await C.cardOf(db, M)).sign, s1, 'a new address for a new one');
  await C.setSign(db, M, null); assert.equal((await C.cardOf(db, M)).sign, null, 'the lines of before do not come back');
  assert.ok(await C.setTier(db, M, 'drip')); assert.equal((await C.cardOf(db, M)).tier, 'drip'); assert.ok(await C.setTier(db, M, 'max')); assert.ok(!(await C.setTier(db, P, 'max'))); assert.ok(!(await C.setTier(db, X, 'pro')));
  assert.equal(await take((await make(O, 'pro', 'u881002')).code, M), 'have');
  // Too late, and moved in time.
  const short = await make(O, 'pro', null); await db`update invites set ends_at = now() - interval '1 second' where id = ${short.id}`; assert.equal(await take(short.code, X), 'over');

  // Admins.
  assert.equal(await make(O, 'staff', 'nobody-at-all'), 'missing'); assert.equal(await make(O, 'staff', null), 'missing');
  const s = await make(O, 'staff', 'u881003'); assert.equal((await C.readInvite(db, s.code, P, await boss()))!.stand, 'other'); assert.equal(await take(s.code, X), 'ok'); assert.ok((await C.adminsOf(db)).has(X));
  assert.equal((await C.cardOf(db, X)).tier, 'drip', 'an admin is not Max');
  // Whoever is removed takes their open invitation to be an admin with them, and cannot use the old one again.
  const chain = await make(X, 'staff', 'u881004'); assert.ok(await C.endAdmin(db, X)); assert.ok(!(await C.endAdmin(db, X)));
  assert.equal(await take(chain.code, Y), 'over'); assert.equal(await take(s.code, X), 'taken'); assert.equal((await C.adminsOf(db)).size, 0);
  assert.equal(await take((await make(O, 'staff', 'u881003')).code, X), 'ok'); await C.endAdmin(db, X);
  assert.equal(await take(five.code, out1), 'full'); assert.equal(await C.readInvite(db, 'a'.repeat(16), X, await boss()), null);
});

test('判定器: the pool, what each has together, and who is paid when', { skip: !sql }, async () => {
  const db = sql!, R = await import('../worker/riddle.ts'), { sendPacket } = await import('../worker/tokens.ts'), { closePacket, LinkTaken } = await import('../worker/core.ts'), { paramsCommitment, seedCommitment } = await import('../web/public/judge/hb/index.mjs');
  const S = 882000, W = 882900, crowd = Array.from({ length: 12 }, (_, i) => 882001 + i), J = crypto.randomUUID(), K = crypto.randomUUID();
  for (const u of [S, W, ...crowd]) await upsertUser(db, user(u)); await adjust(db, S, 100_00, 't');
  const job = async (by = J) => (await R.nextRiddle(db, by))!, trial = async (r: any, uid: number, reply: any) => { assert.ok(r.id, JSON.stringify(r)); const j = await job(); assert.equal(j.id, r.id); assert.equal(await R.riddleDone(db, J, { id: j.id, ...reply }), null); return { j, out: (await R.trialOf(db, uid, r.id))!.result }; };

  // Written: only what passed its tests is there, and each time a new version.
  const params = [{ key: 'max', label: '最大', type: 'integer', min: 1, max: 1000, default: 100 }, { key: 'answer', label: '答案', type: 'integer', min: 1, max: 1000, revealAtEnd: true }, { key: 'back', label: '后门', type: 'text', reveal: 'never', required: false }];
  const said = { replies: [{ params, meta: { name: '猜' }, hongbao: { total: { min: 100 } }, network: null, unreadable: [], check: true, setup: true, explain: null }], own: { takes: 'text' }, tests: { runs: [{ name: 'a', passed: true }] } };
  const draft = (more: any = {}) => R.readDraft({ name: '猜数', about: '', source: 'export function judge() {}', tests: '{}', listed: true, ...more })!;
  const bad = await trial(await R.deploy(db, W, draft()), W, { ...said, tests: { runs: [{ name: 'a', passed: true }, { name: 'b', passed: false, problem: 'x' }] } }); assert.equal(bad.out.ok, false); assert.equal(bad.out.id, null);
  const net = await trial(await R.deploy(db, W, draft()), W, { ...said, replies: [{ ...said.replies[0], network: ['http://a.com/', 'https://drip.abnt.it/x'] }] }); assert.match(net.out.problems[0], /只能用 https/);
  assert.ok('problems' in await R.deploy(db, W, draft({ source: 'import x from "npm"' }))); assert.equal((await trial(await R.deploy(db, W, draft({ dry: true })), W, said)).out.id, null);
  const made = (await trial(await R.deploy(db, W, draft()), W, said)).out; assert.equal(made.n, 1); assert.equal((await trial(await R.deploy(db, W, draft({ id: made.id })), W, said)).out.n, 2);
  assert.ok('problems' in await R.deploy(db, S, draft({ id: made.id })), "not somebody else's");
  const [secret] = await db`insert into referees (author_id, name) values (${W}, 'x') returning id`; await db`insert into referee_versions (referee_id, n, source, tests, decl) select ${secret.id}, 1, source, tests, decl from referee_versions where referee_id = ${made.id} and n = 1`; assert.equal(await R.versionOf(db, secret.id, S), null, 'not in the 广场');
  const v = (await R.versionOf(db, made.id, S))!; assert.equal(v.n, 2); assert.deepEqual(v.decl.never, ['back']); assert.equal((await R.refereesOf(db, 'all', 'new', 0)).some((x) => x.id === made.id), false, 'not used yet');

  const prep = (total: number, params: unknown) => R.prepare(db, S, v, { title: 't', total, coin: null, params, keys: null }, async (x) => x);
  // The form: wrong at once, wrong by check(), and ready.
  assert.deepEqual((await prep(9_00, { max: 5000 }) as any).problems.map((p: any) => p.key), ['max', 'answer']); assert.ok('problems' in await prep(50, { answer: 7 }));
  assert.equal((await trial(await prep(9_00, { answer: 7 }), S, { replies: [{ answer: [{ key: 'answer', message: 'no' }] }, { answer: null }] })).out.problems[0].message, 'no');
  const send = async (total = 9_00, more: any = {}, p: any = { answer: 7, back: 'zz' }) => {
    const o: any = await prep(total, p), { j, out } = await trial(o, S, { replies: [{ answer: [] }, { answer: { state: { n: 0 }, view: { summary: 'go' } } }] }); assert.equal(out.ok, true); assert.equal(JSON.stringify(out).includes('state'), false); assert.equal(j.asks[1].setup.params.answer, 7);
    const m: any = await sendPacket(db, { senderId: S, kind: 'riddle', title: 't', total, count: 1, passwords: [], public: true, openAt: null, ttlHours: 1, tokensOk: false, ...more }, { make: (t, x) => R.openRiddle(t, x, o.id, '', 0) }); assert.ok(m.ok, JSON.stringify(m));
    const [q] = await db`select p.id, r.* from packets p join riddles r on r.packet_id = p.id where p.code = ${m.code}`; await assert.rejects(sendPacket(db, { senderId: S, kind: 'riddle', title: 't', total, count: 1, passwords: [], public: true, openAt: null, ttlHours: 1 }, { make: (t, x) => R.openRiddle(t, x, o.id, '', 0) }), R.Late, 'only once'); return { code: m.code as string, id: q.id as string, q };
  };
  const one = await send(), { code } = one; assert.equal(one.q.seal, paramsCommitment({ answer: 7 }, one.q.salt)); assert.equal(one.q.seed_seal, seedCommitment(one.id, one.q.seed)); assert.equal((await grab(db, code, crowd[0])).ok, false);
  assert.deepEqual(R.sortParams(v.decl, JSON.parse(one.q.params)), { shown: { max: 100 }, later: { answer: 7 }, never: { back: 'zz' } });

  // Everybody hands in at once, each twice: one of each waits, and only one of this 红包 is out at any moment.
  const h = await Promise.all(crowd.flatMap((u) => [1, 2].map(() => R.hand(db, code, u, ` a\n${u} `, null)))); assert.equal(h.filter((x) => x.ok).length, 12); assert.ok(h.filter((x) => !x.ok).every((x: any) => x.reason === 'waiting'));
  const got = (await Promise.all(Array.from({ length: 8 }, (_, i) => R.nextRiddle(db, i % 2 ? J : K)))).filter(Boolean); assert.equal(got.length, 1);
  let j = got[0]!, by = (await db`select judge_id from tries where id = ${j.id}`)[0].judge_id, seen = 0; assert.equal(await R.riddleDone(db, by === J ? K : J, { id: j.id, replies: [{ verdict: {} }] }), null, 'not its own');
  for (;;) {
    const s = j.asks[0].submission; assert.equal(s.state.n, seen, 'nothing lost between them'); assert.equal(s.hongbao.unclaimed, 9_00 - seen * 50); assert.match(s.input, /^a \d+$/); seen++;
    const twice = await Promise.all([1, 2, 3].map(() => R.riddleDone(db, by, { id: j.id, replies: [{ verdict: { add: 50, state: { n: seen }, message: 'ok', announce: 'hi', player: { state: seen } } }] }))); assert.equal(twice.filter(Boolean).length, 1); assert.deepEqual(twice.find(Boolean)!.paid, []);
    const n = await R.nextRiddle(db, by); if (!n) break; j = n;
  }
  assert.equal(seen, 12); assert.equal(await balanceOf(db, crowd[0]), 0, 'nobody is paid before they are settled');
  const play = async (c: string, u: number, verdict: any, b: any = { replies: [{ verdict }] }) => { const x = await R.hand(db, c, u, 'x', null); assert.ok(x.ok, JSON.stringify(x)); const y = await job(); return { ask: y.asks[0].submission, r: (await R.riddleDone(db, J, { id: y.id, ...b }))! }; };
  // Settled with what they have, then never again; another one at the table loses and is settled too.
  const a = await play(code, crowd[0], { add: 100, settle: true, others: [{ id: crowd[1], add: -9999 }, { id: crowd[2], add: 25, settle: true }] }); assert.equal(a.ask.player.pending, 50); assert.equal(a.ask.user.attempts, 1); assert.deepEqual(a.r.paid.sort((x, y) => x.id - y.id), [{ id: crowd[0], amount: 1_50 }, { id: crowd[2], amount: 75 }]);
  assert.equal(await balanceOf(db, crowd[0]), 1_50); assert.deepEqual(await R.hand(db, code, crowd[0], 'x', null), { ok: false, reason: 'already' }); assert.equal(a.r.news!.unclaimed, 9_00 - 600 - 100 + 50 - 25);
  const c1 = await play(code, crowd[3], {}); assert.deepEqual(c1.ask.claims.map((x: any) => x.amount).sort(), [1_50, 75]); assert.equal(c1.ask.hongbao.remaining, 9_00 - 2_25);
  // Wrong answers of the code change nothing, and five in a row stop it.
  for (const b of [{ err: 'boom' }, { replies: [{ error: { kind: 'threw', detail: 'x' } }] }, { replies: [{ verdict: { add: 1.5 } }] }, { replies: [{ verdict: { add: 5, others: [{ id: 5, add: 1 }] } }] }]) await play(code, crowd[4], null, b);
  assert.equal((await db`select pending from players where packet_id = ${one.id} and user_id = ${crowd[4]}`)[0].pending, '50'); await play(code, crowd[4], {}); assert.equal((await db`select fails from riddles where packet_id = ${one.id}`)[0].fails, 0);
  // More than there is: they get what is left, that is the end, and everybody else has theirs too.
  const end = await play(code, crowd[5], { add: 99_00 }); assert.equal(end.r.over, true); const took = await db`select taker_id, amount from shares where packet_id = ${one.id}`; assert.equal(took.reduce((n, x) => n + Number(x.amount), 0), 9_00); assert.ok(took.every((x) => x.taker_id)); assert.equal(await balanceOf(db, crowd[6]), 50);
  assert.deepEqual(await R.hand(db, code, S, 'x', null), { ok: false, reason: 'expired' }); await ledgerOk(db); assert.equal((await R.refereesOf(db, 'all', 'top', 0)).find((x) => x.id === made.id)!.used, 1);

  // Who may not: the author with somebody else's money, the blocked; the sender may, for nothing.
  const two = await send(4_00), was = await balanceOf(db, S); assert.deepEqual(await R.hand(db, two.code, W, 'x', null), { ok: false, reason: 'author' }); assert.deepEqual(await R.hand(db, two.code, crowd[2], 'x', 'py'), { ok: false, reason: 'bad_input' }); assert.deepEqual(await R.hand(db, two.code, crowd[2], 'x'.repeat(201), null), { ok: false, reason: 'bad_input' });
  await block(db, S, `u${crowd[2]}`); assert.deepEqual(await R.hand(db, two.code, crowd[2], 'x', null), { ok: false, reason: 'blocked' }); await unblock(db, S, crowd[2]);
  await play(two.code, S, { add: 3_00, settle: true }); assert.equal(await balanceOf(db, S), was); await play(two.code, crowd[8], { add: 1_00 }); await play(two.code, crowd[9], { add: 1_00 }); await ban(db, crowd[9], 't');
  // Ended early: what they have is theirs, the banned one's and the rest go back.
  const b8 = await balanceOf(db, crowd[8]); assert.equal(await closePacket(db, two.code, S), 'ok'); assert.equal(await balanceOf(db, crowd[8]), b8 + 1_00); assert.equal(await balanceOf(db, S), was + 3_00); await ledgerOk(db);

  // Its time is up while one is looked at: that one still counts.
  const three = await send(2_00); assert.ok((await R.hand(db, three.code, crowd[3], 'in time', null)).ok); assert.equal(await closePacket(db, three.code, S), 'entered'); const l = await job(); await db`update packets set expires_at = now() - interval '1 second' where id = ${three.id}`; await refundExpired(db);
  assert.equal((await db`select refunded_at from packets where id = ${three.id}`)[0].refunded_at, null); const b3 = await balanceOf(db, crowd[3]); await R.riddleDone(db, J, { id: l.id, replies: [{ verdict: { add: 30, state: 'a\0b' } }] }); await refundExpired(db); assert.equal(await balanceOf(db, crowd[3]), b3 + 30); assert.ok((await db`select refunded_at from packets where id = ${three.id}`)[0].refunded_at);
  // No machine comes back: given out three times, then given up. After a day the 红包 ends all the same.
  {
    // Given out and lost on the way: the machine does not name it, and gets it again; not while it is young, not another machine, not one that is being judged.
    const lost = await send(1_00); await R.hand(db, lost.code, crowd[0], 'x', null); const l = (await R.nextRiddle(db, J, false, []))!;
    assert.equal(await R.nextRiddle(db, J, false, []), null); await db`update tries set leased_at = now() - interval '20 seconds' where id = ${l.id}`;
    assert.equal(await R.nextRiddle(db, J), null); assert.equal(await R.nextRiddle(db, J, false, [l.id]), null); assert.equal(await R.nextRiddle(db, K, false, []), null); assert.equal((await R.nextRiddle(db, J, false, []))!.id, l.id);
    await db`update tries set state = 'done', why = 'broke' where id = ${l.id}`; await db`update packets set expires_at = now() - interval '25 hours' where id = ${lost.id}`; await refundExpired(db);
  }
  const four = await send(1_00); await R.hand(db, four.code, crowd[0], 'x', null); for (let i = 0; i < 3; i++) { assert.ok(await R.nextRiddle(db, J)); await db`update tries set leased_at = now() - interval '9 minutes' where state = 'running'`; }
  assert.equal(await R.nextRiddle(db, J), null); assert.equal((await db`select why from tries where packet_id = ${four.id}`)[0].why, 'broke'); for (let i = 0; i < 5; i++) await play(four.code, crowd[1], null, { err: 'boom' }); assert.deepEqual(await R.hand(db, four.code, crowd[1], 'x', null), { ok: false, reason: 'broken' });
  const b0 = await balanceOf(db, S); await db`update packets set expires_at = now() - interval '25 hours' where id = ${four.id}`; await refundExpired(db); assert.equal(await balanceOf(db, S), b0 + 1_00);
  assert.equal((await send(1_00, { link: 'mylink' })).code, 'mylink'); const b1 = await balanceOf(db, S); await assert.rejects(send(1_00, { link: 'mylink' }), LinkTaken); assert.equal(await balanceOf(db, S), b1);
  // The end by the code, with many paid in one go, while others end it too.
  const six = await send(6_00); for (const u of crowd.slice(0, 6)) await play(six.code, u, { add: 50 }); assert.ok((await R.hand(db, six.code, crowd[6], 'x', null)).ok); const f = await job(); await db`update packets set expires_at = now() where id = ${six.id}`; await Promise.all([R.riddleDone(db, J, { id: f.id, replies: [{ verdict: { add: 10, end: true } }] }), refundExpired(db), refundExpired(db)]); await refundExpired(db);
  assert.equal((await db`select sum(amount)::int as n from shares where packet_id = ${six.id} and taker_id is not null`)[0].n, 3_10); await ledgerOk(db);
});

test('比代码, as it is: who solves it first, less what was wrong before', { skip: !sql }, async () => {
  const db = sql!, C = await import('../worker/contest.ts'), { sendPacket } = await import('../worker/tokens.ts');
  const S = 883000, [A, B, D] = [883001, 883002, 883003], J = crypto.randomUUID(); for (const u of [S, A, B, D]) await upsertUser(db, user(u)); await adjust(db, S, 100_00, 't');
  await db`update entries set state = 'done', why = 'broke' where state <> 'done'`;
  const m: any = await sendPacket(db, { senderId: S, kind: 'code', title: 't', total: 6_00, count: 3, passwords: [], public: true, openAt: null, ttlHours: 1, tokensOk: false }, { make: (t, p) => C.createContest(t, p, { statement: 's', tests: JSON.stringify([{ in: '1', out: '1', show: true }]), score: 'first', ms: 1000 }, false, 0) });
  assert.ok(m.ok); const [p] = await db`select id from packets where code = ${m.code}`; await db`update packets set open_at = now() - interval '30 minutes' where id = ${p.id}`;
  const go = async (u: number, min: number, why: string | null) => { const e: any = await C.enter(db, m.code, u, 'py', 'x'); assert.ok(e.ok, JSON.stringify(e)); assert.equal(await C.nextEntry(db, J, false, false), null, 'an old machine is not given it'); const n = (await C.nextEntry(db, J, false, true))!; assert.equal(n.ms, 1000); await C.entryDone(db, J, { id: n.id, passed: why ? 0 : 1, why, ms: 12 }); await db`update entries set created_at = now() - make_interval(mins => ${30 - min}) where id = ${e.id}`; };
  await go(A, 5, 'wrong'); await go(A, 6, 'compile'); await go(A, 10, null); await go(A, 20, 'wrong'); await go(A, 25, null); await go(B, 25, null); await go(D, 26, 'time');
  // A: 10 minutes and one fine of 20; compiling wrong costs nothing, and neither does what comes after. B: 25.
  assert.deepEqual((await C.boardOf(db, p.id)).map((r) => [Number(r.user_id), Math.round(Number(r.points) / 60), r.wrong]), [[B, 25, 0], [A, 30, 1]]);
  await db`update packets set expires_at = now() where id = ${p.id}`; await C.settleContests(db, m.code); assert.equal(await balanceOf(db, B), 3_00); assert.equal(await balanceOf(db, A), 2_00); await ledgerOk(db);
});

test('余额容器: only its key tells, short and lost each write one letter', { skip: !sql }, async () => {
  const db = sql!;
  const { centsOf, dropPurse, newPurseKey, purseOf, tell } = await import('../worker/purse.ts');
  const { reserve } = await import('../worker/credit.ts');
  const { writeLetters } = await import('../worker/letters.ts');
  for (const [v, n] of [['12.34', 1234], [0.1, 10], ['-3', -300], ['1e5', null], ['', null], [null, null], ['NaN', null], ['9999999999', null], [{}, null]] as const) assert.equal(centsOf(v), n, String(v));
  await upsertUser(db, user(9100));
  await db`update users set mail_enc = 'a+9100@privaterelay.linux.do' where id = 9100`;
  const me = (u: number) => u === 9100, say = (key: string, body: unknown) => tell(db, `Bearer ${key}`, body, me);
  const letters = async () => { await writeLetters(db, 'https://x'); return (await db`select key, title from letters where user_id = 9100 order by id`).map((l) => l.key.split(':')[0]); };
  assert.equal(await purseOf(db, 9100), null);
  const old = await newPurseKey(db, 9100), key = await newPurseKey(db, 9100);
  assert.deepEqual([(await purseOf(db, 9100))!.trouble, (await purseOf(db, 9100))!.free], [null, null], 'waits for the first word');
  await say(key, { state: 'down' }); assert.equal((await purseOf(db, 9100))!.trouble, null, 'just set up, still opening');
  await db`update purses set created_at = now() - interval '11 minutes'`; assert.equal((await purseOf(db, 9100))!.trouble, 'down');
  assert.equal(await say(old, { state: 'ok', available: '1', soon: '0' }), 'key', 'a new key ends the old one');
  assert.equal(await tell(db, undefined, {}, me), 'key'); assert.equal(await tell(db, `Bearer ${key}`, { state: 'ok' }, () => false), 'key', 'not the owner any more');
  for (const bad of [null, {}, { state: 'x' }, { state: 'ok' }, { state: 'ok', available: 'a', soon: '0' }]) assert.equal(await say(key, bad), 'input');

  const keep = await reserve(db), all = formatAmount(keep.total + 5_00);
  assert.equal(await say(key, { state: 'ok', available: all, soon: '0.00' }), 'ok');
  let p = (await purseOf(db, 9100))!;
  assert.deepEqual([p.free, p.short, p.trouble, p.available], [formatAmount(Math.min(keep.total + 5_00 - keep.available, 5_00)), false, null, all]);
  assert.deepEqual(await letters(), []);
  // Short: not at the first look, once when it stays so.
  const short = { state: 'ok', available: formatAmount(keep.total - 2_00), soon: '0' };
  await say(key, short); assert.ok((await purseOf(db, 9100))!.short); assert.deepEqual(await letters(), []);
  await db`update purses set short_since = now() - interval '5 minutes'`;
  await say(key, short); assert.deepEqual(await letters(), ['purse-short']); await say(key, short); assert.deepEqual(await letters(), ['purse-short']);
  await say(key, { state: 'ok', available: all, soon: 0 }); assert.equal((await db`select short_since from purses`)[0].short_since, null);
  // The login ran out: a word at once in the 后台, a letter after a while, one.
  await say(key, { state: 'login' }); p = (await purseOf(db, 9100))!; assert.deepEqual([p.trouble, p.available], ['login', all], 'the last balance stays');
  assert.deepEqual(await letters(), ['purse-short']);
  await db`update purses set read_at = now() - interval '25 minutes'`;
  assert.deepEqual(await letters(), ['purse-short', 'purse-lost']); assert.deepEqual(await letters(), ['purse-short', 'purse-lost']);
  // Credit down: not before two hours. Silence: whatever it said last.
  await db`update purses set state = 'down', read_at = now() - interval '26 minutes'`; assert.equal((await letters()).length, 2);
  await db`update purses set state = 'ok', heard_at = now() - interval '27 minutes', read_at = now() - interval '27 minutes'`;
  assert.equal((await purseOf(db, 9100))!.trouble, 'silent'); assert.equal((await letters()).length, 3);
  await dropPurse(db, 9100); assert.equal((await letters()).length, 3); assert.equal(await say(key, short), 'key');
});

test('判定器, wider: 联网 with 密钥 and token, link params, 加注', { skip: !sql }, async () => {
  const db = sql!, R = await import('../worker/riddle.ts'), N = await import('../worker/net.ts'), { raise, raisesOf } = await import('../worker/raise.ts'), { sendPacket } = await import('../worker/tokens.ts'), { closePacket } = await import('../worker/core.ts');
  const S = 887000, W = 887900, [a, b2, c3] = [887001, 887002, 887003], J = crypto.randomUUID(), K = crypto.randomUUID(), seal = async (x: string) => `sealed ${x}`, open = async (x: string) => x.slice(7), O = 'https://drip.test';
  for (const u of [S, W, a, b2, c3]) { await upsertUser(db, user(u)); await adjust(db, u, 50_00, 't'); }
  const trial = async (r: any, uid: number, reply: any) => { assert.ok(r.id, JSON.stringify(r)); const j = (await R.nextRiddle(db, J))!; await R.riddleDone(db, J, { id: j.id, ...reply }); return { j, out: (await R.trialOf(db, uid, r.id))!.result }; };
  const params = [{ key: 'at', label: '地址', type: 'url' }, { key: 'k', label: '钥匙', type: 'key', to: { param: 'at' } }], network = [{ url: 'https://api.a.com/v1/', token: true }, { param: 'at' }, 'https://plain.b.com/'];
  const said = (more: any = {}) => ({ replies: [{ params, meta: { name: '网', page: 'https://game.a.com/x', raise: true, points: true }, hongbao: null, network, unreadable: [], check: null, setup: null, explain: null, ...more }], own: { takes: 'text' }, tests: { runs: [{ name: 'a', passed: true }] } });
  const draft = R.readDraft({ name: '网', source: 'def judge(s, tools): pass', lang: 'py', tests: '{}', listed: true })!;
  assert.match((await trial(await R.deploy(db, W, draft), W, said({ network: null }))).out.problems[0], /密钥/); assert.match((await trial(await R.deploy(db, W, draft), W, said({ network: [...network.slice(0, 2), 'https://credit.linux.do/'] }))).out.problems.join(), /linux\.do/);
  const { out: made, j: dj } = await trial(await R.deploy(db, W, draft), W, said()); assert.ok(made.id, JSON.stringify(made)); assert.equal(dj.lang, 'py'); const v = (await R.versionOf(db, made.id, S))!; assert.equal(v.lang, 'py');

  // The 密钥 is not among what the code gets, and is asked for.
  const x = (keys: unknown, more: any = {}) => ({ title: 't', total: 10_00, coin: null, params: { at: 'https://Mine.example.com/api' }, keys, ...more });
  assert.deepEqual((await R.prepare(db, S, v, x({}), seal) as any).problems.map((p: any) => p.key), ['k']); assert.equal((await R.prepare(db, S, v, x({ k: 'a' }, { params: { at: 'https://m.com/', k: 'a' } }), seal) as any).problems[0].key, 'k');
  const send = async () => { const o: any = await R.prepare(db, S, v, x({ k: 'SECRET' }), seal), { j, out } = await trial(o, S, { replies: [{ answer: [] }, { answer: null }] }); assert.equal(out.ok, true); assert.equal(JSON.stringify(j).includes('SECRET'), false);
    const m: any = await sendPacket(db, { senderId: S, kind: 'riddle', title: 't', total: 10_00, count: 1, passwords: [], public: true, openAt: null, ttlHours: 1 }, { make: (t, p) => R.openRiddle(t, p, o.id, '', 0, null, true) }); assert.ok(m.ok); return { code: m.code as string, id: (await db`select id from packets where code = ${m.code}`)[0].id as string }; };
  const one = await send(); assert.equal((await db`select site, vault from riddles where packet_id = ${one.id}`)[0].site, 'https://game.a.com/x');

  // Only hands of its own take it; what it asks is held to the list, counted, and dressed here.
  assert.ok((await R.hand(db, one.code, a, 'hi', null, 'from_9')).ok); assert.equal(await R.nextRiddle(db, J), null); const j = (await R.nextRiddle(db, J, true))!;
  assert.equal(j.asks[0].submission.param, 'from_9'); assert.deepEqual(j.asks[0].network, { list: ['https://api.a.com/v1/', 'https://mine.example.com/api/', 'https://plain.b.com/'], mode: 'live' }); assert.equal(JSON.stringify(j).includes('SECRET'), false);
  const seen: { url: string; h: Headers; init: any }[] = []; let answer = () => new Response('{"ok":1}', { status: 201, headers: { 'set-cookie': 'a=b', 'x-y': '1' } });
  const f = (async (url: string, init: any) => { seen.push({ url, h: init.headers, init }); return answer(); }) as unknown as typeof fetch, ask = (url: string, more: any = {}, by = J, id = j.id) => N.askFor(db, by, { id, method: 'GET', url, headers: [['accept', 'x'], ['cookie', 'c=1']], ...more }, { secret: 's3', origin: O, open }, f) as Promise<any>;
  assert.equal(await ask('https://plain.b.com/', {}, K), null, 'another machine'); assert.equal(await ask('https://plain.b.com/', {}, J, crypto.randomUUID()), null);
  const r1 = await ask('https://mine.example.com/api/x?q=1', { method: 'POST', body: Buffer.from('hey').toString('base64') }); assert.equal(r1.status, 201); assert.equal(Buffer.from(r1.body, 'base64').toString(), '{"ok":1}'); assert.equal(r1.headers.some(([k]: any) => k === 'set-cookie'), false);
  assert.equal(seen[0].h.get('authorization'), 'Bearer SECRET'); assert.equal(seen[0].h.get('x-hb-hongbao'), one.code); assert.equal(seen[0].init.redirect, 'manual'); assert.equal(Buffer.from(seen[0].init.body).toString(), 'hey');
  // The token: signed, for that site only, and not to be mistaken for a viewer's.
  const [h, body, sig] = seen[0].h.get('x-hb-token')!.split('.'), claims = JSON.parse(Buffer.from(body, 'base64url').toString()), { keys: [pub] } = await N.publicKeys('s3'); assert.deepEqual([claims.iss, claims.aud, claims.hongbao, claims.sender, claims.judge, claims.exp - claims.iat], [`${O}/judge`, 'https://mine.example.com', one.code, String(S), made.id, 60]);
  const k = await crypto.subtle.importKey('jwk', pub as any, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']); assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, Buffer.from(sig, 'base64url'), Buffer.from(`${h}.${body}`))); assert.equal(JSON.parse(Buffer.from(h, 'base64url').toString()).kid, pub.kid); assert.notEqual((await N.publicKeys('s4')).keys[0].kid, pub.kid);
  await ask('https://plain.b.com/'); assert.equal(seen[1].h.get('authorization'), null); assert.equal(seen[1].h.get('x-hb-token'), null);
  assert.match((await ask('https://evil.com/')).refused, /白名单/); assert.equal(seen.length, 2); assert.match((await ask('https://plain.b.com/')).refused, /3 个请求/, 'a refused one counts too');
  await db`update tries set asked = 0 where id = ${j.id}`; answer = () => new Response('x'.repeat(70_000)); assert.match((await ask('https://plain.b.com/')).refused, /超过/); answer = () => { throw new Error('dns'); }; assert.match((await ask('https://plain.b.com/')).refused, /连不上/); assert.match((await ask('https://plain.b.com/', { headers: [['X-Hb-Token', 'fake']] })).refused, /不能设/);
  // It says which link this person shares; the next one comes by it.
  await R.riddleDone(db, J, { id: j.id, replies: [{ verdict: { add: 100, player: { param: 'u-1' } } }] }); assert.equal((await db`select param from players where packet_id = ${one.id}`)[0].param, 'u-1'); assert.equal(await ask('https://plain.b.com/'), null, 'over');

  // 加注: the pool grows, once for each request, and the code hears of it.
  const held = async () => 0, add = (u: number, n: number, q: string, code = one.code) => raise(db, code, u, n, q, held);
  const many = await Promise.all([1, 2, 3].map(() => add(b2, 5_00, 'req-1'))); assert.ok(many.every((m) => m.ok && m.total === 15_00)); assert.equal(await balanceOf(db, b2), 45_00); assert.deepEqual(await add(b2, 6_00, 'req-1'), { ok: false, reason: 'conflict' }); assert.deepEqual(await add(b2, 99_00, 'req-2'), { ok: false, reason: 'balance' });
  await db`update riddles set open_raise = false where packet_id = ${one.id}`; assert.deepEqual(await add(b2, 1_00, 'req-3'), { ok: false, reason: 'closed' }); assert.ok((await add(S, 2_00, 'req-4')).ok); assert.equal((await raisesOf(db, one.id)).raised, 7_00);
  await R.hand(db, one.code, c3, 'x', null); const j2 = (await R.nextRiddle(db, J, true))!; assert.deepEqual([j2.asks[0].submission.hongbao.total, j2.asks[0].submission.hongbao.raised, j2.asks[0].submission.hongbao.unclaimed], [17_00, 7_00, 16_00]); await R.riddleDone(db, J, { id: j2.id, replies: [{ verdict: { add: 6_00, settle: true } }] });
  // What nobody won goes to the sender, what others added too. The 密钥 is gone.
  const was = await balanceOf(db, S); assert.equal(await closePacket(db, one.code, S), 'ok'); assert.equal(await balanceOf(db, S), was + 10_00); await ledgerOk(db); assert.deepEqual(await add(S, 1_00, 'req-5'), { ok: false, reason: 'expired' }); assert.equal((await db`select vault from riddles where packet_id = ${one.id}`)[0].vault, null);
});

test('三方积分: whole steps only, paid once, and what happens when it cannot be paid', { skip: !sql }, async () => {
  const db = sql!, P = await import('../worker/points.ts'), L = await import('../worker/ldc.ts'), R = await import('../worker/riddle.ts'), { sendPacket } = await import('../worker/tokens.ts');
  const { shownAmount } = P; assert.deepEqual([shownAmount(12345), shownAmount(30000, { currency: 'points', step: 100 }), shownAmount(-1250, { currency: 'points', step: 10 }), shownAmount(5, { currency: 'points', step: 5 })], ['123.45', '300', '-12.5', '0.05']);
  for (const [u, w] of [['https://a.com/hb/', 'https://a.com/hb'], ['http://a.com', null], ['https://1.2.3.4/', null], ['https://localhost/', null], ['https://x.linux.do/', null], ['https://drip.test/', null], ['https://a.com:8443/', null], ['https://a.com/?x', null]] as const) assert.equal(P.readUrl(u, 'drip.test'), w, u);
  // Another site, which keeps to the protocol.
  const S = 884000, [a, b, c, d] = [884001, 884002, 884003, 884004], at = new Map<number, number>([[S, 100_000], [a, 0], [b, 0]]), did = new Map<string, any>(); let mood = '', calls = 0;
  const site = (step: number) => (async (url: string, init: any) => {
    calls++; const q = JSON.parse(init.body), say = (x: object) => new Response(JSON.stringify(x));
    if (mood === 'dead') throw new Error('net'); if (init.headers.Authorization !== 'Bearer good') return say({ result: 'key_invalid' });
    if (url.endsWith('/balance')) return say({ result: 'ok', account: { id: S, username: 'boss' }, available: String(at.get(S)) });
    const old = did.get(q.out_trade_no); if (url.endsWith('/query')) return say(old ?? { result: 'not_found' });
    if (old) return say(old.amount === q.amount && old.to.id === q.to.id ? old : { result: 'conflict' }); if (Number(q.amount) % step) return say({ result: 'bad_request' }); if (!at.has(q.to.id)) return say({ result: 'no_recipient' }); if (at.get(S)! < Number(q.amount)) return say({ result: 'insufficient' });
    at.set(S, at.get(S)! - Number(q.amount)); at.set(q.to.id, at.get(q.to.id)! + Number(q.amount)); const x = { result: 'ok', trade_no: `t${did.size}`, amount: q.amount, to: { id: q.to.id } }; did.set(q.out_trade_no, x);
    if (mood === 'mute') throw new Error('lost'); return say(x); }) as unknown as typeof fetch;
  const steps = await P.testPoints('https://a.com/hb', 'good', 100, a, site(100)); assert.ok(steps.every((s) => s.ok) && steps.length === 13, JSON.stringify(steps.filter((s) => !s.ok))); assert.equal(at.get(a), 100); at.set(a, 0); at.set(S, 100_000);
  assert.equal((await P.testPoints('https://a.com/hb', 'bad', 100, a, site(100))).at(-1)!.ok, false);

  for (const u of [S, a, b, c, d]) await upsertUser(db, user(u));
  const [p] = await db`insert into points (name, unit, step, url, added_by, on_) values ('星星', '星', 100, 'https://a.com/hb', ${S}, true) returning id`, coin = (await P.pointsOf(db, p.id))!;
  const base = { senderId: S, kind: 'lucky' as const, title: 'x', total: 10_00, count: 3, passwords: [], public: true, openAt: null, ttlHours: 1 }, open = async (x: string) => x, f = site(100);
  assert.equal(await L.createLdcPacket(db, base, coin), null, 'no key yet'); await db`insert into points_keys (user_id, points_id, key_enc, account) values (${S}, ${p.id}, 'good', 'boss')`;
  const one = (await L.createLdcPacket(db, base, coin))!; assert.ok((await db`select amount from shares where packet_id = ${one.id}`).every((s) => Number(s.amount) % 100 === 0)); assert.equal(await P.promised(db, S, p.id), 10_00); assert.equal(await balanceOf(db, S), 0);
  const take = async (u: number) => { const r = await L.grabLdc(db, one.code, u); assert.ok(r.ok, JSON.stringify(r)); return { r, pay: await L.payPoints(db, r.url!, 'good', { id: r.payout, userId: u, username: 'u', amount: r.amount, title: r.title, keep: false }, f) }; };
  const g = await take(a); assert.equal(g.pay.status, 'done'); assert.equal(at.get(a), g.r.amount);
  // Nobody there: the share is free again.
  assert.equal((await take(c)).pay.status, 'void'); assert.equal((await db`select count(*)::int as n from shares where packet_id = ${one.id} and taker_id is null`)[0].n, 2);
  // The answer was lost: asked again with the same number, it is not paid twice.
  mood = 'mute'; const h = await take(b); assert.equal(h.pay.status, 'done', 'the query finds it'); assert.equal(at.get(b), h.r.amount); mood = 'dead'; at.set(c, 0); const w = await take(c); assert.equal(w.pay.status, 'pending'); mood = '';
  await L.retryPayouts(db, open, { packetId: one.id, limit: 9, waitSeconds: 0 }, f); assert.equal(at.get(c), w.r.amount); assert.equal(at.get(S), 100_000 - 10_00);

  // A 判定器 counts in whole points; what it gives is paid there. Whoever has no account keeps it until they do.
  const J = crypto.randomUUID(), trial = async (r: any, uid: number, reply: any) => { assert.ok(r.id, JSON.stringify(r)); const j = (await R.nextRiddle(db, J))!; await R.riddleDone(db, J, { id: j.id, ...reply }); return { j, out: (await R.trialOf(db, uid, r.id))!.result }; };
  const made = (await trial(await R.deploy(db, S, R.readDraft({ name: '积', source: 'export function judge() {}', tests: '{}' })!), S, { replies: [{ params: null, meta: { name: '积', points: true }, hongbao: null, network: null, unreadable: [] }], own: {}, tests: { runs: [{ name: 'a', passed: true }] } })).out, v = (await R.versionOf(db, made.id, S))!, seal = async (x: string) => x;
  const x = { title: 't', total: 20_00, coin, params: {}, keys: null }; assert.match((await R.prepare(db, S, v, { ...x, total: 20_50 }, seal) as any).problems[0].message, /整数倍/); assert.match((await R.prepare(db, S, { ...v, decl: { ...v.decl, points: false } }, x, seal) as any).problems[0].message, /不能发三方积分/);
  const o: any = await R.prepare(db, S, v, x, seal), { j: jo } = await trial(o, S, { replies: [{ answer: [] }, { answer: null }] }); assert.deepEqual([jo.asks[1].setup.hongbao.total, jo.asks[1].setup.hongbao.step, jo.asks[1].setup.hongbao.unit], [20, '1', '星']);
  const m: any = await sendPacket(db, { ...base, kind: 'riddle', title: 't', total: 20_00, count: 1 }, { make: (t, q) => R.openRiddle(t, q, o.id, '', 0, coin) }), [q] = await db`select id from packets where code = ${m.code}`;
  const play = async (u: number, verdict: any) => { assert.ok((await R.hand(db, m.code, u, 'x', null)).ok); const j = (await R.nextRiddle(db, J))!; return { s: j.asks[0].submission, r: (await R.riddleDone(db, J, { id: j.id, replies: [{ verdict }] }))! }; }, before = at.get(a)!;
  const y = await play(a, { add: 7, settle: true }); assert.equal(y.s.hongbao.total, 20); assert.equal(y.r.owed, q.id); assert.equal(y.r.news!.unclaimed, 13_00); assert.deepEqual(y.r.paid, [{ id: a, amount: 7_00 }]); assert.equal(await balanceOf(db, a), 0);
  await Promise.all([1, 2, 3].map(() => L.retryPayouts(db, open, { packetId: q.id, limit: 9, waitSeconds: 0 }, f))); assert.equal(at.get(a), before + 7_00, 'once');
  const z = await play(d, { add: 3, settle: true }); assert.equal(z.s.claims[0].amount, 7); await L.retryPayouts(db, open, { packetId: q.id, limit: 9, waitSeconds: 0 }, f); const st = async () => (await db`select o.status, p.paused from payouts o join packets p on p.id = o.packet_id where o.packet_id = ${q.id} and o.user_id = ${d}`)[0]; assert.deepEqual({ ...(await st()) }, { status: 'failed', paused: null });
  at.set(d, 0); await L.retryPayouts(db, open, { packetId: q.id, userId: d, limit: 1, waitSeconds: 0 }, f); assert.equal((await st()).status, 'done'); assert.equal(at.get(d), 3_00);
  // The sender has nothing left there: it stops, and goes on once there is something.
  at.set(S, 0); await play(b, { add: 5, settle: true }); await L.retryPayouts(db, open, { packetId: q.id, limit: 9, waitSeconds: 0 }, f); assert.deepEqual(await R.hand(db, m.code, c, 'x', null), { ok: false, reason: 'paused' }); at.set(S, 50_00); await L.retryPayouts(db, open, { packetId: q.id, limit: 9, waitSeconds: 0 }, f); assert.ok((await R.hand(db, m.code, c, 'x', null)).ok);
  await db`update tries set state = 'done' where packet_id = ${q.id}`; const s0 = await balanceOf(db, S); await db`update packets set expires_at = now() where id = ${q.id}`; await refundExpired(db); assert.equal(await balanceOf(db, S), s0, 'nothing comes back: nothing was taken'); await ledgerOk(db); assert.ok(calls > 20);
});

test('随机立减: says why there was none, and counts with the card and a 转入 too', { skip: !sql }, async () => {
  const db = sql!, { room, readPromo, usualDevice } = await import('../worker/promo.ts'), { payOrder } = await import('../worker/open.ts');
  const [boss, shop, a, b] = [885000, 885001, 885002, 885003]; for (const u of [boss, shop, a, b]) { await upsertUser(db, user(u)); await adjust(db, u, 100_00, 't'); await db`insert into devices (id, user_id, browser, system, browser_id, fp, hw, net, expires_at) values (${`d${u}`}, ${u}, 'Chrome', 'Mac', ${`b${u}`}, ${`f${u}`}, ${`h${u}`}, ${`n${u}`}, now() + interval '1 day')`; }
  await db`insert into pay_apps (pid, owner_id, name, home_url, notify_url, return_url, secret_enc, promo) values ('p885', ${shop}, '店', 'https://n.test/', 'https://n.test/n', 'https://n.test/b', 's', true)`; await db`update pay_orders set off = 0`; await db`update promo set payer_id = ${boss}, days = '{1,2,3,4,5,6,7}', min_off = 1, max_off = 200, min_order = 100, day_total = 10000, shop_total = 10000`;
  const say = async (u: number, amount = 10_00) => ((await room(db, await readPromo(db), { pid: 'p885', owner: shop, amount }, u, `d${u}`)) as any), order = async (id: string) => db`insert into pay_orders (id, pid, out_trade_no, name, amount, notify_url, return_url, expires_at) values (${id}, 'p885', ${id}, 'x', 1000, 'https://n.test/n', 'https://n.test/b', now() + interval '1 hour')`;
  assert.deepEqual([(await say(boss)).say, (await say(shop)).say, (await say(a, 50)).say, (await say(a)).ok], ['sponsor', 'seller', 'small', true]);
  // Nothing is said to somebody who looks like cheating.
  await db`update devices set browser_id = ${`b${shop}`} where user_id = ${b}`; assert.deepEqual(await say(b), { ok: false, why: 'own' });
  assert.equal(await usualDevice(db, a), `d${a}`); assert.equal(await usualDevice(db, 1), null); await order('o885a'); assert.equal(await payOrder(db, 'o885a', a, await usualDevice(db, a), () => 50), 'ok'); assert.equal((await say(a)).say, 'had'); await order('o885b'); await payOrder(db, 'o885b', boss, `d${boss}`); assert.deepEqual({ ...(await db`select off, off_say from pay_orders where id = 'o885b'`)[0] }, { off: '0', off_say: 'sponsor' });
  await db`update promo set day_total = 50`; await db`update devices set browser_id = 'other' where user_id = ${b}`; assert.equal((await say(b)).say, 'spent'); await db`update promo set payer_id = null`; assert.deepEqual(await say(a), { ok: false }); await ledgerOk(db);
});

test('争议追踪 through a 红包 that others added to', { skip: !sql }, async () => {
  const db = sql!, { traceDisputes } = await import('../worker/trace.ts'), [S, bad, x, y] = [886000, 886001, 886002, 886003]; for (const u of [S, bad, x, y]) await upsertUser(db, user(u)); await adjust(db, S, 10_00, 't');
  // `bad` pays 10 in, gives all of it to somebody's pool of 10, two win 8 and 4 and the rest goes to the sender.
  await db`insert into credit_orders (id, user_id, dir, gross, net, status, done_at, disputed_at) values ('in886', ${bad}, 'in', 1000, 1000, 'disputed', now(), now())`;
  const led = (u: number, d: number, kind: string, ref: string) => db`with w as (update wallets set balance = balance + ${d} where user_id = ${u} returning balance) insert into ledger (user_id, delta, balance_after, kind, ref) select ${u}, ${d}, balance, ${kind}, ${ref} from w`;
  await led(bad, 1000, 'deposit', 'in886'); await led(S, -1000, 'send', 'pk886'); await led(bad, -1000, 'send', 'pk886'); await led(x, 800, 'grab', 'pk886'); await led(y, 400, 'grab', 'pk886'); await led(S, 800, 'refund', 'pk886');
  await db`update wallets set owed = 1000 where user_id = ${bad}`; const c = (await traceDisputes(db)).find((k) => k.userId === bad); assert.ok(c, 'followed'); assert.deepEqual(Object.fromEntries(c.holders.map((h) => [h.userId, h.here])), { [x]: 400, [y]: 200, [S]: 400 });
});

test('拼手气 can be worked out again from its seed, and only from that', async () => {
  const { draw, drawn, sealOf } = await import('../worker/draw.ts'), packet = '00000000-0000-4000-8000-000000000001';
  for (const rule of [{ name: 'double' }, { name: 'cut' }, { name: 'band', spread: 20 }] as const) for (const [total, count, step] of [[1000, 5, 1], [1, 1, 1], [MAX_TOTAL, 1000, 1], [70_000, 9, 100]]) {
    const d = { packet, n: 0, total, count, step, rule }, a = await draw(d);
    assert.equal(a.amounts.length, count); assert.equal(a.amounts.reduce((x, y) => x + y, 0), total); assert.ok(a.amounts.every((x) => x >= step && x % step === 0));
    assert.deepEqual(await drawn(d, a.seed), a.amounts); assert.equal(await sealOf(packet, 0, a.seed), a.seal);
    if (count > 4) { assert.notDeepEqual(await drawn(d, '0'.repeat(64)), a.amounts); assert.notDeepEqual(await drawn({ ...d, n: 1 }, a.seed), a.amounts); }
  }
  // Written down once: whoever checks an old 红包 must get the same for ever.
  assert.deepEqual(await drawn({ packet, n: 0, total: 1000, count: 5, step: 1, rule: { name: 'double' } }, 'ab'.repeat(32)), [286, 96, 119, 205, 294]);
  // Nobody favoured by position here either.
  const sum = [0, 0, 0, 0, 0]; for (let i = 0; i < 4000; i++) (await draw({ packet, n: 0, total: 5000, count: 5, step: 1, rule: { name: 'cut' } })).amounts.forEach((x, k) => (sum[k] += x));
  for (const s of sum) assert.ok(Math.abs(s / 4000 - 1000) < 80, `${sum}`);
});

test('加注 to any 红包: new shares behind the old, once for each request, and nothing lost', { skip: !sql }, async () => {
  const db = sql!, { raise, proofOf } = await import('../worker/raise.ts'), { drawn, sealOf } = await import('../worker/draw.ts'), { closePacket, takersOf } = await import('../worker/core.ts'), { createToken, readToken, sendPacket, sentToday } = await import('../worker/tokens.ts');
  const S = 889000, [a, b2, c3, d4] = [889001, 889002, 889003, 889004], held = async () => 0; for (const u of [S, a, b2, c3, d4]) { await upsertUser(db, user(u)); await adjust(db, u, 100_00, 't'); }
  const send = async (o: any = {}) => (await createPacket(db, { senderId: S, kind: 'lucky', title: 't', total: 10_00, count: 2, passwords: [], public: false, openAt: null, ttlHours: 1, ...o }))!;
  const add = (code: string, u: number, n: number, count: number | null, q = crypto.randomUUID() as string) => raise(db, code, u, n, q, held, count), sum = async (id: string) => (await db`select p.total, p.count, (select sum(amount)::bigint from shares where packet_id = p.id) as sum, (select count(*)::int from shares where packet_id = p.id) as n from packets p where id = ${id}`)[0];
  const p = await send(), before = await db`select idx, amount from shares where packet_id = ${p.id} order by idx`;
  // Nothing is told while a share is free.
  assert.deepEqual((await proofOf(db, p.code))!.batches.map((x) => [x.n, x.seed, x.shares, x.seal.length]), [[0, null, null, 64]]);
  assert.ok((await grab(db, p.code, a)).ok); assert.equal((await proofOf(db, p.code))!.batches[0].seed, null); assert.ok((await grab(db, p.code, b2)).ok); assert.ok(await takersOf(db, p.code)); assert.ok((await proofOf(db, p.code))!.batches[0].seed);
  // Empty, and then there are some again. The same request five times adds once.
  const five = await Promise.all([1, 2, 3, 4, 5].map(() => add(p.code, a, 6_00, 3, 'raise-one'))); assert.ok(five.every((x) => x.ok && x.total === 16_00), JSON.stringify(five)); assert.equal(five.filter((x) => x.ok && !x.again).length, 1);
  assert.deepEqual(await add(p.code, a, 6_00, 2, 'raise-one'), { ok: false, reason: 'conflict' }); assert.equal(await takersOf(db, p.code), null);
  let s = await sum(p.id); assert.deepEqual([Number(s.total), s.count, Number(s.sum), s.n], [16_00, 5, 16_00, 5]); assert.deepEqual((await db`select idx, amount from shares where packet_id = ${p.id} and idx < 2 order by idx`).map((x) => x.amount), before.map((x) => x.amount), 'the old ones stay');
  const half = (await proofOf(db, p.code))!; assert.ok(half.batches[0].seed); assert.equal(half.batches[1].seed, null); assert.equal(half.batches[1].shares, null);
  assert.deepEqual(await grab(db, p.code, a), { ok: false, reason: 'already' }); assert.ok((await grab(db, p.code, c3)).ok);
  // Not these.
  for (const [r, why] of [[add(p.code, a, 2_00, null), 'count'], [add(p.code, a, 1_00, 101), 'count'], [add(p.code, a, 10_00, 996), 'most'], [add(p.code, a, 999_00, 3), 'balance'], [add('nope2345', a, 1_00, 1), 'missing']] as const) assert.deepEqual(await r, { ok: false, reason: why });
  await db`update packets set open_raise = false where id = ${p.id}`; assert.deepEqual(await add(p.code, a, 1_00, 1), { ok: false, reason: 'closed' }); assert.ok((await add(p.code, S, 1_00, 1)).ok);
  await db`update packets set open_raise = true where id = ${p.id}`; await block(db, S, user(d4).username); assert.deepEqual(await add(p.code, d4, 1_00, 1), { ok: false, reason: 'blocked' }); await unblock(db, S, d4);
  // The end: what is left is the sender's, everything can be worked out again, and no more comes in.
  const left = Number((await db`select sum(amount)::bigint as n from shares where packet_id = ${p.id} and taker_id is null`)[0].n), was = await balanceOf(db, S); assert.equal(await closePacket(db, p.code, S), 'ok'); assert.equal(await balanceOf(db, S), was + left); await ledgerOk(db);
  const end = (await proofOf(db, p.code))!; assert.equal(end.batches.length, 3);
  for (const x of end.batches) { assert.equal(await sealOf(end.id, x.n, x.seed!), x.seal); assert.deepEqual(await drawn({ packet: end.id, n: x.n, total: x.total, count: x.count, step: x.step, rule: { name: 'double' } }, x.seed!), x.shares!.map((y) => y.amount)); }
  assert.deepEqual(end.batches[0].shares!.map((x) => x.who), [`u${a}`, `u${b2}`]); assert.deepEqual(await add(p.code, a, 1_00, 1), { ok: false, reason: 'expired' });

  // 均分: as much as the others have, or not at all.
  const e = await send({ kind: 'equal', total: 10_01, count: 4 }); assert.equal(await proofOf(db, e.code), null); assert.deepEqual(await add(e.code, a, 5_00, 1), { ok: false, reason: 'count' }); assert.ok((await add(e.code, a, 5_00, 2)).ok);
  assert.deepEqual((await db`select amount from shares where packet_id = ${e.id} order by idx`).map((x) => Number(x.amount)), [251, 250, 250, 250, 250, 250]);
  // 比代码: by parts, first the most; the same for each stays so.
  const code = async (all: number[]) => { const k = (await createPacket(db, { senderId: S, kind: 'code', title: 't', total: all.reduce((x, y) => x + y, 0), count: all.length, passwords: [], public: false, openAt: null, ttlHours: 1 }, 0, all))!; for (let i = 0; i < 3; i++) assert.ok((await add(k.code, a, 1_00, null)).ok); return (await db`select amount from shares where packet_id = ${k.id} order by idx`).map((x) => Number(x.amount)); };
  assert.deepEqual(await code([300, 200, 100]), [450, 299, 151]); assert.deepEqual(await code([4, 3, 3]), [106, 102, 102]);
  // Many at once, taking and adding: every 分 is somewhere.
  const m = await send({ total: 20_00, count: 10 }), us = Array.from({ length: 40 }, (_, i) => 889100 + i); for (const u of us) { await upsertUser(db, user(u)); await adjust(db, u, 10_00, 't'); }
  await Promise.all(us.map((u, i) => (i % 2 ? add(m.code, u, 1_00 + i, 1 + (i % 4)) : grab(db, m.code, u)))); s = await sum(m.id); assert.equal(Number(s.total), Number(s.sum)); assert.equal(s.count, s.n); await closePacket(db, m.code, S); await ledgerOk(db);

  // What others add is not what a 令牌 has sent.
  const tok = (await readToken(db, (await createToken(db, S, 'x', 20_00))!))!, by: any = await sendPacket(db, { senderId: S, kind: 'lucky', title: 't', total: 5_00, count: 2, passwords: [], public: false, openAt: null, ttlHours: 1 }, { token: tok, request: { id: 'tok-raise', body: 1 } }); assert.ok((await add(by.code, a, 3_00, 1)).ok); assert.equal(await sentToday(db, tok.id), 5_00);
  // LDC is the sender's own to add, and takes no 💧.
  await db`insert into user_merchants (user_id, pid, secret_enc) values (${S}, 'p', 'x')`; const { createLdcPacket } = await import('../worker/ldc.ts'), l = (await createLdcPacket(db, { senderId: S, kind: 'lucky', title: 't', total: 5_00, count: 2, passwords: [], public: false, openAt: null, ttlHours: 1 }))!;
  assert.deepEqual(await add(l.code, a, 1_00, 1), { ok: false, reason: 'closed' }); const w = await balanceOf(db, S); assert.ok((await add(l.code, S, 1_00, 1)).ok); assert.equal(await balanceOf(db, S), w); assert.equal((await proofOf(db, l.code))!.batches.length, 2); await db`update packets set paused = 'x' where id = ${l.id}`; assert.deepEqual(await add(l.code, S, 1_00, 1), { ok: false, reason: 'paused' });
});

test('排行榜: what changed hands, by whoever put it in', { skip: !sql }, async () => {
  const db = sql!, { rankOf } = await import('../worker/rank.ts'), { raise } = await import('../worker/raise.ts'), [S, R, x, y] = [888000, 888001, 888002, 888003]; for (const u of [S, R, x, y]) { await upsertUser(db, user(u)); await adjust(db, u, 100_00, 't'); }
  const p = (await createPacket(db, { senderId: S, kind: 'equal', title: 't', total: 30_00, count: 3, passwords: [], public: false, openAt: null, ttlHours: 1 }))!; assert.ok((await raise(db, p.code, R, 10_00, 'rank-r', async () => 0, 1)).ok);
  const of = async (days: number | null = null) => { const r = await rankOf(db, days), f = (l: typeof r.sent) => Object.fromEntries(l.filter((k) => k.id >= 888000 && k.id < 889000).map((k) => [k.id, [k.amount, k.n]])); return { sent: f(r.sent), got: f(r.got) }; };
  assert.deepEqual(await of(), { sent: {}, got: {} }, 'nobody has taken any');
  await grab(db, p.code, S); await grab(db, p.code, x); await grab(db, p.code, R); // 30 of 40 taken: S gave 3/4, R 1/4, and nobody gave to themselves
  assert.deepEqual(await of(), { sent: { [S]: [15_00, 1], [R]: [5_00, 1] }, got: { [S]: [2_50, 1], [x]: [10_00, 1], [R]: [7_50, 1] } });
  await db`update shares set taken_at = now() - interval '8 days' where packet_id = ${p.id} and taker_id = ${x}`; assert.deepEqual((await of(7)).got, { [S]: [2_50, 1], [R]: [7_50, 1] });
  // LDC counts once it is paid.
  await db`insert into user_merchants (user_id, pid, secret_enc) values (${S}, 'p', 'x')`; const { createLdcPacket, grabLdc } = await import('../worker/ldc.ts'), l = (await createLdcPacket(db, { senderId: S, kind: 'equal', title: 't', total: 8_00, count: 2, passwords: [], public: false, openAt: null, ttlHours: 1 }))!, g: any = await grabLdc(db, l.code, y);
  assert.equal((await of()).got[y], undefined); await db`update payouts set status = 'done' where id = ${g.payout}`; assert.deepEqual((await of()).got[y], [4_00, 1]); assert.deepEqual((await of()).sent[S], [19_00, 2]);
  await ban(db, S, 't'); assert.equal((await of()).sent[S], undefined);
});

test('附带网页: which addresses, what a site says to being framed, and what each 红包 ends up with', { skip: !sql }, async () => {
  const { readPage, framable, lookAt, mayAsk } = await import('../worker/page.ts'), O = 'https://drip.test', h = (x: Record<string, string>) => new Headers(x);
  assert.equal(readPage(' https://Game.example.com/a?b=1#c ', O), 'https://game.example.com/a?b=1#c');
  for (const bad of ['http://a.com', 'https://a.com:8443/', 'https://u:p@a.com/', 'https://127.0.0.1/', 'https://2130706433/', 'https://[::1]/', 'https://localhost/', 'https://x.local/', 'https://linux.do/t/1', 'https://connect.linux.do/', 'https://drip.test/', 'https://a.drip.test/', 'javascript:alert(1)', 'data:text/html,x', `https://a.com/${'x'.repeat(500)}`, '', null, 5]) assert.equal(readPage(bad, O), null, String(bad));
  assert.ok(readPage('https://notlinux.do/', O));
  assert.ok(framable(h({}), O)); assert.ok(!framable(h({ 'X-Frame-Options': 'SAMEORIGIN' }), O)); assert.ok(!framable(h({ 'X-Frame-Options': 'deny' }), O));
  for (const [rule, ok] of [['*', 1], ["'self'", 0], ["'none'", 0], ["'self' https://drip.test", 1], ['drip.test', 1], ['*.test', 1], ['https://hb.lafi.sh', 0], ['https:', 1], ['https://drip.test:443', 1], ['https://drip.test:8443', 0], ['*.drip.test', 0]] as const) assert.equal(framable(h({ 'Content-Security-Policy': `default-src 'self'; frame-ancestors ${rule}`, 'X-Frame-Options': 'DENY' }), O), !!ok, rule);
  assert.ok(!framable(h({ 'Content-Security-Policy': "frame-ancestors *, frame-ancestors 'self'" }), O), 'both have to allow it');
  const f = (async (u: string) => (u === 'https://a.com/' ? new Response(null, { status: 302, headers: { Location: 'https://b.com/x' } }) : u === 'https://in.com/' ? new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1/' } }) : u === 'https://b.com/x' ? new Response('', { headers: { 'X-Frame-Options': 'DENY' } }) : new Response('ok'))) as unknown as typeof fetch;
  assert.deepEqual(await Promise.all(['https://a.com/', 'https://in.com/', 'https://c.com/'].map((u) => lookAt(u, O, f))), ['no', 'unknown', 'yes']);
  const t0 = Date.now(); assert.equal(Array.from({ length: 25 }, () => mayAsk(77, t0)).filter(Boolean).length, 20); assert.ok(mayAsk(77, t0 + 61_000));

  const db = sql!, S = 884000, R = await import('../worker/riddle.ts'), { sendPacket } = await import('../worker/tokens.ts'), J = crypto.randomUUID(), seal = async (x: string) => x; await upsertUser(db, user(S)); await adjust(db, S, 100_00, 't');
  const p = (await createPacket(db, { senderId: S, kind: 'lucky', title: 't', total: 1_00, count: 1, passwords: [], public: false, openAt: null, ttlHours: 1, page: { url: 'https://a.com/', auto: true } }))!, one = async (code: string) => (await db`select p.page_url, p.page_auto, r.site from packets p left join riddles r on r.packet_id = p.id where code = ${code}`)[0];
  assert.deepEqual({ ...(await one(p.code)) }, { page_url: 'https://a.com/', page_auto: true, site: null });
  // A 判定器 brings one: kept, replaced, or left out. Whoever signs for the page (认人) reads the same address.
  const trial = async (r: any, reply: any) => { const j = (await R.nextRiddle(db, J))!; await R.riddleDone(db, J, { id: j.id, ...reply }); return (await R.trialOf(db, S, r.id))!.result; };
  const made = await trial(await R.deploy(db, S, R.readDraft({ name: '页', source: 'x', lang: 'js', tests: '{}', listed: true })!), { replies: [{ params: [], meta: { name: '页', page: 'https://game.a.com/x' }, hongbao: { pageAutoOpen: true }, network: null, unreadable: [], check: null, setup: null, explain: null }], own: { takes: 'text' }, tests: { runs: [{ name: 'a', passed: true }] } }); assert.ok(made.id, JSON.stringify(made));
  const v = (await R.versionOf(db, made.id, S))!, send = async (page: any) => { const o: any = await R.prepare(db, S, v, { title: 't', total: 1_00, coin: null, params: {}, keys: {} } as any, seal); await trial(o, { replies: [{ answer: [] }, { answer: null }] }); const m: any = await sendPacket(db, { senderId: S, kind: 'riddle', title: 't', total: 1_00, count: 1, passwords: [], public: false, openAt: null, ttlHours: 1, ...(page ? { page } : {}) }, { make: (t, q) => R.openRiddle(t, q, o.id, '', 0) }); return { ...(await one(m.code)) }; };
  assert.deepEqual(await send(null), { page_url: 'https://game.a.com/x', page_auto: true, site: 'https://game.a.com/x' }); assert.deepEqual(await send({ url: undefined, auto: false }), { page_url: 'https://game.a.com/x', page_auto: false, site: 'https://game.a.com/x' });
  assert.deepEqual(await send({ url: 'https://b.com/', auto: true }), { page_url: 'https://b.com/', page_auto: true, site: 'https://b.com/' }); assert.deepEqual(await send({ url: null, auto: false }), { page_url: null, page_auto: false, site: null });
});

test('有新红包私信我: the longest waiting first, once, not for small or closed ones, and the day has an end', { skip: !sql }, async () => {
  const db = sql!, { writeTell, sendLetters, TELL_DAILY } = await import('../worker/letters.ts');
  await db`delete from letters`; await db`update users set tell_since = null`;
  await db`update packets set public = false`;
  for (const i of [9300, 9301, 9302, 9303]) { await upsertUser(db, user(i)); await db`update users set letters = true, mail_enc = 'a+' || id || '@privaterelay.linux.do', tell_since = now() - (9400 - id) * interval '1 minute' where id = ${i}`; }
  await mint(db, 9300, 100_00);
  const made = async (over: object = {}) => {
    const r = await createPacket(db, { senderId: 9300, title: '别带上这句', total: 2_00, count: 12, kind: 'equal', passwords: [], public: true, openAt: null, ttlHours: 24, ...over });
    assert.ok(r); return r;
  };
  const drop = () => db`update packets set public = false where sender_id = 9300`;
  // Not for: a secret one, a 口令, a level, a handful of shares, next to nothing in each, one that is not open yet
  await made({ public: false }); await made({ minLevel: 4 }); await made({ count: 9 }); await made({ total: 50 }); await made({ openAt: new Date(Date.now() + 3600_000) });
  assert.equal(await writeTell(db, 'https://x'), false);
  await drop();

  const { code } = await made();
  assert.equal(await writeTell(db, 'https://x'), true);
  const [l] = await db`select user_id, title, body from letters order by id desc limit 1`;
  assert.equal(Number(l.user_id), 9301, 'not the sender; then who waited longest');
  assert.match(l.body, new RegExp(`/r/${code}`)); assert.ok(!l.body.includes('别带上'));
  // Sent: off again. (No mail server: a letter marked as the sender would.)
  const sent = async () => { await db`update letters set status = 'sent', sent_at = now() where status = 'waiting'`; await db`update users u set tell_since = null where exists (select 1 from letters l where l.user_id = u.id and l.status = 'sent')`; };
  await sent();
  assert.equal(await writeTell(db, 'https://x'), true);
  // All taken before it goes: given up without a call to the server, and the place in the line stays.
  await drop();
  assert.equal(await sendLetters(db, async (s) => s, () => { throw new Error('no call'); }, 'me@linux.do', 't', 0), 0);
  const [w] = await db`select l.status, u.tell_since is not null as waits, u.id from letters l join users u on u.id = l.user_id order by l.id desc limit 1`;
  assert.deepEqual([w.status, w.waits, Number(w.id)], ['failed', true, 9302]);
  // The next one reaches the same person first.
  await made(); assert.equal(await writeTell(db, 'https://x'), true);
  assert.equal(Number((await db`select user_id from letters order by id desc limit 1`)[0].user_id), 9302); await sent();
  // What matters goes before it.
  assert.equal(await writeTell(db, 'https://x'), true);
  await db`insert into letters (user_id, key, title, body) values (9301, 'held:z', 't', 'b')`;
  assert.equal((await db`select key from letters where status = 'waiting' order by key like 'new:%', next_at, id limit 1`)[0].key, 'held:z');
  // The day is full.
  await db`delete from letters`; await db`update users set tell_since = now() - interval '1 day' where id = 9303`;
  await db`insert into letters (user_id, key, title, body, status, sent_at) select 9301, 'new:0:' || i, 't', 'b', 'sent', now() from generate_series(1, ${TELL_DAILY}) i`;
  assert.equal(await writeTell(db, 'https://x'), false);
  await db`delete from letters where key = 'new:0:1'`; assert.equal(await writeTell(db, 'https://x'), true);
});
