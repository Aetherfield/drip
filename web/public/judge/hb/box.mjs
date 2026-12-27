// Drip's own way into lafish's runtime (the other files here, MIT): node box.mjs <said> <heard> <from py> <to py>, beside a
// judge.js of somebody. The questions come by stdin, one line of JSON. By `said` goes "=" and all of the answers at the end, and
// before that, "?" and a request to another site for each fetch(): there is no network in here. What came of it is `heard`.
// A judge.py runs beside this in a box of its own (box.py), and py.mjs is the judge.js then. -1: not there.
// A question is what main.mjs takes, and:
//   tests   the text of tests.json: all of them, as `npm test` of the kit runs them
//   carry   the state and view that setup() just gave go into the submission after it (试一次)
import { read, readFileSync, writeSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
globalThis.crypto ??= webcrypto;                                                 // Node 18, which Ubuntu 24.04 has
new Response(''); new Request('https://a.b/');                                    // there they are only loaded now, and want the time while they are
const RealDate = Date, [said, heard, fromPy, toPy] = process.argv.slice(2).map(Number);
const put = (fd, text) => { const raw = Buffer.from(text + '\n'); for (let at = 0; at < raw.length;) at += writeSync(fd, raw, at); };
/** Every line that comes by fd. */
function lines(fd, f, end = () => {}) {
  let had = [], room = Buffer.alloc(65536);
  const next = () => read(fd, room, 0, room.length, null, (e, n) => {
    if (e || !n) return end();
    let part = Buffer.from(room.subarray(0, n)), at;
    while ((at = part.indexOf(10)) >= 0) { f(Buffer.concat([...had, part.subarray(0, at)]).toString()); had = []; part = part.subarray(at + 1); }
    if (part.length) had.push(part);
    next();
  });
  next();
}
if (heard >= 0) {
  let n = 0; const wait = new Map();
  lines(heard, (l) => { const r = JSON.parse(l); wait.get(r.n)?.(r); wait.delete(r.n); });
  const out = async (url, init) => {
    const id = ++n, body = init.body ? Buffer.from(init.body).toString('base64') : null;
    const got = new Promise((ok, no) => { wait.set(id, ok); init.signal?.addEventListener('abort', () => no(init.signal.reason)); });
    put(said, `?${JSON.stringify({ n: id, url, method: init.method, headers: [...init.headers], body })}`);
    const r = await got;
    if (r.refused || !(r.status >= 200)) return new Response(null, { status: 599, headers: { 'x-hb-refused': encodeURIComponent(r.refused ?? '连不上对方') } });
    return new Response([204, 205, 304].includes(r.status) ? null : Buffer.from(r.body, 'base64'), { status: r.status, headers: r.headers });
  };
  Object.defineProperty(globalThis, 'fetch', { value: out, writable: true, configurable: true });
}
if (toPy >= 0) globalThis[Symbol.for('drip.py')] = await python();
async function python() {
  const come = [], wait = [], gone = JSON.stringify({ threw: 'Python 中途停了' });
  let over = false, last = Promise.resolve();
  lines(fromPy, (l) => (wait.length ? wait.shift()(l) : come.push(l)), () => { over = true; for (const f of wait.splice(0)) f(gone); });
  const next = () => (come.length ? come.shift() : over ? gone : new Promise((ok) => wait.push(ok)));
  const first = JSON.parse(await next()), about = first.threw ? { error: first.threw } : first;
  const tool = (tools, [group, f, args]) => {
    if (!tools || !Object.hasOwn(tools, group) || !Object.hasOwn(tools[group], f)) throw new Error(`tools 里没有 ${group}.${f}`);
    return tools[group][f](...args.map((x) => (x === null ? undefined : x)));
  };
  async function one(name, args) {
    const tools = name === 'judge' ? args.pop() : null;
    put(toPy, JSON.stringify({ call: name, args, now: Date.now(), seed: Math.floor(Math.random() * 2 ** 48) }));
    for (;;) {
      const m = JSON.parse(await next());
      if ('done' in m) return m.done;
      if (m.threw) throw Object.assign(new Error(m.threw), { name: 'Python' });
      if ('log' in m) { console.log(m.log); continue; }
      let r;
      try {
        if (m.tool) r = { value: tool(tools, m.tool) ?? null };
        else { const { url, ...init } = m.fetch, x = await fetch(url, { ...init, body: init.body ?? undefined }); r = { value: { status: x.status, headers: Object.fromEntries(x.headers), text: await x.text() } }; }
      } catch (e) { r = { error: String(e?.message ?? e) }; }
      put(toPy, JSON.stringify(r));
    }
  }
  return { about, call: (name, args) => (last = last.catch(() => {}).then(() => one(name, args))) };
}
// All of ours is loaded before the question is read: run.py starts this ahead of time, and it waits here with nobody's code in it.
const { default: main } = await import('./main.mjs');
const { readDeclarations, readCheckAnswer } = await import('./params.mjs');
const { readTests, runTest } = await import('./testing.mjs');
const { readNetwork, resolveNetwork } = await import('./network.mjs');
const { readSetup } = await import('./verdict.mjs');
const { asks, tests, carry } = JSON.parse(readFileSync(0, 'utf8'));

const ask = async (x) => (await main.fetch({ json: async () => x })).json();
/** What only Drip knows of: `export const drip = { takes: 'code' }`, and params that are never told (`reveal: 'never'`). */
async function own() {
  let d;
  try { d = (await import('./judge.js')).drip; } catch {}
  return { takes: d?.takes === 'code' ? 'code' : 'text' };
}
export const plain = (params) => Array.isArray(params) ? params.map((p) => { if (p?.reveal !== 'never') return p; const { reveal, ...rest } = p; return { ...rest, revealAtEnd: true }; }) : params;

/** Tests of a judge that takes programs may say what the program printed: `output`, beside `input`. */
function outputs(text) {
  const of = new Map();
  let file;
  try { file = JSON.parse(text); } catch { return { text, of }; }
  for (const t of Array.isArray(file?.tests) ? file.tests : []) for (const s of [t, ...(Array.isArray(t?.steps) ? t.steps : [])]) if (s && typeof s === 'object' && 'output' in s) { of.set(s.input, String(s.output)); delete s.output; }
  return { text: JSON.stringify(file), of };
}
async function runTests(text) {
  const { takes } = await own(), described = await ask({ describe: true });
  if (described.error) return { problem: described.error.detail, runs: [] };
  const d = readDeclarations({ ...described, params: plain(described.params) }), cut = takes === 'code' ? outputs(text) : { text, of: new Map() };
  const read = readTests(cut.text);
  if (read.problem) return { problem: read.problem, runs: [] };
  const net = readNetwork(described.network).list ?? null;
  const run = async (submission, seeds, answers) => {
    if (takes === 'code') Object.assign(submission, { lang: 'py', output: cut.of.get(submission.input) ?? '' });
    const r = await ask({ submission, seeds, capture: true, network: { list: resolveNetwork(net, submission.params), mode: 'mock', answers: answers ?? [] } });
    return r.error ? { failure: r.error.kind, detail: r.error.detail, logs: r.logs } : r;
  };
  const check = d.check ? async (params, hongbao) => { const r = await ask({ check: { params, hongbao, now: RealDate.now() } }); return r.error ? { failure: r.error.kind, detail: r.error.detail } : readCheckAnswer(r.answer, d.params); } : undefined;
  // Between judgments there is no Date for anybody (prelude.mjs), but those who hold the watch need one.
  globalThis.Date = new Proxy(Date, { get: (t, k) => k === 'now' ? () => { try { return t.now(); } catch { return RealDate.now(); } } : Reflect.get(t, k) });
  const runs = [];
  for (const t of read.tests) {
    const r = await runTest(t, run, { params: d.params, check, points: d.meta?.points === true, raise: d.meta?.raise === true });
    runs.push({ name: t.name, passed: r.passed, ...(r.problem ? { problem: String(r.problem).slice(0, 400) } : {}), ...(r.passed ? {} : { logs: (r.logs ?? r.steps?.at(-1)?.logs ?? []).slice(0, 20) }) });
    if (r.failure?.kind === 'load' || r.failure?.kind === 'no-judge') break;
  }
  return { runs };
}

const out = { replies: [] };
let kept = null;
for (const x of asks ?? []) {
  if (x.describe) out.own = await own();
  if (kept && x.submission) Object.assign(x.submission, kept);
  const r = await ask(x);
  out.replies.push(r);
  if (carry && x.setup && !r.error) { const s = readSetup(r.answer); if (!s.error) kept = { state: s.state.keep ? null : s.state.value }; }
}
if (typeof tests === 'string') out.tests = await runTests(tests);
const all = JSON.stringify(out);
put(said, `=${toPy >= 0 ? all.replaceAll('judge.js', 'judge.py') : all}`);
process.exit(0);
