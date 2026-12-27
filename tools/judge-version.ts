// What the judge machines run, as a list with hashes: dist/judge/version.json. A machine compares it with what it has
// (web/public/judge/update.py), and the admin page says when there is something new.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const FILES = ['box.py', 'build.py', 'game.js', 'game.py', 'game.wasm', 'games.py', 'inc/bits/stdc++.h', 'inc/stub.cpp', 'js.wasm', 'judge.py', 'run.py', 'selftest.py',
  'hb/box.mjs', 'hb/box.py', 'hb/py.mjs', 'hb/codes.mjs', 'hb/hash.mjs', 'hb/imports.mjs', 'hb/index.mjs', 'hb/ledger.mjs', 'hb/main.mjs', 'hb/money.mjs', 'hb/network.mjs', 'hb/params.mjs', 'hb/prelude.mjs', 'hb/random.mjs', 'hb/records.mjs', 'hb/scenario.mjs', 'hb/seeds.mjs', 'hb/testing.mjs', 'hb/text.mjs', 'hb/time.mjs', 'hb/tools.mjs', 'hb/verdict.mjs'];
/** Not in the list: update.py and root.py, which run as root and only change with judge.sh. */
/** These decide how many instructions an entry takes: not to change while a contest counts them. */
const COUNTS = ['box.py', 'inc/bits/stdc++.h', 'inc/stub.cpp', 'js.wasm'];
const sha = (x: string | Buffer) => createHash('sha256').update(x).digest('hex');

export function judgeVersion(dir: string) {
  const files = Object.fromEntries(FILES.map((f) => [f, sha(readFileSync(`${dir}/judge/${f}`))]));
  const sum = (names: string[]) => sha([...names].sort().map((f) => `${files[f]} ${f}\n`).join('')).slice(0, 16);
  const setup = Number(/^SETUP=(\d+)$/m.exec(readFileSync(`${dir}/judge.sh`, 'utf8'))![1]);
  return { v: sum(FILES), counts: sum(COUNTS), setup, news: readFileSync(`${dir}/judge/news.txt`, 'utf8').trim().split('\n')[0], files };
}
export const plugin = { name: 'judge-version', closeBundle() { writeFileSync('dist/judge/version.json', JSON.stringify(judgeVersion('dist'))); } };
