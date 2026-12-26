// One Durable Object per game: the line between those who play and the machine that runs it. It keeps nothing and decides
// nothing. Who somebody is was settled outside (index.ts) and is written on their socket.
import { DurableObject } from 'cloudflare:workers';

type Seat = { seat: number; name: string; /** Said lately, and since when: no more than 20 at once and 10 a second. */ n: number; at: number; /** How often it was too much. */ bad: number };
const MACHINE = 'machine', MOST = 4096;

export class Table extends DurableObject {
  async fetch(req: Request): Promise<Response> {
    const seat = Number(req.headers.get('x-drip-seat')), name = decodeURIComponent(req.headers.get('x-drip-name') ?? '');
    const pair = new WebSocketPair(), [theirs, ours] = [pair[0], pair[1]];
    if (seat === 0) {
      for (const old of this.ctx.getWebSockets(MACHINE)) this.#shut(old, 4001);
      this.ctx.acceptWebSocket(ours, [MACHINE]);
      ours.send(JSON.stringify({ here: this.#here() }));
      this.#all({ on: true });
    } else {
      // Three pages of the same person, no more: the oldest goes.
      const own = this.ctx.getWebSockets(`s${seat}`);
      for (const old of own.slice(0, Math.max(0, own.length - 2))) this.#shut(old, 4001);
      this.ctx.acceptWebSocket(ours, ['all', `s${seat}`]);
      ours.serializeAttachment({ seat, name, n: 0, at: Date.now(), bad: 0 } satisfies Seat);
      const m = this.#machine();
      ours.send(JSON.stringify({ on: !!m }));
      m?.send(JSON.stringify({ open: [seat, name] }));
    }
    return new Response(null, { status: 101, webSocket: theirs });
  }
  #shut(ws: WebSocket, code: number) { try { ws.close(code); } catch { /* gone */ } }
  #machine() { return this.ctx.getWebSockets(MACHINE).find((w) => w.readyState === WebSocket.OPEN); }
  #here() {
    const m = new Map<number, string>();
    for (const w of this.ctx.getWebSockets('all')) { if (w.readyState !== WebSocket.OPEN) continue; const s = w.deserializeAttachment() as Seat; m.set(s.seat, s.name); }
    return [...m];
  }
  #send(to: number, text: string) { for (const w of this.ctx.getWebSockets(to ? `s${to}` : 'all')) try { w.send(text); } catch { /* closed */ } }
  #all(o: object) { this.#send(0, JSON.stringify(o)); }

  async webSocketMessage(ws: WebSocket, m: string | ArrayBuffer) {
    if (typeof m !== 'string') return;
    if (this.ctx.getTags(ws).includes(MACHINE)) {
      // {o: [[seat, JSON], …], …}: seat 0 is everybody. The rest is for everybody as it is.
      const { o, ...rest } = JSON.parse(m) as { o?: [number, string][]; over?: boolean };
      for (const [to, d] of o ?? []) this.#send(to, `{"d":${d}}`);
      if (Object.keys(rest).length) this.#all(rest);
      if (rest.over) for (const w of this.ctx.getWebSockets()) this.#shut(w, 1000);
      return;
    }
    const s = ws.deserializeAttachment() as Seat, now = Date.now();
    s.n = Math.min(24, Math.max(0, s.n - (now - s.at) / 100) + 1); s.at = now;
    const no = s.n > 20 || m.length > MOST;
    if (no) s.bad++;
    ws.serializeAttachment(s);
    if (no) { if (s.bad < 1000) try { ws.send('{"slow":true}'); } catch { /* closed */ } else this.#shut(ws, 4002); return; }
    let d: unknown;
    try { d = JSON.parse(m); } catch { return; }
    this.#machine()?.send(JSON.stringify({ act: [s.seat, d] }));
  }
  async webSocketClose(ws: WebSocket, code: number) {
    this.#shut(ws, code === 1005 || code === 1006 ? 1000 : code);
    if (this.ctx.getTags(ws).includes(MACHINE)) { if (!this.#machine()) this.#all({ on: false }); return; }
    const { seat } = ws.deserializeAttachment() as Seat;
    if (!this.ctx.getWebSockets(`s${seat}`).some((w) => w !== ws && w.readyState === WebSocket.OPEN)) this.#machine()?.send(JSON.stringify({ close: seat }));
  }
  async webSocketError(ws: WebSocket) { await this.webSocketClose(ws, 1006); }
}
