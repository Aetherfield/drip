// Two ways to one database: Hyperdrive, and a connection of our own for when Hyperdrive is out (its free day is 100,000
// queries). Everybody asks `sql`, which is whichever is in use. Nothing is ever asked again by itself in here: a payment
// whose answer was lost may have happened.
import type postgres from 'postgres';
import { downOf } from './down.ts';

type Sql = postgres.Sql;
const FIRST = 60_000, MOST = 600_000, CALM = 600_000;

export class Lines {
  readonly sql: Sql;
  /** On the spare one. `until`: when Hyperdrive says that it is back. */
  spare: { until: string | null } | null = null;
  /** Did the spare one answer when it was last asked? */
  spareOk: boolean | null = null;
  #a: Sql; #b: Sql | null; #now: () => number; #patience: number;
  #next = 0; #wait = FIRST; #back = 0; #asking: Promise<void> | null = null;

  constructor(main: Sql, spare: Sql | null, o: { now?: () => number; patience?: number } = {}) {
    this.#a = main; this.#b = spare; this.#now = o.now ?? Date.now; this.#patience = o.patience ?? 6000;
    const use = () => (this.spare ? this.#b! : this.#a) as any;
    this.sql = new Proxy(function () {} as unknown as Sql, {
      apply: (_t, _this, args) => use()(...args),
      get: (_t, k) => { const s = use(), v = s[k]; return typeof v === 'function' ? v.bind(s) : v; },
    });
  }

  /** Something failed. If that was the main line, everybody after this gets the spare one. */
  failed(e: unknown) {
    const down = downOf(e);
    if (!down || this.spare || !this.#b) return;
    // Lost again soon after it came back: wait longer each time.
    this.#wait = this.#now() - this.#back < CALM ? Math.min(MOST, this.#wait * 2) : FIRST;
    this.#off(down.until);
  }
  #off(until: string | null) {
    this.spare = { until };
    this.#next = Math.max(this.#now() + this.#wait, until ? +new Date(until) + 5000 : 0);
    console.warn(`hyperdrive is out, on the spare line${until ? ` until ${until}` : ''}`);
  }

  /** On the spare line: is it time to see whether the main one is back? One at a time. */
  look(): Promise<void> | null {
    if (!this.spare || this.#asking || this.#now() < this.#next) return null;
    return this.#asking = this.#ask(this.#a).then((e) => {
      if (e === null) { this.spare = null; this.#back = this.#now(); console.warn('hyperdrive is back'); return; }
      this.#wait = Math.min(MOST, this.#wait * 2); this.#off(downOf(e)?.until ?? null);
    }).finally(() => { this.#asking = null; });
  }
  /** Before the ten-minute jobs, which must not begin on a dead line. Finds one that only hangs, too. */
  async check() {
    if (this.spare) await this.look();
    else { const e = await this.#ask(this.#a); if (e) this.failed(e); }
    if (this.#b) { const e = await this.#ask(this.#b); this.spareOk = !e; if (e) console.error('the spare line does not answer', e); }
  }
  async #ask(s: Sql): Promise<unknown> {
    let h: ReturnType<typeof setTimeout>;
    const late = new Promise((r) => { h = setTimeout(() => r(Object.assign(new Error('no answer'), { code: 'CONNECT_TIMEOUT' })), this.#patience); });
    try { return await Promise.race([s`select 1`.then(() => null, (e) => e ?? new Error('?')), late]); } finally { clearTimeout(h!); }
  }
}
