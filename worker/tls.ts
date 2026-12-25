// A socket for postgres.js that is encrypted by us (tls/src/lib.rs), because Cloudflare's own TLS will not trust the CA
// that Supabase signs with. Either the server proves to be the one we meant, or nothing of ours is sent.
import { EventEmitter } from 'node:events';
import { Buffer } from 'node:buffer';

type Rust = {
  memory: WebAssembly.Memory; buffer(n: number): number; answer(): number; why(): number;
  open(name: number): number; feed(id: number, n: number): number; send(id: number, n: number): number; ready(id: number): number; shut(id: number): number;
};
export type Wire = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array>; close(): unknown };

export class Tls {
  #x: Rust | null = null;
  #module: WebAssembly.Module;
  constructor(module: WebAssembly.Module) { this.#module = module; }
  /** Everything rustls asks of the system: the time, and chance. */
  #rust(): Rust {
    if (this.#x) return this.#x;
    const view = () => new DataView(x.memory.buffer);
    const wasi = {
      random_get: (at: number, n: number) => { for (let i = 0; i < n; i += 65536) crypto.getRandomValues(new Uint8Array(x.memory.buffer, at + i, Math.min(65536, n - i))); return 0; },
      clock_time_get: (_id: number, _precision: bigint, at: number) => { view().setBigUint64(at, BigInt(Date.now()) * 1_000_000n, true); return 0; },
      environ_get: () => 0,
      environ_sizes_get: (n: number, size: number) => { view().setUint32(n, 0, true); view().setUint32(size, 0, true); return 0; },
      fd_write: () => 8,
      proc_exit: () => { throw new Error('tls: exit'); },
    };
    const x = new WebAssembly.Instance(this.#module, { wasi_snapshot_preview1: wasi }).exports as unknown as Rust;
    return (this.#x = x);
  }
  #call(f: (x: Rust) => number, input: Uint8Array | null): { n: number; out: () => Uint8Array<ArrayBuffer> } {
    const x = this.#rust();
    try {
      // Asking for room can move the memory, so its buffer is read afterwards.
      if (input) { const at = x.buffer(input.length); new Uint8Array(x.memory.buffer, at, input.length).set(input); }
      const n = f(x);
      if (n < 0) throw new Error(`tls: ${new TextDecoder().decode(this.#take(x, x.why()))}`);
      return { n, out: () => this.#take(x, n) };
    } catch (e) {
      // After a trap nothing in there can be relied on. The others notice at their next byte.
      if (e instanceof WebAssembly.RuntimeError) this.#x = null;
      throw e;
    }
  }
  #take = (x: Rust, n: number): Uint8Array<ArrayBuffer> => new Uint8Array(x.memory.buffer as ArrayBuffer, x.answer(), n).slice();
  /** `root`: one more CA, for the tests. */
  open(host: string, root = ''): number { const h = new TextEncoder().encode(host), all = new TextEncoder().encode(host + root); return this.#call((x) => x.open(h.length), all).n; }
  feed(id: number, b: Uint8Array): Uint8Array<ArrayBuffer> { return this.#call((x) => x.feed(id, b.length), b).out(); }
  send(id: number, b: Uint8Array): Uint8Array<ArrayBuffer> { return this.#call((x) => x.send(id, b.length), b).out(); }
  ready(id: number): boolean { return this.#call((x) => x.ready(id), null).n === 1; }
  shut(id: number): Uint8Array { return this.#call((x) => x.shut(id), new Uint8Array()).out(); }
}

const SSL_REQUEST = new Uint8Array([0, 0, 0, 8, 4, 210, 22, 47]), NONE = new Uint8Array();

/** Asks Postgres for TLS, does the handshake, and only then hands out a socket. */
export async function secure(tls: Tls, wire: Wire, host: string, root?: string, wait = 10_000) {
  const w = wire.writable.getWriter(), r = wire.readable.getReader();
  let id = 0;
  const bye = () => { if (id) try { tls.shut(id); } catch {} id = 0; try { Promise.resolve(wire.close()).catch(() => {}); } catch {} };
  const read = async () => { const x = await r.read(); if (x.done) throw Object.assign(new Error('closed during the handshake'), { code: 'CONNECTION_CLOSED' }); return x.value; };
  const shake = async () => {
    await w.write(SSL_REQUEST);
    const a = await read();
    // More than the one byte would be somebody talking before the encryption begins (CVE-2021-23222).
    if (a.length !== 1 || a[0] !== 83) throw new Error('the database does not offer TLS');
    id = tls.open(host, root);
    for (;;) {
      const out = tls.send(id, NONE);
      if (out.length) await w.write(out);
      if (tls.ready(id)) return;
      if (tls.feed(id, await read()).length) throw new Error('tls: data too early');
    }
  };
  let timer: ReturnType<typeof setTimeout>;
  try {
    await Promise.race([shake(), new Promise((_, no) => { timer = setTimeout(() => no(Object.assign(new Error('the handshake took too long'), { code: 'CONNECT_TIMEOUT' })), wait); })]);
  } catch (e) { bye(); throw e; } finally { clearTimeout(timer!); }
  return new Socket(tls, id, w, r, wire);
}

/** As much of net.Socket as postgres.js uses. */
class Socket extends EventEmitter {
  readyState: 'open' | 'closed' = 'open';
  #tls: Tls; #id: number; #w: WritableStreamDefaultWriter<Uint8Array>; #wire: Wire;
  constructor(tls: Tls, id: number, w: WritableStreamDefaultWriter<Uint8Array>, r: ReadableStreamDefaultReader<Uint8Array>, wire: Wire) {
    super();
    this.#tls = tls; this.#id = id; this.#w = w; this.#wire = wire;
    void this.#listen(r);
  }
  async #listen(r: ReadableStreamDefaultReader<Uint8Array>) {
    // The driver puts its ears on in the same turn that it gets the socket.
    await Promise.resolve();
    try {
      for (;;) {
        const x = await r.read();
        if (x.done || this.readyState === 'closed') break;
        const plain = this.#tls.feed(this.#id, x.value), back = this.#tls.send(this.#id, NONE);
        if (back.length) this.#w.write(back).catch(() => {});
        if (plain.length) this.emit('data', Buffer.from(plain.buffer, plain.byteOffset, plain.length));
      }
      this.#over();
    } catch (e) { this.#over(e as Error); }
  }
  write(b: Uint8Array | string, then?: () => void) {
    if (this.readyState === 'closed') return false;
    try {
      this.#w.write(this.#tls.send(this.#id, typeof b === 'string' ? Buffer.from(b) : b)).then(() => then?.(), (e) => this.#over(e));
    } catch (e) { queueMicrotask(() => this.#over(e as Error)); }
    return true;
  }
  end(b?: Uint8Array) {
    if (this.readyState === 'closed') return this;
    if (b) this.write(b);
    let last: Uint8Array = NONE;
    try { last = this.#tls.shut(this.#id); } catch {}
    (last.length ? this.#w.write(last) : Promise.resolve()).catch(() => {}).then(() => this.#over());
    return this;
  }
  destroy(e?: Error) { this.#over(e); return this; }
  setKeepAlive() { return this; }
  #over(e?: Error) {
    if (this.readyState === 'closed') return;
    this.readyState = 'closed';
    try { this.#tls.shut(this.#id); } catch {}
    try { Promise.resolve(this.#wire.close()).catch(() => {}); } catch {}
    if (e && this.listenerCount('error')) this.emit('error', e);
    this.emit('close', !!e);
  }
}

/** What postgres.js gets: a socket at once. It must not get a failure instead of one: it would count that connection as
    still coming, for ever, and with a few of those nobody is served again. So a failed handshake is a line that broke. */
export function socketOf(open: () => Promise<Socket>) {
  const s = new EventEmitter() as EventEmitter & Pick<Socket, 'write' | 'end' | 'destroy' | 'setKeepAlive'> & { readyState: 'open' | 'closed' };
  let to: Socket | null = null, first: [Uint8Array | string, (() => void)?][] = [];
  const over = (e?: Error) => {
    if (s.readyState === 'closed') return;
    s.readyState = 'closed'; first = [];
    if (e && s.listenerCount('error')) s.emit('error', e);
    s.emit('close', !!e);
  };
  s.readyState = 'open';
  s.write = (b, then) => { if (s.readyState === 'closed') return false; if (to) return to.write(b, then); first.push([b, then]); return true; };
  s.end = ((b?: Uint8Array) => { if (to) to.end(b); else over(); return s; }) as Socket['end'];
  s.destroy = ((e?: Error) => { if (to) to.destroy(e); else over(e); return s; }) as Socket['destroy'];
  s.setKeepAlive = (() => s) as unknown as Socket['setKeepAlive'];
  // Started only after the driver has its ears on.
  Promise.resolve().then(open).then((x) => {
    if (s.readyState === 'closed') return void x.destroy();
    to = x;
    let why: Error | undefined;
    x.on('data', (b) => s.emit('data', b)); x.on('error', (e) => (why = e)); x.on('close', () => over(why));
    for (const [b, then] of first) x.write(b, then);
    first = [];
  }, over);
  return s;
}
