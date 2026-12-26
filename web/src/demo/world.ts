// The server the preview talks to: a handful of made-up people and amounts in memory. It behaves like the real one
// where a screen shows a difference (a wrong 口令, the last share, a refund) and forgets everything on reload.
import { ApiError, demo, type Claim, type Credit, type Me, type Notice, type Packet, type SquareItem } from '../lib/api';
import type { Contest } from '../lib/contest';
import type { Look } from '../lib/card';
import type { Invite } from '../lib/Invites.svelte';

const now = Date.now();
const none = () => ({ key: null as string | null, hasSecret: false });
const ALL_CHECKS = ['cap', 'altcha', 'drip', 'turnstile', 'hcaptcha', 'recaptcha', 'geetest', 'prosopo', 'friendly', 'yandex', 'mtcaptcha', 'tencent'];
export const ago = (min: number) => new Date(now - min * 60_000).toISOString();
export const later = (min: number) => ago(-min);
export const INVITES: Invite[] = [
  { id: 'a', look: 'pro', who: null, most: 5, endsAt: now + 6 * 86400_000, ended: false, link: 'https://drip.abnt.it/i/demo2345demo2345', taken: [{ name: 'mori', at: now - 190 * 60_000 }, { name: 'kite', at: now - 25 * 60_000 }] },
  { id: 'b', look: 'max', who: 'nanfeng', most: 1, endsAt: now - 86400_000, ended: false, link: 'https://drip.abnt.it/i/demo2345demo2345', taken: [{ name: 'nanfeng', at: now - 3000 * 60_000 }] },
];
const face = (a: string, b: string, c: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="96" height="96" fill="url(#g)"/><text x="48" y="64" font-family="sans-serif" font-size="46" font-weight="700" fill="#fff" text-anchor="middle">${c}</text></svg>`)}`;
export const PEOPLE = {
  me: { id: 1, username: 'yuki', name: 'Yuki', avatar: face('#5ac8fa', '#007aff', 'Y') },
  mori: { id: 2, username: 'mori', name: 'Mori', avatar: face('#ffb340', '#ff6b22', 'M') },
  lan: { id: 3, username: 'lan_tian', name: null, avatar: face('#63e6a4', '#1f9d63', 'L') },
  kite: { id: 4, username: 'kite', name: 'Kite', avatar: face('#c69cff', '#7a3ff2', 'K') },
  dou: { id: 5, username: 'doudou', name: null, avatar: face('#ff9ab8', '#e2336b', 'D') },
  nan: { id: 6, username: 'nanfeng', name: null, avatar: face('#8fa3b8', '#4a5b6e', 'N') },
};
const { me, mori, lan, kite, dou, nan } = PEOPLE;
export const PASSWORD = '冬至快乐呀';
export const PAY_ID = 'drip_p_' + '0'.repeat(32);
export const CODE = 'demo2026';

const taker = (p: { username: string; avatar: string }, amount: string, min: number, token = false) => ({ username: p.username, avatar: p.avatar, amount, at: ago(min), token });
export const TAKERS = [taker(kite, '3.18', 2), taker(lan, '0.42', 3, true), taker(dou, '6.05', 4)];
export const packet = (over: Partial<Packet> = {}): Packet => ({
  code: CODE, currency: 'drip', pay: null, paused: false, pausedWhy: null, unpaid: 0, kind: 'lucky', rule: 'double', spread: null,
  title: '冬至快乐，见者有份', total: '20.00', count: 8, left: 5, openAt: ago(5), expiresAt: later(1435), over: false,
  minLevel: 0, tooLow: false, blocked: false, tokensOk: true, checks: [], hasPassword: false, hint: null, isSender: false, passwordCount: null,
  sender: mori, mine: null, takers: TAKERS,
  fastest: { username: dou.username, avatar: dou.avatar, amount: '6.05', ms: 1840 }, luckiest: { username: dou.username, avatar: dou.avatar, amount: '6.05', ms: 1840 },
  unluckiest: { username: lan.username, avatar: lan.avatar, amount: '0.42', ms: 61200 }, slowest: null, twins: [], ...over,
});
const king = (p: { username: string; avatar: string }, amount: string, ms: number) => ({ username: p.username, avatar: p.avatar, amount, ms });
/** Finished, with every title given out. */
export const done = (both = false): Partial<Packet> => ({
  left: 0, count: 6, total: '20.00', sender: mori,
  takers: [taker(nan, '1.46', 1), taker(mori, '2.00', 2), taker(me, '6.66', 3), taker(kite, '1.46', 4), taker(lan, both ? '2.37' : '0.31', 4, true), taker(dou, both ? '6.05' : '8.11', 5)].slice(0, 6),
  mine: '6.66', fastest: king(both ? me : lan, both ? '6.66' : '0.31', 1840), luckiest: king(both ? me : dou, both ? '6.66' : '8.11', both ? 1840 : 5200),
  unluckiest: both ? king(kite, '1.46', 61200) : king(lan, '0.31', 1840), slowest: king(nan, '1.46', 247000), twins: ['nanfeng', 'kite'],
});
const race = (over: Partial<Contest> = {}): Contest => ({
  statement: '给你一行字，判断它是不是**回文**。\n\n- 只看字母和数字，不分大小写\n- 是就输出 `yes`，不是就输出 `no`\n\n| 用例 | 最长 |\n|---|---|\n| 前 4 个 | 100 |\n| 后 4 个 | 100000 |', score: 'short', tests: 8,
  samples: [{ n: 1, in: 'A man, a plan, a canal: Panama', out: 'yes', cut: false }, { n: 2, in: 'drip', out: 'no', cut: false }], prizes: ['15.00', '10.00', '5.00'], settled: false, waiting: 1, people: 7, judge: true, left: 47,
  board: [
    { id: 'e1', place: 1, username: kite.username, avatar: kite.avatar, lang: 'js', points: 61, at: ago(12), amount: '15.00' }, { id: 'e2', place: 2, username: me.username, avatar: me.avatar, lang: 'js', points: 74, at: ago(9), amount: '10.00' },
    { id: 'e3', place: 3, username: dou.username, avatar: dou.avatar, lang: 'cpp', points: 142, at: ago(31), amount: '5.00' }, { id: 'e4', place: 4, username: lan.username, avatar: lan.avatar, lang: 'rust', points: 188, at: ago(40), amount: null },
  ],
  mine: [
    { id: 'm3', lang: 'js', bytes: 66, state: 'queued', passed: 0, total: 8, fuel: null, why: null, detail: null, at: ago(0.2), ahead: 2 },
    { id: 'e2', lang: 'js', bytes: 74, state: 'done', passed: 8, total: 8, fuel: 3405489, why: null, detail: null, at: ago(9), ahead: null },
    { id: 'm1', lang: 'cpp', bytes: 151, state: 'done', passed: 1, total: 8, fuel: null, why: 'wrong', detail: '你的输出：\nyes\n应该是：\nno', at: ago(20), ahead: null },
  ], ...over,
});
export const contest = (over: Partial<Packet> = {}, more: Partial<Contest> = {}) => ({ packet: packet({ kind: 'code', rule: null, title: '最短的回文判断', total: '30.00', count: 3, left: 3, takers: [], fastest: null, luckiest: null, unluckiest: null, ...over }), contest: race(more) });
const item = (code: string, title: string, sender: string, total: string, count: number, left: number, more: Partial<SquareItem> = {}): SquareItem =>
  ({ code, currency: 'drip', kind: 'lucky', title, total, count, left, openAt: ago(20), sender, avatar: Object.values(PEOPLE).find((p) => p.username === sender)?.avatar ?? null, hasPassword: false, minLevel: 0, ...more });
export const SQUARE = [
  item(CODE, '冬至快乐，见者有份', 'mori', '20.00', 8, 5), item('code0001', '最短的回文判断', 'mori', '30.00', 3, 3, { kind: 'code' }), item('kite0001', '周末愉快', 'kite', '6.66', 6, 2, { kind: 'equal' }),
  item('lant0001', '新站开张，来踩踩', 'lan_tian', '100.00', 50, 31, { currency: 'ldc', more: 3 }), item('doud0001', '猜猜口令是什么', 'doudou', '12.00', 4, 4, { hasPassword: true }), item('nanf0001', '手慢无', 'nanfeng', '5.00', 5, 0),
];

type LedgerRow = { id: number; delta: string; after: string; kind: string; at: string; title: string | null; code: string | null; order: string | null; note: string | null };
const row = (id: number, delta: string, after: string, kind: string, min: number, more: Partial<LedgerRow> = {}): LedgerRow => ({ id, delta, after, kind, at: ago(min), title: null, code: null, order: null, note: null, ...more });
const LEDGER = [
  row(9, '2.35', '67.94', 'grab', 6, { title: '周末愉快', code: 'kite0001' }), row(8, '-20.00', '65.59', 'send', 45, { title: '谢谢大家', code: CODE }), row(7, '4.10', '85.59', 'refund', 300, { title: '手慢无', code: 'nanf0001' }),
  row(6, '-3.00', '81.49', 'transfer_out', 600, { note: 'lafish 红包站' }), row(5, '80.00', '84.49', 'deposit', 1500), row(4, '-10.00', '4.49', 'withdraw', 2900),
];
const credit: Credit = { held: null, depositOn: true, withdrawOn: true, feeIn: 14, feeOut: 14, min: '1.00', dailyOut: '1200.00', leftToday: '986.50', orders: [] };
export const NOTICE: Notice = { payer: 'nanfeng', held: '6.05', via: ['doudou'], packets: [{ code: CODE, title: '谢谢大家' }], orders: [{ id: 'o1', pid: 'p1', no: '20261224001', name: '一个月会员', app: '小店', buyer: 'doudou', amount: '5.00' }] };
export const CLAIM: Claim = { id: 'c1', pid: 'p1', no: '20261223007', name: '一个月会员', app: '小店', buyer: 'kite', amount: '5.00', reason: '付了没到账', due: later(6 * 1440) };

export type World = ReturnType<typeof fresh>;
export const fresh = () => ({
  user: { user: me, balance: '67.94', canMint: false, isAdmin: false, owed: null, held: null, notices: [], claims: [], disputes: 0, letters: 'on', card: { number: '025438176042', tier: 'drip', given: 'drip', greeted: true, cvv: true, locked: null, inviter: null, since: '2026-12-22T04:00:00Z' } } as Me,
  cvv: '306184', invites: [] as Invite[], invited: { look: 'pro' as Look, by: 'lan_tian', stand: 'ok' as string | null },
  staff: { items: [{ id: 1, username: me.username, avatar: me.avatar, owner: true, me: true, since: null as string | null, by: null as string | null }, { id: 5, username: dou.username, avatar: dou.avatar, owner: false, me: false, since: ago(2900), by: me.username }],
    log: [{ id: 3, user: 'doudou', what: 'POST ban', body: '{"userId":6,"reason":"小号刷红包"}', status: 200, at: ago(55) }, { id: 2, user: 'yuki', what: 'POST merchant', body: '{"pid":"demo-client-id","secret":"***"}', status: 200, at: ago(700) }, { id: 1, user: 'doudou', what: 'POST adjust', body: '{"userId":4,"amount":"-900","reason":"扣错了"}', status: 409, at: ago(1400) }] },
  contest: race(), judges: { waiting: 2, news: '判得更快了', items: [{ id: 'j2', name: 'VM-0-7-ubuntu', pair: '4172' as string | null, online: false, seenAt: null as string | null, done: 0, update: null as string | null, note: null as string | null }, { id: 'j1', name: 'shanghai', pair: null, online: true, seenAt: ago(0.5), done: 318, update: 'new', note: null }] },
  packet: packet() as Packet | null, share: '2.68', live: false, square: SQUARE, ledger: LEDGER, more: false, credit,
  sent: [{ ...item(CODE, '谢谢大家', 'yuki', '20.00', 8, 5), over: false, amount: null as string | null, at: ago(45) }, { ...item('nanf0001', '手慢无', 'yuki', '5.00', 5, 2), over: true, amount: null, at: ago(1500) }, { ...item('lant0001', '晚安', 'yuki', '8.88', 8, 0), over: true, amount: null, at: ago(4300) }],
  got: [{ ...item('kite0001', '周末愉快', 'kite', '6.66', 6, 2), over: false, amount: '2.35' as string | null, at: ago(6) }, { ...item('lant0002', '新站开张，来踩踩', 'lan_tian', '100.00', 50, 31, { currency: 'ldc' }), over: false, amount: '1.72', at: ago(900) }],
  devices: [
    { id: 'd1', browser: 'Chrome', system: 'Windows', country: 'JP' as string | null, city: 'Tokyo' as string | null, at: ago(4300), seenAt: ago(0), online: true, on: true, ended: null as string | null, here: true },
    { id: 'd2', browser: 'Safari', system: 'iPhone', country: 'CN', city: 'Shanghai', at: ago(9000), seenAt: ago(2), online: true, on: true, ended: null, here: false },
    { id: 'd3', browser: 'Firefox', system: 'Linux', country: 'CN', city: null, at: ago(21000), seenAt: ago(3100), online: false, on: true, ended: null, here: false },
    { id: 'd4', browser: '微信', system: 'Android', country: 'CN', city: 'Hangzhou', at: ago(30000), seenAt: ago(28000), online: false, on: false, ended: ago(26000), here: false },
  ],
  blocks: [{ id: nan.id, username: nan.username, avatar: nan.avatar }],
  merchant: { pid: null as string | null, unpaid: 0 },
  promo: {
    on: true, mine: true, balance: '67.94', today: true, days: [5], minOff: '0.01', maxOff: '2.00', minOrder: '1.00', dayTotal: '20.00', shopTotal: '5.00', count: 3, spent: '1.95',
    apps: [{ pid: 'a1', name: '小店', site: 'shop.example', owner: 'lan_tian', avatar: lan.avatar, ownerId: 3, all: true, on: false }, { pid: 'a2', name: '贴纸铺', site: 'stickers.example', owner: 'kite', avatar: kite.avatar, ownerId: 4, all: false, on: true }, { pid: 'a3', name: '公益站', site: 'api.example', owner: 'kite', avatar: kite.avatar, ownerId: 4, all: false, on: false }],
    recent: [{ id: 'r1', off: '0.88' as string | null, why: null as string | null, amount: '5.00', refunded: false, at: ago(4), app: '小店', owner: 'lan_tian', buyer: 'yuki' }, { id: 'r2', off: null, why: 'again', amount: '3.00', refunded: false, at: ago(9), app: '小店', owner: 'lan_tian', buyer: 'nanfeng' }, { id: 'r3', off: '0.07', why: null, amount: '2.00', refunded: true, at: ago(40), app: '贴纸铺', owner: 'kite', buyer: 'mori' }],
  },
  connect: {
    keys: [{ id: 'k1', name: 'lafish 红包站', tail: '3f9a', limit: '100.00' as string | null, at: ago(9000), usedAt: ago(30) as string | null }],
    apps: [{ pid: 'drip_a_demo', name: '小店', homeUrl: 'https://shop.example', notifyUrl: 'https://shop.example/notify', returnUrl: 'https://shop.example/done', paid: 12, sum: '86.50', ldc: true, sumLdc: '40.00' as string | null }],
    merchant: true,
    tokens: [{ id: 't1', name: 'hb', tail: 'c07e', limit: '20.00' as string | null, usedAt: ago(3) as string | null }, { id: 't2', name: '只看看', tail: '91bd', limit: null, usedAt: null }],
  },
  orders: [{ id: 'o1', no: '20261224001', name: '一个月会员', amount: '5.00', via: 'drip', status: 'paid', disputed: false, payer: 'doudou' as string | null, at: ago(80), notified: true, note: null as string | null, retrying: false }, { id: 'o2', no: '20261223007', name: '一个月会员', amount: '5.00', via: 'drip', status: 'paid', disputed: true, payer: 'kite', at: ago(1700), notified: false, note: 'HTTP 502' as string | null, retrying: true }],
  pay: { name: '一个月会员', amount: '5.00', app: '小店', site: 'shop.example', owner: { username: lan.username, avatar: lan.avatar }, status: 'unpaid', expired: false, mine: false, own: false, promo: null as string | null, off: null as string | null, back: null as string | null, via: 'drip', ldc: false, topUp: null as null | { need: string; gross: string }, canDispute: false, dispute: null as null | { reason: string; end: 'withdrawn' | 'refused' | 'refunded' | null; reply: string | null; due: string } },
  admin: {
    overview: { users: 109, usersToday: 12, packets: 38, packetsLive: 4, grabsToday: 57, inWallets: '1204.36', inPackets: '88.20', issued: '1292.56', keep: { total: '1348.31', available: '1200.00', wallets: '1204.36', packets: '88.20', sending: '43.00', disputed: '12.75', owed: '3.20' } },
    users: [me, mori, lan, kite, dou, nan].map((u, i) => ({ ...u, trust: [2, 3, 1, 2, 4, 1][i], seenAt: ago(i * 47 + 2), balance: ['67.94', '320.15', '4.02', '88.80', '16.60', '0.00'][i], owed: i === 5 ? '3.20' : null as string | null, banned: i === 5 ? { reason: '小号刷红包' } : null as { reason: string } | null })),
    ledger: [{ id: 5, user: 'doudou', delta: '6.05', after: '16.60', kind: 'grab', ref: CODE, at: ago(4) }, { id: 4, user: 'mori', delta: '-20.00', after: '320.15', kind: 'send', ref: CODE, at: ago(5) }, { id: 3, user: 'kite', delta: '86.00', after: '88.80', kind: 'deposit', ref: null, at: ago(140) }, { id: 2, user: 'nanfeng', delta: '-12.75', after: '0.00', kind: 'dispute', ref: null, at: ago(600) }],
    disputes: [{ userId: 6, username: 'nanfeng', gross: '100.00', owed: '3.20', at: ago(2000), released: false, crumbs: '0.08' as string | null, cut: false, more: 0, holders: [{ username: 'yuki', here: '6.05', gone: '0.00', held: '6.05' as string | null, path: ['doudou', 'yuki'] }, { username: 'kite', here: '3.18', gone: '1.40', held: '3.18', path: ['kite'] }] }],
    letters: { ready: true, daily: 50, used: 3, waiting: 1, reachable: 41, users: 109, items: [{ id: 2, to: 'yuki', title: '有 6.05 雨额被冻结了', status: 'waiting', note: null, at: ago(3) }, { id: 1, to: 'lan_tian', title: '有人对「一个月会员」发起了争议', status: 'sent', note: null, at: ago(90) }] },
    human: { kinds: ['cap', 'hcaptcha'], keys: { turnstile: none(), hcaptcha: { key: '10000000-ffff-ffff-ffff-000000000001' as string | null, hasSecret: true }, recaptcha: none(), geetest: none(), prosopo: none(), friendly: none(), yandex: none(), mtcaptcha: none(), tencent: none() } },
    merchant: { pid: 'demo-client-id', hasSecret: true, feeIn: 14, feeOut: 14, dailyOut: '1200.00', min: '1.00', depositOn: true, withdrawOn: true, usedToday: '213.50', pendingOut: 0, stuck: [{ id: 'drip_out_5f0c2a7e', user: 'kite', amount: '20.00', at: ago(2100), pid: 'demo-client-id' }], blocked: null as 'mint_on' | 'minted' | null },
  },
});

const end = (d: { on: boolean; online: boolean; ended: string | null }) => { if (d.on) { d.on = d.online = false; d.ended = new Date().toISOString(); } };
const GUEST: Me = { user: null };
const no = (code: string, status = 409): never => { throw new ApiError(status, code); };
const add = (a: string | undefined, b: number) => (Number(a ?? 0) + b).toFixed(2);
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const SECRET = 'demo'.repeat(16);

type Rule = [method: string, path: RegExp, answer: (w: World, m: RegExpExecArray, body: any) => unknown];
const RULES: Rule[] = [
  ['GET', /^\/me$/, (w) => w.user],
  ['POST', /^\/auth\/logout$/, (w) => { w.user = GUEST; return {}; }],
  ['GET', /^\/(?:square|topic\/\d+)$/, (w, m) => ({ items: m.input.includes('by=') ? [1, 2, 3].map((n) => ({ ...w.square[2], code: `lant000${n + 1}`, title: `${w.square[2].title} ${n + 1}`, left: 50 - n * 9, more: 0 })) : w.square })],
  ['GET', /^\/admin\/human$/, (w) => w.admin.human],
  ['GET', /^\/admin\/judges$/, (w) => w.judges],
  ['POST', /^\/admin\/judges\/(.+)$/, (w, [, id], b) => { const u = w.judges.items.find((j) => j.id === id)!; if (b.update) { u.update = 'going'; setTimeout(() => (u.update = 'now'), 5000); } else if (b.on) Object.assign(w.judges.items.find((j) => j.id === id)!, { pair: null, online: true }); else w.judges.items = w.judges.items.filter((j) => j.id !== id); return {}; }],
  ['GET', /^\/contests\/\w+$/, (w) => w.contest],
  ['GET', /^\/contests\/\w+\/entries\/.+$/, () => ({ source: "s=input.toLowerCase().match(/\\w/g)\nprint(s+''==s.reverse()?'yes':'no')" })],
  ['POST', /^\/contests\/\w+\/entries$/, (w, _, b) => {
    const e = { id: `n${Date.now()}`, lang: b.lang, bytes: new TextEncoder().encode(b.source).length, state: 'queued' as 'queued' | 'done', passed: 0, total: 8, fuel: null as number | null, why: null, detail: null, at: new Date().toISOString(), ahead: null };
    w.contest.mine.unshift(e); setTimeout(() => Object.assign(e, { state: 'done', passed: 8, fuel: 2900113 }), 4000); return { id: e.id };
  }],
  ['GET', /^\/devices$/, (w) => ({ items: w.devices })],
  ['POST', /^\/devices\/out$/, (w, _, b) => { for (const d of w.devices) if (b.here || !d.here) end(d); if (b.here) w.user = GUEST; return { ok: true }; }],
  ['DELETE', /^\/devices\/(.+)$/, (w, [, id]) => { for (const d of w.devices) if (d.id === id) end(d); return { ok: true }; }],
  ['GET', /^\/admin\/promo$/, (w) => w.promo],
  ['POST', /^\/admin\/promo$/, (w, _, b) => Object.assign(w.promo, b)],
  ['POST', /^\/admin\/promo\/app$/, (w, _, b) => { for (const a of w.promo.apps) if (b.owner ? a.ownerId === b.owner : a.pid === b.pid) { if (b.owner) a.all = b.on; else a.on = b.on; } return w.promo; }],
  ['GET', /^\/checks$/, () => ({ on: ALL_CHECKS, human: ALL_CHECKS.map((kind) => ({ kind, key: null })) })],
  ['POST', /^\/admin\/human$/, (w, _, b) => { const h = w.admin.human; h.kinds = [...h.kinds.filter((k) => k !== b.kind), ...(b.on ? [b.kind] : [])]; return h; }],
  ['POST', /^\/admin\/human\/keys$/, (w, _, b) => { w.admin.human.keys[b.kind as 'turnstile'] = { key: b.key, hasSecret: true }; return w.admin.human; }],
  ['POST', /^\/lookup$/, (w, _, b) => ({ items: b.password === PASSWORD ? w.square.filter((x) => x.hasPassword) : [] })],
  ['GET', /^\/packets\/\w+$/, (w) => w.packet ?? no('missing', 404)],
  ['POST', /^\/packets\/\w+\/grab$/, (w, _, b) => {
    const p = w.packet!;
    if (p.mine) no('already');
    if (p.hasPassword && b.password?.trim() !== PASSWORD) no('password');
    if (!p.left) no('gone');
    p.left--; p.mine = w.share;
    p.takers = [{ username: me.username, avatar: me.avatar, amount: w.share, at: new Date().toISOString() }, ...p.takers];
    if (p.currency === 'ldc') { p.pay = 'done'; return { amount: w.share, left: p.left, pay: 'done' }; }
    w.user.balance = add(w.user.balance, Number(w.share));
    return { amount: w.share, balance: w.user.balance, left: p.left };
  }],
  ['POST', /^\/packets\/\w+\/close$/, (w) => { w.packet!.over = true; w.user.balance = add(w.user.balance, 9.4); return { balance: w.user.balance }; }],
  ['POST', /^\/packets\/\w+\/passwords$/, (w, _, b) => ({ count: (w.packet!.passwordCount = (w.packet!.passwordCount ?? 0) + b.passwords.length) })],
  ['POST', /^\/packets\/\w+\/resume$/, (w) => { Object.assign(w.packet!, { paused: false, pausedWhy: null, unpaid: 0 }); return { paused: null, unpaid: 0, tried: 1 }; }],
  ['POST', /^\/packets$/, (w, _, b) => {
    if (b.currency !== 'ldc') w.user.balance = add(w.user.balance, -Number(b.total));
    w.packet = packet({ title: b.title, total: Number(b.total).toFixed(2), count: b.count, left: b.count, kind: b.kind, rule: b.kind === 'lucky' ? b.rule ?? 'double' : null, spread: b.spread ?? null, currency: b.currency, sender: me, isSender: true, takers: [], fastest: null, luckiest: null, unluckiest: null, openAt: b.openAt ?? new Date().toISOString(), hasPassword: b.passwords.length > 0, passwordCount: b.passwords.length, minLevel: b.minLevel, tokensOk: b.tokensOk, checks: [...b.checks] });
    return { code: CODE, again: false };
  }],
  ['GET', /^\/mine$/, (w, m) => { const items = m.input.includes('kind=got') ? w.got : w.sent; return { items, more: false, sum: !items.length ? { n: 0, drip: '0.00', ldc: '0.00' } : m.input.includes('kind=got') ? { n: 27, drip: '86.40', ldc: '12.72' } : { n: 12, drip: '143.88', ldc: '0.00' } }; }],
  ['GET', /^\/wallet\/ledger$/, (w, m) => m.input.includes('before=') ? { items: [], more: false } : { items: w.ledger, more: w.more }],
  ['GET', /^\/credit$/, (w) => w.credit],
  ['POST', /^\/credit\/withdraw$/, (w, _, b) => { w.user.balance = add(w.user.balance, -Number(b.amount)); return { status: 'done', note: null, net: (Number(b.amount) * 0.86).toFixed(2) }; }],
  ['POST', /^\/credit\/check\/\w+$/, async (w) => { await new Promise((ok) => setTimeout(ok, 900)); w.user.balance = add(w.user.balance, 43); return { status: 'done' }; }],
  ['POST', /^\/credit\/deposit$/, () => no('off')],
  ['POST', /^\/letters$/, () => ({})],
  ['POST', /^\/card\/greeted$/, (w) => { w.user.card!.greeted = true; return {}; }],
  ['POST', /^\/card\/cvv$/, (w, _, b) => { if (b.fresh) { w.cvv = String(Math.random()).slice(2, 8); w.user.card!.locked = null; } return { cvv: w.cvv }; }],
  ['POST', /^\/card\/tier$/, (w, _, b) => { w.user.card!.tier = b.tier; return {}; }],
  ['GET', /^\/card\/\d+$/, () => mori],
  ['POST', /^\/transfer$/, (w, _, b) => { const n = add(w.user.balance, -Number(b.amount)); if (Number(n) < 0) no('balance'); w.user.balance = n; w.ledger = [{ id: Date.now(), delta: `-${Number(b.amount).toFixed(2)}`, after: n, kind: 'transfer_out', at: ago(0), title: null, code: null, order: null, note: `@${[mori, lan, kite, dou, nan].find((u) => u.id === b.to)?.username}${b.remark ? `（${b.remark}）` : ''}` } as any, ...w.ledger]; return { balance: n }; }],
  ['GET', /^\/invites$/, (w) => ({ may: w.user.isAdmin ? (['pro', 'max', 'staff'] as const).map((look) => ({ look, left: null })) : w.user.card!.tier === 'max' ? [{ look: 'pro', left: 7 }, { look: 'max', left: 2 }] : w.user.card!.tier === 'pro' ? [{ look: 'pro', left: 3 - w.invites.reduce((n, x) => n + (x.ended ? x.taken.length : x.most), 0) }] : [], items: w.invites })],
  ['POST', /^\/invites$/, (w, _, b) => { const x: Invite = { id: `i${Date.now()}`, look: b.look, who: b.who, most: b.most, endsAt: Date.now() + b.minutes * 60_000, ended: false, link: 'https://drip.abnt.it/i/demo2345demo2345', taken: [] }; w.invites = [x, ...w.invites]; return x; }],
  ['POST', /^\/invites\/(\w+)\/time$/, (w, m, b) => { w.invites.find((x) => x.id === m[1])!.endsAt = Date.now() + b.minutes * 60_000; return {}; }],
  ['POST', /^\/invites\/(\w+)\/end$/, (w, m) => { w.invites.find((x) => x.id === m[1])!.ended = true; return {}; }],
  ['GET', /^\/invites\/\w+$/, (w) => w.invited],
  ['POST', /^\/invites\/\w+\/accept$/, (w) => { const l = w.invited.look; if (l === 'staff') w.user.isAdmin = true; else Object.assign(w.user.card!, { tier: l, given: l, inviter: w.invited.by }); return {}; }],
  ['GET', /^\/admin\/staff$/, (w) => w.staff],
  ['POST', /^\/admin\/staff\/end$/, (w, _, b) => { w.staff.items = w.staff.items.filter((x) => x.id !== b.id); if (b.id === me.id) w.user.isAdmin = false; return {}; }],
  ['POST', /^\/admin\/spare$/, () => ({ key: `drip_spare_${SECRET}` })],
  ['POST', /^\/pay\/\w+\/card$/, (w, _, b) => { if (b.cvv !== w.cvv) no('card'); const back = location.href.split('#')[0] + '#'; Object.assign(w.pay, { status: 'paid', mine: true, back }); return { back }; }],
  ['GET', /^\/users$/, (w, m) => { const q = new URLSearchParams(m.input.split('?')[1]).get('q') ?? ''; return { items: [mori, lan, kite, dou, nan].filter((u) => u.username.startsWith(q) && !w.blocks.some((x) => x.id === u.id)) }; }],
  ['GET', /^\/blocks$/, (w) => ({ items: w.blocks })],
  ['POST', /^\/blocks$/, (w, _, b) => { const u = [mori, lan, kite, dou, nan].find((x) => x.username === b.username.replace(/^@/, '')) ?? no('missing', 404); if (!w.blocks.some((x) => x.id === u.id)) w.blocks.unshift({ id: u.id, username: u.username, avatar: u.avatar }); return {}; }],
  ['DELETE', /^\/blocks\/(\d+)$/, (w, m) => { w.blocks = w.blocks.filter((x) => String(x.id) !== m[1]); return {}; }],
  ['GET', /^\/merchant$/, (w) => w.merchant],
  ['POST', /^\/merchant$/, (w, _, b) => { w.merchant.pid = b.pid; return {}; }],
  ['DELETE', /^\/merchant$/, (w) => { w.merchant.pid = null; return {}; }],
  ['GET', /^\/connect$/, (w) => w.connect],
  ['POST', /^\/keys$/, (w, _, b) => { w.connect.keys.unshift({ id: `k${Math.random()}`, name: b.name, tail: 'demo', limit: b.limit, at: ago(0), usedAt: null }); return { key: `drip_${SECRET}` }; }],
  ['POST', /^\/tokens$/, (w, _, b) => { w.connect.tokens.unshift({ id: `t${Math.random()}`, name: b.name, tail: 'demo', limit: b.limit, usedAt: null }); return { token: `drip_pat_${SECRET}` }; }],
  ['POST', /^\/(keys|tokens)\/(.+)$/, (w, m, b) => { const k = w.connect[m[1] as 'keys' | 'tokens'].find((x) => x.id === m[2]); if (k) k.limit = b.limit && Number(b.limit).toFixed(2); return {}; }],
  ['DELETE', /^\/(keys|tokens)\/(.+)$/, (w, m) => { const l = w.connect[m[1] as 'keys' | 'tokens']; l.splice(l.findIndex((x) => x.id === m[2]), 1); return {}; }],
  ['GET', /^\/apps\/\w+\/orders$/, (w) => ({ items: w.orders })],
  ['POST', /^\/apps\/\w+\/notify\/\w+$/, (w) => { Object.assign(w.orders[1], { notified: true, note: null, retrying: false }); return { ok: true, note: null }; }],
  ['POST', /^\/apps\/\w+\/refund\/\w+$/, (w) => { w.user.claims = []; w.user.notices = []; return {}; }],
  ['POST', /^\/claims\/\w+\/refuse$/, (w) => { w.user.claims = []; return {}; }],
  ['POST', /^\/apps\/\w+\/secret$/, () => ({ secret: SECRET })],
  ['POST', /^\/apps$/, (w, _, b) => { w.connect.apps.unshift({ ...b, pid: 'drip_a_new', paid: 0, sum: '0.00', sumLdc: null }); return { pid: 'drip_a_new', secret: SECRET }; }],
  ['POST', /^\/apps\/(\w+)$/, (w, m, b) => { Object.assign(w.connect.apps.find((a) => a.pid === m[1]) ?? {}, b); return {}; }],
  ['DELETE', /^\/apps\/(\w+)$/, (w, m) => { w.connect.apps = w.connect.apps.filter((a) => a.pid !== m[1]); return {}; }],
  ['GET', /^\/pay\/\w+$/, (w) => w.pay],
  ['POST', /^\/pay\/\w+$/, (w) => { const off = w.pay.promo ? '0.88' : null; w.user.balance = add(w.user.balance, Number(off ?? 0) - Number(w.pay.amount)); const back = location.href.split('#')[0] + '#'; Object.assign(w.pay, { status: 'paid', mine: true, back, canDispute: true, off }); return { back, off, balance: w.user.balance }; }],
  ['POST', /^\/pay\/\w+\/(ldc|topup)$/, (w, m) => { Object.assign(w.pay, { status: 'paid', via: m[1] === 'ldc' ? 'ldc' : 'drip', mine: true, back: location.href.split('#')[0] + '#' }); return { id: 'demo', action: '', fields: {} }; }],
  ['POST', /^\/pay\/\w+\/dispute$/, (w, _, b) => { w.pay.dispute = { reason: b.reason, end: null, reply: null, due: later(7 * 1440) }; w.pay.canDispute = false; return {}; }],
  ['DELETE', /^\/pay\/\w+\/dispute$/, (w) => { w.pay.dispute!.end = 'withdrawn'; return {}; }],
  ['GET', /^\/admin\/overview$/, (w) => w.admin.overview],
  ['GET', /^\/admin\/users$/, (w, m) => { const s = new URLSearchParams(m.input.split('?')[1]), q = s.get('q') ?? ''; return { items: w.admin.users.filter((u) => (!s.get('banned') || u.banned) && (u.username.includes(q) || String(u.id) === q)) }; }],
  ['POST', /^\/admin\/ban$/, (w, _, b) => { w.admin.users.find((x) => x.id === b.userId)!.banned = b.reason === null ? null : { reason: b.reason }; return {}; }],
  ['GET', /^\/admin\/ledger$/, (w) => ({ items: w.admin.ledger })],
  ['POST', /^\/admin\/adjust$/, (w, _, b) => { const u = w.admin.users.find((x) => x.id === b.userId)!; const n = add(u.balance, Number(b.amount)); if (Number(n) < 0) no('balance'); u.balance = n; return { balance: n }; }],
  ['GET', /^\/admin\/letters$/, (w) => w.admin.letters],
  ['GET', /^\/admin\/disputes$/, (w) => ({ items: w.admin.disputes })],
  ['POST', /^\/admin\/disputes\/(\w+)$/, (w, m) => { if (m[1] === 'rejected') w.admin.disputes = []; else w.admin.disputes[0].released = !w.admin.disputes[0].released; return {}; }],
  ['GET', /^\/admin\/merchant$/, (w) => w.admin.merchant],
  ['POST', /^\/admin\/merchant$/, (w, _, b) => { const { secret: _s, ...m } = b; return Object.assign(w.admin.merchant, m); }],
  ['POST', /^\/admin\/withdraw\/\w+$/, (w) => { w.admin.merchant.stuck = []; return w.admin.merchant; }],
  ['POST', /^\/admin\/merchant\/test$/, () => ({ ok: true, why: null })],
];

export function serve(w: World) {
  const signedIn = w.user.user ? w.user : fresh().user;
  demo.login = () => { w.user = signedIn; };
  demo.answer = async (method, path, body) => {
    await wait(method === 'GET' ? 60 : 350);
    const [bare] = path.split('?');
    for (const [m, re, f] of RULES) {
      const hit = m === method ? re.exec(bare) : null;
      if (hit) { hit.input = path; return f(w, hit, body ?? {}); }
    }
    return no('missing', 404);
  };
  // 实时: somebody else keeps grabbing while the page is open.
  const crowd = [nan, mori, kite, lan, dou];
  window.WebSocket = class {
    onmessage: ((e: { data: string }) => void) | null = null; onopen: (() => void) | null = null; onclose: (() => void) | null = null;
    timer = setInterval(() => {
      const p = w.packet, who = crowd.find((c) => c.username !== p?.sender.username && !p?.takers.some((x) => x.username === c.username));
      if (!p || !w.live || p.over || p.paused || p.left < 2 || !who || +new Date(p.openAt) > Date.now()) return;
      p.left--;
      const t = { username: who.username, avatar: who.avatar, amount: (0.3 + Math.random() * 3).toFixed(2), at: new Date().toISOString(), ms: Date.now() - +new Date(p.openAt) };
      p.takers = [t, ...p.takers];
      this.onmessage?.({ data: JSON.stringify({ left: p.left, taker: t }) });
    }, 3500);
    close() { clearInterval(this.timer); }
  } as any;
}
