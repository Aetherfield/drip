// One Durable Object per 红包 (named by its code). Browsers watching the packet hold a
// hibernating WebSocket here; after each grab the Worker posts the new count and every
// watcher gets it. Clients never poll.
import { DurableObject } from 'cloudflare:workers';

export class PacketRoom extends DurableObject {
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') === 'websocket') {
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response('expected websocket', { status: 426 });
  }

  /** Called by the Worker (RPC) after a grab. */
  async publish(msg: { left?: number; over?: boolean; paused?: boolean; /** 加注: ask again. */ raised?: boolean; /** 比代码: the ranking, as in GET /api/contests/:code. */ board?: object; /** 判定器: what everybody sees of it now. */ riddle?: object; /** For the judge machines. */ work?: boolean; root?: boolean; taker?: { username: string; avatar: string | null; amount: string; at: string; ms: number; token?: boolean } }) {
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(text); } catch { /* closed */ }
    }
  }

  async webSocketMessage() { /* clients only listen */ }
  async webSocketClose(ws: WebSocket, code: number) { try { ws.close(code); } catch {} }
}
