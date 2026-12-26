// 私信 through LINUX DO's relay mail, for things that wait for someone who may not be looking at Drip.
// It arrives from the 站长's own account, so it says it is automatic, and it never carries text that
// another user typed (a dispute's reason, someone else's order name): that stays on the site.
import type { Sql } from 'postgres';
import { openSmtp, SmtpError, type Wire } from './smtp.ts';
import { formatAmount } from './money.ts';
import { namesOf, noticesFor, traceDisputes } from './trace.ts';
import { pgArray } from './core.ts';
import { purseLetters } from './purse.ts';

/** The community mailbox sends 50 in any 24 hours, the 站长's own mail included. */
export const DAILY = 45;
/** Letters closer together than about 20 seconds: LINUX DO keeps only the first. */
const GAP_MS = 21_000;
const PER_RUN = 4;
const PER_PERSON = 5;
/** Smaller freezes are shown on the site only. */
const MIN_HELD = 100;

export const RELAY = /^[A-Za-z0-9._%+=-]+@privaterelay\.linux\.do$/;

export async function writeLetters(sql: Sql, origin: string) {
  const foot = `\n\n——\nDrip 自动发的，不用回复。\n不想收可以在这里关掉：\n${origin}/wallet`;
  /** Only to someone who can get letters and has not had too many today. The same key twice is one letter. */
  const put = (userId: number, key: string, title: string, body: string) => sql`
    insert into letters (user_id, key, title, body)
    select u.id, ${key}, ${title}, ${body + foot} from users u
    where u.id = ${userId} and u.letters and u.mail_enc is not null
      and (select count(*) from letters where user_id = u.id and created_at > now() - interval '1 day') < ${PER_PERSON}
    on conflict (key) do nothing`;

  // First: with too little LDC there, nobody's 转出 works.
  await purseLetters(sql, origin, put);

  // Frozen 💧, largest first, and sales that were paid with it.
  const cases = await traceDisputes(sql);
  for (const c of cases) {
    const [o] = await sql`
      select max(id) as id, extract(epoch from max(disputed_at))::bigint as at from credit_orders
      where user_id = ${c.userId} and dir = 'in' and status = 'disputed'`;
    const sellers = c.sales.length ? await sql`
      select distinct a.owner_id from pay_orders o join pay_apps a on a.pid = o.pid
      where o.transfer_id = any(${pgArray(c.sales)}::text[]) and o.status = 'paid'` : [];
    const who = new Set([...sellers.map((s) => Number(s.owner_id)), ...c.holders.filter((h) => h.held >= MIN_HELD).slice(0, 15).map((h) => h.userId)]);
    const payer = (await namesOf(sql, [c.userId])).get(c.userId);
    for (const u of who) {
      const n = (await noticesFor(sql, u, cases)).find((x) => x.payer === payer);
      if (!n) continue;
      const sale = n.orders[0];
      await put(u, `held:${o.id}:${o.at}:${u}`, n.held ? `Drip：有 ${formatAmount(n.held)} 雨额被冻结了` : 'Drip：有人付给你的钱有争议',
        `@${payer} 把 LDC 转入 Drip，\n花掉以后又在 Credit 发起争议。\n`
        + (n.held ? `你手里有 ${formatAmount(n.held)} 雨额是那笔钱，\n先冻结了。\n` : '')
        + (sale ? `\n相关订单：${sale.no}\n${sale.app}，${formatAmount(sale.amount)} 雨额${n.orders.length > 1 ? `，还有 ${n.orders.length - 1} 笔` : ''}\n建议先把给他的服务停掉。\n` : '')
        + `\n可以找他撤销争议或还上，\n之后会自动解冻。详情：\n${origin}/wallet`);
    }
  }

  // A buyer disputes a sale: the seller has 7 days.
  for (const o of await sql`
    select o.id, o.out_trade_no, o.amount, o.dispute_at, a.owner_id, a.name as app, b.username as buyer
    from pay_orders o join pay_apps a on a.pid = o.pid join users b on b.id = o.payer_id join users s on s.id = a.owner_id
    where o.dispute_at is not null and o.dispute_end is null and o.dispute_at > now() - interval '7 days' and s.mail_enc is not null
    order by o.dispute_at limit 100`) {
    await put(Number(o.owner_id), `claim:${o.id}:${+new Date(o.dispute_at)}`, 'Drip：买家发起了争议，7 天内要处理',
      `@${o.buyer} 对一笔订单发起了争议。\n${o.app}，${formatAmount(o.amount)} 雨额\n订单：${o.out_trade_no}\n\n这笔先冻结了。你可以退款或拒绝，\n7 天没处理会自动退给他：\n${origin}/wallet`);
  }
  // How it ended, for the buyer.
  for (const o of await sql`
    select o.id, o.amount, o.payer_id, o.dispute_end from pay_orders o join users u on u.id = o.payer_id
    where o.dispute_end in ('refused', 'refunded') and o.dispute_at > now() - interval '30 days' and u.mail_enc is not null and u.letters
      and not exists (select 1 from letters l where l.key = 'ended:' || o.id) order by o.dispute_at limit 50`) {
    await put(Number(o.payer_id), `ended:${o.id}`, o.dispute_end === 'refunded' ? `Drip：争议的 ${formatAmount(o.amount)} 雨额退给你了` : 'Drip：卖家拒绝了你的争议',
      `${o.dispute_end === 'refunded' ? `${formatAmount(o.amount)} 雨额已经回到你的余额。` : '卖家写了理由，在订单页能看到。'}\n${origin}/pay/${o.id}`);
  }

  // Their LDC 红包 cannot pay.
  for (const p of await sql`
    select p.id, p.code, p.sender_id, p.paused, (select count(*)::int from payouts where packet_id = p.id and status = 'failed') as n
    from packets p where p.currency = 'ldc' and p.paused is not null and p.created_at > now() - interval '21 days' order by p.created_at desc limit 50`) {
    await put(Number(p.sender_id), `paused:${p.id}`, 'Drip：你的 LDC 红包付不出去，先暂停了',
      `Credit 的答复：${p.paused}\n有 ${p.n} 份抢到了还没付。\n\n把余额或密钥弄好以后，\n在红包页点「现在补发」：\n${origin}/r/${p.code}`);
  }
}

