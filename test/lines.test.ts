import test from 'node:test';
import assert from 'node:assert/strict';
import { Lines } from '../worker/lines.ts';

const limit = Object.assign(new Error('Hyperdrive usage limit was exceeded. Limit renews at 2026-12-26 00:00:00 UTC'), { code: '58000' });
function line(name: string) {
  const l = { asked: 0, dead: null as Error | null, hang: false, sql: null as any };
  l.sql = Object.assign(() => { l.asked++; return l.hang ? new Promise(() => {}) : l.dead ? Promise.reject(l.dead) : Promise.resolve([{ name }]); }, { begin: async (f: any) => f(name) });
  return l;
}
const who = async (l: Lines) => (await l.sql`x`)[0].name;

test('the spare line takes over, and gives back', async () => {
  let now = +new Date('2026-12-25T14:00:00Z');
  const a = line('main'), b = line('spare'), l = new Lines(a.sql, b.sql, { now: () => now, patience: 30 });
  assert.equal(await who(l), 'main'); assert.equal(await l.sql.begin(async (x: any) => x), 'main');
  l.failed(Object.assign(new Error('duplicate key'), { code: '23505' }));
  assert.equal(l.spare, null, 'a mistake of ours is not an outage');
  assert.equal(b.asked, 0, 'the spare one costs nothing while it is not needed');

  a.dead = limit; l.failed(limit);
  assert.deepEqual(l.spare, { until: '2026-12-26T00:00:00Z' });
  assert.equal(await who(l), 'spare'); assert.equal(await l.sql.begin(async (x: any) => x), 'spare');
  now += 3600_000; assert.equal(l.look(), null, 'not asked before its day is over');
  now = +new Date('2026-12-26T00:00:06Z');
  const n = a.asked, p = l.look(); assert.ok(p); assert.equal(l.look(), null, 'one at a time');
  await p; assert.equal(a.asked, n + 1); assert.ok(l.spare, 'still out');
  a.dead = null; now += 600_001; await l.look();
  assert.equal(l.spare, null); assert.equal(await who(l), 'main');
});

test('lost again soon after: waits longer', async () => {
  let now = 1e12; const gone = Object.assign(new Error('x'), { code: 'CONNECTION_CLOSED' });
  const a = line('main'), l = new Lines(a.sql, line('spare').sql, { now: () => now, patience: 30 });
  l.failed(gone); now += 60_000; await l.look(); assert.equal(l.spare, null);
  l.failed(gone); now += 60_000; assert.equal(l.look(), null); now += 60_000; await l.look(); assert.equal(l.spare, null);
});

test('the ten-minute check finds a line that hangs, and a spare one that is dead', async () => {
  const a = line('main'), b = line('spare'), l = new Lines(a.sql, b.sql, { patience: 20 });
  await l.check(); assert.equal(l.spare, null); assert.equal(l.spareOk, true);
  a.hang = true; await l.check(); assert.ok(l.spare); b.dead = limit; await l.check(); assert.equal(l.spareOk, false);
});

test('without a spare line nothing changes', async () => {
  const a = line('main'), l = new Lines(a.sql, null); l.failed(limit); assert.equal(l.spare, null); assert.equal(await who(l), 'main');
});
