// Just enough SMTP to hand a few letters to one server over TLS.
export type Wire = { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> };
export type Mail = { from: string; to: string; subject: string; text: string };

export class SmtpError extends Error {
  code: number;
  constructor(code: number, reply: string) { super(`${code} ${reply}`); this.code = code; }
}

const enc = new TextEncoder();
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const lines76 = (s: string) => s.replace(/.{76}/g, '$&\r\n');
const ADDRESS = /^[A-Za-z0-9._%+=-]+@[A-Za-z0-9.-]+$/;

/** RFC 2047, cut between characters so that each piece stays under 75. */
function subject(s: string): string {
  const out: string[] = [];
  let cur = '';
  for (const ch of s.replace(/[\r\n]+/g, ' ')) {
    if (enc.encode(cur + ch).length > 39) { out.push(cur); cur = ''; }
    cur += ch;
  }
  return [...out, cur].map((x) => `=?UTF-8?B?${b64(x)}?=`).join('\r\n ');
}

export function compose(m: Mail): string {
  const cut = `=_${crypto.randomUUID()}`;
  const part = (type: string, s: string) => `--${cut}\r\nContent-Type: ${type}; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines76(b64(s))}\r\n`;
  return [
    `From: Drip <${m.from}>`, `To: <${m.to}>`, `Subject: ${subject(m.subject)}`, `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${m.from.split('@')[1]}>`, 'Auto-Submitted: auto-generated', 'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${cut}"`, '',
    // LINUX DO shows both parts. With a real HTML part it does not repeat the whole text.
    part('text/plain', m.text) + part('text/html', '<p>正文在下面的“正文文本”里。</p>') + `--${cut}--`,
  ].join('\r\n');
}

export async function openSmtp(wire: Wire, user: string, token: string) {
  const rd = wire.readable.getReader(), wr = wire.writable.getWriter(), dec = new TextDecoder();
  let buf = '';
  async function reply(want: number): Promise<void> {
    for (;;) {
      // The last line of a reply has a space after its code, or nothing.
      const m = /^(?:\d{3}-[^\n]*\n)*(\d{3})(?: ([^\n]*))?\r?\n/.exec(buf);
      if (m) {
        buf = buf.slice(m[0].length);
        if (Math.floor(Number(m[1]) / 100) !== want) throw new SmtpError(Number(m[1]), (m[2] ?? '').trim().slice(0, 200));
        return;
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const x = await Promise.race([rd.read(), new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('smtp timeout')), 15_000); })])
        .finally(() => clearTimeout(timer));
      if (x.done) throw new Error('smtp closed');
      buf += dec.decode(x.value, { stream: true });
    }
  }
  const say = async (s: string, want: number) => { await wr.write(enc.encode(s + '\r\n')); await reply(want); };
  await reply(2);
  await say('EHLO drip.abnt.it', 2);
  await say(`AUTH PLAIN ${b64(`\0${user}\0${token}`)}`, 2);
  return {
    async send(m: Mail) {
      if (!ADDRESS.test(m.from) || !ADDRESS.test(m.to)) throw new SmtpError(550, 'bad address');
      await say(`MAIL FROM:<${m.from}>`, 2);
      await say(`RCPT TO:<${m.to}>`, 2);
      await say('DATA', 3);
      await say(`${compose(m).replace(/^\./gm, '..')}\r\n.`, 2);
    },
    async close() {
      await wr.write(enc.encode('QUIT\r\n')).catch(() => {});
      await wr.close().catch(() => {});
    },
  };
}