/** Send a few, spaced out; the spacing holds across runs too. Returns how many went. */
export async function sendLetters(sql: Sql, open: (s: string) => Promise<string>, dial: () => Wire, from: string, token: string, gap = GAP_MS): Promise<number> {
  const [q] = await sql`
    select (select count(*)::int from letters where status = 'sent' and sent_at > now() - interval '1 day') as used,
      (select extract(epoch from now() - max(sent_at)) * 1000 from letters where status = 'sent')::float8 as since`;
  const limit = Math.min(PER_RUN, DAILY - q.used);
  if (limit <= 0) return 0;
  const rows = await sql`
    with c as (select id from letters where status = 'waiting' and next_at <= now() order by next_at, id limit ${limit} for update skip locked)
    update letters l set tries = tries + 1, next_at = now() + interval '30 minutes' from c, users u
    where l.id = c.id and u.id = l.user_id returning l.id, l.title, l.body, l.tries, u.mail_enc, u.letters`;
  const mark = async (id: number, status: 'sent' | 'waiting' | 'failed', note: string | null) => {
    await sql`update letters set status = ${status}, note = ${note}, sent_at = ${status === 'sent' ? new Date().toISOString() : null}::timestamptz where id = ${id}`;
  };
  let smtp: Awaited<ReturnType<typeof openSmtp>> | null = null, sent = 0, wait = q.since === null ? 0 : gap - Number(q.since);
  try {
    for (const l of rows) {
      const to = l.letters && l.mail_enc ? await open(l.mail_enc) : '';
      if (!RELAY.test(to)) { await mark(l.id, 'failed', '关掉了，或没有隐私邮箱'); continue; }
      if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
      try {
        smtp ??= await openSmtp(dial(), from, token);
        await smtp.send({ from, to, subject: l.title, text: l.body });
        await mark(l.id, 'sent', null);
        sent++; wait = gap;
      } catch (e) {
        const note = (e instanceof Error ? e.message : 'error').slice(0, 200);
        console.error('letter', String(l.id), note);
        // A refused address is final. A wrong token (535) or a full day (4xx) is not the letter's fault.
        await mark(l.id, (e instanceof SmtpError && e.code >= 500 && e.code !== 535) || l.tries >= 48 ? 'failed' : 'waiting', note);
        break; // the session is in an unknown state
      }
    }
  } finally { await smtp?.close(); }
  return sent;
}
