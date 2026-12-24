import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { en } from '../web/src/lib/en.ts';

const root = new URL('../web/src/', import.meta.url);
const files = ['App.svelte', ...['lib', 'pages', 'demo'].flatMap((d) => readdirSync(new URL(d, root)).map((f) => `${d}/${f}`))].filter((f) => f.endsWith('.svelte') || f.startsWith('demo/'));
const keys = new Set(files.flatMap((f) => [...readFileSync(new URL(f, root), 'utf8').matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replaceAll('\\n', '\n').replaceAll("\\'", "'"))));
const slots = (s: string) => [...s.matchAll(/\{\d\}/g)].map((m) => m[0]).sort().join();

test('every text on the pages has English, with the same values in it', () => {
  assert.ok(keys.size > 300);
  assert.deepEqual([...keys].filter((k) => !(k in en)), []);
  assert.deepEqual(Object.keys(en).filter((k) => !keys.has(k)), []);
  assert.deepEqual(Object.entries(en).filter(([k, v]) => slots(k) !== slots(v)), []);
});
