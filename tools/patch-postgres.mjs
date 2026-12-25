// postgres.js forgets to clear a write that was waiting when its line broke. That connection then never sends again:
// harmless with one connection a request, not with a few that stay open for days. Fails loudly if the driver has changed.
import { readFileSync, writeFileSync } from 'node:fs';
const from = /(async function closed\(hadError\) \{\n(?:.*\n){3}    clearImmediate\(nextWriteTimer\)\n)(?!    chunk = nextWriteTimer = null)/;
for (const d of ['src', 'cf/src', 'cjs/src']) {
  const file = new URL(`../node_modules/postgres/${d}/connection.js`, import.meta.url), s = readFileSync(file, 'utf8');
  if (s.includes('\n    clearImmediate(nextWriteTimer)\n    chunk = nextWriteTimer = null')) continue;
  if (!from.test(s)) throw new Error(`postgres.js has changed: look at closed() in ${d}/connection.js again`);
  writeFileSync(file, s.replace(from, '$1    chunk = nextWriteTimer = null\n'));
}
