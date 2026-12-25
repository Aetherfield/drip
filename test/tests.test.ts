import test from 'node:test';
import assert from 'node:assert/strict';
import { pair, paste, read, unzip } from '../web/src/lib/tests.ts';

const f = (name: string, s: string) => ({ name, data: new TextEncoder().encode(s) });
const keys = (names: string[]) => pair(names.map((n) => f(n, n)));

test('用例导入: files find their partners under every usual name', () => {
  for (const [a, b] of [['1.in', '1.out'], ['1.in', '1.ans'], ['input1.txt', 'output1.txt'], ['1_input.txt', '1_output.txt'], ['in/1.txt', 'out/1.txt'], ['data/in/1.in', 'data/out/1.out'], ['tests/01', 'tests/01.a'], ['add1.in', 'add1.ans'], ['Input/1.TXT', 'Output/1.TXT']]) {
    const r = keys([b, a]);
    assert.deepEqual(r, { tests: [{ in: a, out: b, show: false }], odd: [] }, a);
  }
  const r = keys(['10.in', '10.out', '2.in', '2.out', 'main.cpp', '3.in', 'sample1.in', 'sample1.out', 'margin.txt']);
  assert.deepEqual(r.tests.map((x) => [x.in, x.show]), [['2.in', false], ['10.in', false], ['sample1.in', false]]);
  assert.deepEqual(r.odd.sort(), ['3.in', 'main.cpp', 'margin.txt']);
  assert.deepEqual(pair([{ name: '1.in', data: new Uint8Array([255, 254, 0]) }, f('1.out', 'x')]).odd, ['1.in']);
});

test('用例导入: pasted text and JSON', () => {
  assert.deepEqual(paste('1 2\r\n---\r\n3\r\n===\r\n\r\n---\r\nempty in\r\n'), [{ in: '1 2', out: '3', show: false }, { in: '', out: 'empty in', show: false }]);
  assert.deepEqual(paste('[{"input":"1","output":2,"show":true},["a","b"]]'), [{ in: '1', out: '2', show: true }, { in: 'a', out: 'b', show: false }]);
  assert.deepEqual(paste('[1,2]\n---\n3'), [{ in: '[1,2]', out: '3', show: false }]);
  assert.equal(paste('nothing'), null);
  assert.equal(paste('[{"in":"1"}]'), null);
});

test('用例导入: a zip, a broken one, and one that grows too much', async () => {
  const { execFileSync } = await import('node:child_process'), fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'drip-zip-'));
  execFileSync('python3', ['-c', `
import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]+'/a.zip','w',zipfile.ZIP_DEFLATED)
z.writestr('题/1.in','1 2\\n'*50);z.writestr('题/1.out','3\\n');z.writestr('__MACOSX/题/._1.in','x');z.writestr('题/.DS_Store','x')
z.writestr(zipfile.ZipInfo('题/2.in'),'stored');z.writestr('题/2.out','ok');z.close()
z=zipfile.ZipFile(sys.argv[1]+'/b.zip','w',zipfile.ZIP_DEFLATED);z.writestr('1.in',b'0'*(40<<20));z.close()`, dir]);
  const zip = (n: string) => new Uint8Array(fs.readFileSync(path.join(dir, n)));
  const r = await read([new File([zip('a.zip')], 'a.zip')]);
  assert.deepEqual(r.tests.map((x) => [x.in.length, x.out]), [[200, '3\n'], [6, 'ok']]);
  assert.deepEqual(r.odd, []);
  await assert.rejects(unzip(zip('b.zip')), { code: 'big' });
  await assert.rejects(unzip(zip('a.zip').slice(0, 90)), { code: 'zip' });
  fs.rmSync(dir, { recursive: true });
});

test('数据库不在: told apart from our own mistakes', async () => {
  const { downOf } = await import('../worker/down.ts');
  assert.deepEqual(downOf(new Error('Usage limit for account exceeded, usage renews at 2026-12-26 00:00:00 UTC')), { until: '2026-12-26T00:00:00Z' });
  for (const code of ['CONNECT_TIMEOUT', '58000', '53300', '57P01', '08006']) assert.deepEqual(downOf(Object.assign(new Error('x'), { code })), { until: null }, code);
  for (const code of ['23505', '42703', '22P02', '40001', '57014']) assert.equal(downOf(Object.assign(new Error('x'), { code })), null, code);
  assert.equal(downOf(new TypeError('x is not a function')), null); assert.equal(downOf(null), null);
});
