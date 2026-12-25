// Many tests at once: pairs of files, a zip of them, JSON, or pasted text.
export type Test = { in: string; out: string; show: boolean };
export type Read = { tests: Test[]; /** Files with no partner, or that are no text. */ odd: string[] };
export const MAX_TESTS = 100, MAX_TEST = 65536, MAX_ALL = 524288;
type File_ = { name: string; data: Uint8Array };

const text = (d: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(d).replace(/\r\n?/g, '\n');
const WORD: Record<string, 'in' | 'out'> = { in: 'in', input: 'in', inputs: 'in', out: 'out', output: 'out', outputs: 'out', answer: 'out', answers: 'out', ans: 'out', expected: 'out' };
/** Which test a file belongs to, and which half of it: 1.in, 1.ans, input3.txt, out/3.txt, 01 and 01.a. */
function half(name: string): { key: string; side: 'in' | 'out' | null } {
  const path = name.toLowerCase().replace(/\.(?:txt|dat)$/, '');
  if (/\.(?:a|ok)$/.test(path)) return { key: path.replace(/\.\w+$/, ''), side: 'out' };
  // The last word that says so counts: samples/in/1.out is an output.
  let side: 'in' | 'out' | null = null;
  const key = path.replace(/[a-z]+/g, (w) => { if (!Object.hasOwn(WORD, w)) return w; side = WORD[w]; return ''; });
  return { key: side ? key.replace(/[._-]+(?=\/|$)/g, '').replace(/(^|\/)[._-]+/g, '$1').replace(/\/+/g, '/').replace(/^\/|\/$/g, '') : path, side };
}
const natural = new Intl.Collator('en', { numeric: true }).compare;
const SAMPLE = /(?:^|[^a-z])(?:samples?|examples?)(?:[^a-z]|$)|样例|例子/i;

export function pair(files: File_[]): Read {
  const by = new Map<string, { in?: File_; out?: File_ }>(), odd: string[] = [], bare: { key: string; f: File_ }[] = [];
  for (const f of files) {
    const { key, side } = half(f.name);
    if (!side) { bare.push({ key, f }); continue; }
    const p = by.get(key) ?? {};
    if (p[side]) odd.push(f.name); else { p[side] = f; by.set(key, p); }
  }
  for (const { key, f } of bare) { const p = by.get(key); if (p?.out && !p.in) p.in = f; else odd.push(f.name); }
  const tests: Test[] = [];
  for (const [, p] of [...by].sort((a, b) => natural(a[0], b[0]))) {
    if (!p.in || !p.out) { odd.push((p.in ?? p.out)!.name); continue; }
    try { tests.push({ in: text(p.in.data), out: text(p.out.data), show: SAMPLE.test(p.in.name) }); } catch { odd.push(p.in.name); }
  }
  return { tests, odd };
}

function fromJson(v: any): Test[] | null {
  const list = Array.isArray(v) ? v : (v?.tests ?? v?.cases ?? v?.testcases);
  if (!Array.isArray(list)) return null;
  const s = (x: unknown) => (x == null ? '' : typeof x === 'string' ? x.replace(/\r\n?/g, '\n') : Array.isArray(x) ? x.join('\n') : String(x));
  const out = list.map((x: any) => (Array.isArray(x) ? { in: s(x[0]), out: s(x[1]), show: false } : { in: s(x?.in ?? x?.input), out: s(x?.out ?? x?.output ?? x?.answer ?? x?.expected), show: (x?.show ?? x?.public ?? x?.sample) === true }));
  return out.every((x) => x.out.trim()) ? out : null;
}
/** JSON, or: input, a line of ---, output; a line of === before the next. */
export function paste(s: string): Test[] | null {
  s = s.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '');
  if (/^\s*[[{]/.test(s)) try { return fromJson(JSON.parse(s)); } catch { /* It may be a test that starts with a bracket. */ }
  const out: Test[] = [];
  for (const block of s.split(/^={3,}[ \t]*$/m)) {
    if (!block.trim()) continue;
    const half = block.split(/^-{3,}[ \t]*$/m);
    if (half.length !== 2 || !half[1].trim()) return null;
    out.push({ in: half[0].replace(/^\n/, '').replace(/\n$/, ''), out: half[1].replace(/^\n/, '').replace(/\n+$/, ''), show: false });
  }
  return out.length ? out : null;
}

const MAX_FILES = 1000, MAX_ZIP = 8 << 20;
export class Bad extends Error { code: 'zip' | 'big' | 'json'; constructor(code: Bad['code']) { super(code); this.code = code; } }
/** The files of a zip, by its directory. The browser does the inflating. */
export async function unzip(d: Uint8Array): Promise<File_[]> {
  const v = new DataView(d.buffer, d.byteOffset, d.byteLength), out: File_[] = [];
  try {
    let e = d.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw 0;
    const n = v.getUint16(e + 10, true);
    let at = v.getUint32(e + 16, true), left = MAX_ZIP;
    if (n > MAX_FILES) throw new Bad('big');
    for (let i = 0; i < n; i++) {
      if (v.getUint32(at, true) !== 0x02014b50) throw 0;
      const flags = v.getUint16(at + 8, true), how = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), len = v.getUint16(at + 28, true), from = v.getUint32(at + 42, true);
      const raw = d.subarray(at + 46, at + 46 + len);
      at += 46 + len + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      let name: string;
      try { name = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { name = new TextDecoder('gb18030').decode(raw); }
      if (name.endsWith('/') || /(?:^|\/)(?:__MACOSX\/|\.)/.test(name)) continue;
      if (flags & 1) throw 0;
      const start = from + 30 + v.getUint16(from + 26, true) + v.getUint16(from + 28, true), body = d.slice(start, start + size);
      if (body.length !== size) throw 0;
      if (how === 0) { left -= size; if (left < 0) throw new Bad('big'); out.push({ name, data: body }); continue; }
      if (how !== 8) throw 0;
      // What it claims to grow to is only a claim, so it is counted while it comes.
      const parts: Uint8Array[] = [], r = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      for (;;) { const x = await r.read(); if (x.done) break; if ((left -= x.value.length) < 0) { r.cancel(); throw new Bad('big'); } parts.push(x.value); }
      out.push({ name, data: new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer()) });
    }
  } catch (x) { throw x instanceof Bad ? x : new Bad('zip'); }
  return out;
}

export async function read(list: Iterable<File>): Promise<Read> {
  const files: File_[] = [], tests: Test[] = [];
  let left = MAX_ZIP;
  for (const f of list) {
    if ((left -= f.size) < 0) throw new Bad('big');
    const data = new Uint8Array(await f.arrayBuffer()), name = f.webkitRelativePath || f.name;
    if (data[0] === 0x50 && data[1] === 0x4b && /\.zip$/i.test(name)) files.push(...(await unzip(data)));
    else if (/\.json$/i.test(name)) { let t: Test[] | null = null; try { t = fromJson(JSON.parse(text(data))); } catch {} if (!t) throw new Bad('json'); tests.push(...t); }
    else files.push({ name, data });
  }
  const p = pair(files);
  return { tests: [...tests, ...p.tests], odd: p.odd };
}
