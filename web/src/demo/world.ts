// The server the preview talks to: a handful of made-up people and amounts in memory. It behaves like the real one
// where a screen shows a difference (a wrong 口令, the last share, a refund) and forgets everything on reload.
import { ApiError, demo, type Claim, type Credit, type Me, type Notice, type Packet, type SquareItem } from '../lib/api';
import type { Rank, RankPlace } from '../lib/api';
import { drawn, sealOf } from '../../../worker/draw';
import type { Contest } from '../lib/contest';
import { valuesOf, type Param, type Referee, type RefereePage, type Riddle } from '../lib/riddle';
import guessSource from '../samples/guess-number/judge.js?raw';
import guessTests from '../samples/guess-number/tests.json?raw';
import bombPage from '../samples/number-bomb/page.html?raw';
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
  sender: mori, mine: null, takers: TAKERS, raise: { on: !over.over, everyone: true, each: over.kind === 'equal' ? '2.50' : null }, raised: '0.00', raises: [], seals: (over.kind ?? 'lucky') === 'lucky' ? [{ n: 0, seal: '' }] : [],
  fastest: { username: dou.username, avatar: dou.avatar, amount: '6.05', ms: 1840 }, luckiest: { username: dou.username, avatar: dou.avatar, amount: '6.05', ms: 1840 },
  unluckiest: { username: lan.username, avatar: lan.avatar, amount: '0.42', ms: 61200 }, slowest: null, twins: [], ...over,
});
/** Really drawn from this seed, so that the preview can be checked like a real one. */
const PROOF = '00000000-0000-4000-8000-0000000000aa', SEEDS = ['3c'.repeat(32), '7e'.repeat(32)];
const batch = async (n: number, total: number, count: number) => ({ n, total, count, step: 1, seal: await sealOf(PROOF, n, SEEDS[n]), seed: SEEDS[n], shares: (await drawn({ packet: PROOF, n, total, count, step: 1, rule: { name: 'double' } }, SEEDS[n])).map((amount, i) => ({ amount, who: [dou, kite, lan, me, nan, mori][i + n * 4].username })) });
/** The 红包 those make, all taken. */
export const drawnOut = (): Partial<Packet> => ({ ...done(), mine: '3.77', takers: [taker(mori, '7.96', 1), taker(nan, '0.04', 2), taker(me, '3.77', 3), taker(lan, '1.54', 4), taker(kite, '5.56', 4), taker(dou, '1.13', 5)],
  fastest: king(dou, '1.13', 1840), luckiest: king(kite, '5.56', 5200), unluckiest: king(nan, '0.04', 247000), slowest: king(nan, '0.04', 247000), twins: [], seals: [{ n: 0, seal: '' }, { n: 1, seal: '' }],
  raised: '8.00', raises: [{ n: 1, username: lan.username, avatar: lan.avatar, amount: '8.00', count: 2, at: ago(3) }] });
const place = (p: { username: string; avatar: string } | null, i: number, amount: string, n: number): RankPlace => ({ place: i, me: p?.username === me.username, username: p?.username ?? null, avatar: p?.avatar ?? null, amount, n });
const extra = (n: number) => ({ username: ['tide', 'sora_no_oto', 'maple', 'chestnut', 'halo'][n], avatar: face(['#7ad7c0', '#ffd166', '#f28482', '#b08968', '#9d8df1'][n], ['#2a9d8f', '#e09f3e', '#c1454a', '#6f4e37', '#5a45c9'][n], 'TSMCH'[n]) });
const RANK: Rank = {
  hidden: false,
  sent: { people: 9, mine: null, items: [place(mori, 1, '312.40', 21), place(lan, 2, '188.00', 9), place(me, 3, '143.88', 12), place(kite, 4, '96.60', 7), place(null, 5, '80.00', 2), place(extra(0), 6, '42.10', 5), place(extra(1), 7, '18.00', 3), place(extra(2), 8, '6.66', 1), place(extra(3), 9, '1.00', 1)] },
  got: { people: 61, mine: place(me, 57, '3.18', 2), items: [place(dou, 1, '61.27', 31), place(kite, 2, '58.90', 28), place(nan, 3, '40.02', 19), place(extra(4), 4, '33.33', 14), place(null, 5, '29.10', 17), place(lan, 6, '12.72', 8)] },
};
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
  item(CODE, '冬至快乐，见者有份', 'mori', '20.00', 8, 5), item('code0001', '最短的回文判断', 'mori', '30.00', 3, 3, { kind: 'code', cover: 'night' }), item('kite0001', '周末愉快', 'kite', '6.66', 6, 2, { kind: 'equal' }),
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

const seen = (id: string, answer: string, say: string, min: number, amount: string | null = null) => ({ id, answer, lang: null, state: 'done' as const, why: null, say, added: amount ?? '0.00', pending: '0.00', settled: !!amount, amount, at: ago(min), ahead: null });
const PARAMS: Param[] = [
  { key: 'max', label: '最大', hint: '从 1 猜到这个数', type: 'integer', min: 2, max: 1000000, default: 100 }, { key: 'answer', label: '答案', hint: '1 到最大之间', type: 'integer', min: 1, max: 1000000, revealAtEnd: true },
  { key: 'tries', label: '每人最多猜几次', type: 'integer', min: 1, max: 100, default: 5 }, { key: 'winners', label: '几个人能领', hint: '奖池按这么多份平均分', type: 'integer', min: 1, max: 1000, default: 5 }, { key: 'back', label: '还想再用的口令', type: 'text', required: false, revealAtEnd: true },
];
const G = '00000000-0000-4000-8000-000000000001';
const ref = (n: number, name: string, about: string, u: { username: string; avatar: string | null }, more: Partial<Referee> = {}): Referee => ({ id: G.slice(0, -1) + n, name, about, author: { username: u.username, avatar: u.avatar }, open: true, listed: true, picked: false, down: false, n: 1, takes: 'text', page: false, params: 2, used: 3, judged: 214, paid: 31, ...more });
const REFEREES = () => [
  ref(1, '猜数字', '猜 1 到最大值之间的整数，猜中的领一份', mori, { n: 3, picked: true, params: 5, used: 12, judged: 1840, paid: 57 }), ref(2, '数字炸弹', '1 到最大里藏一颗炸弹，大家轮流猜，踩中的领一份', lan, { page: true, picked: true, used: 9, judged: 960 }), ref(3, '刮刮乐', '5×5 的卡，每人刮一格，刮到奖的领那一格的钱', kite, { page: true, params: 1, used: 4, judged: 133, paid: 18 }),
  ref(4, '最短的代码', '打印对了就能领，每个都要比前面的短', dou, { takes: 'code', judged: 88, paid: 9 }), ref(5, '每日一题', '一天一道题，当天答对的领，每天有名额', nan, { params: 3, used: 2, judged: 61, paid: 12 }), ref(6, '限时口令', '口令按时间轮换，只有当时的口令算数', mori, { params: 4, used: 1, judged: 40, paid: 6 }),
];
export const riddle = (over: Partial<Riddle> = {}): Riddle => ({
  id: 'demo', page: '', note: '答案在帖子里藏着，每次会告诉你大了还是小了。', referee: { id: G, name: '猜数字', author: 'mori', n: 3 }, takes: 'text', prompt: '猜一个整数', params: PARAMS.filter((p) => p.key !== 'back').map((p) => ({ key: p.key, label: p.label, type: p.type, when: p.key === 'answer' ? 'end' as const : 'now' as const })), values: { max: 1000, tries: 10, winners: 5 },
  seal: '9f3c2a7e41b8d05c6e1f0a94b7d2c83e5a6f19047cbd32e8f1a0956b4dc7e213', seedSeal: '41d0c7b95e2f8a63d1907cbe54fa3e218b6d0f72c9a4e85137fd26ba0c91e4d8', opened: null, source: guessSource, site: null, lang: 'js', network: null, paused: false, raise: null, raised: '0.00', raises: [], over: false, judged: 23, waiting: 0, people: 9, judge: true, broken: false, wrong: null, unclaimed: '12.00', view: null, notes: [],
  me: { param: null, unpaid: null, pending: '0.00', settled: false, paid: null, view: null }, mine: [seen('t2', '600', '大了，还能猜 8 次', 1), seen('t1', '500', '小了，还能猜 9 次', 2)], ...over,
});
const FIELD = { max: 100, bombs: 5, low: 23, high: 71, guessed: [12, 22, 72, 88, 40], round: 2 };
export const bomb = (): Riddle => riddle({ page: bombPage, note: '1 到最大里藏着一颗炸弹，大家轮流猜，猜过的数和安全区间都公开。踩中的领一份，接着埋下一颗。', referee: { id: G.slice(0, -1) + '2', name: '数字炸弹', author: 'lan_tian', n: 1 }, seal: null, params: [{ key: 'max', label: '最大', type: 'integer', when: 'now' }, { key: 'bombs', label: '几颗炸弹', type: 'integer', when: 'now' }], values: { max: 100, bombs: 5 }, unclaimed: '16.00',
  view: { summary: '第 2 颗炸弹 · 安全区间 23–71', data: FIELD, at: ago(1) }, notes: [{ n: 9, text: '猜 40，安全', at: ago(1), username: 'kite', avatar: kite.avatar }, { n: 8, text: '踩中了 57，领到 4.00', at: ago(4), username: 'doudou', avatar: dou.avatar }], mine: [] });
/** 527, as the preview says. */
const guess = (a: string) => { const x = Number(a); return !Number.isInteger(x) ? { ok: false, say: '请输入 1 到 1000 之间的整数' } : x === 527 ? { ok: true, say: '猜中了！' } : { ok: false, say: `${x > 527 ? '大了' : '小了'}，还能猜 7 次` }; };
export type World = ReturnType<typeof fresh>;
export const fresh = () => ({
  user: { user: me, balance: '67.94', canMint: false, isAdmin: false, owed: null, held: null, notices: [], claims: [], disputes: 0, letters: 'on', card: { number: '025438176042', tier: 'drip', given: 'drip', greeted: true, cvv: true, locked: null, inviter: null, since: '2026-12-22T04:00:00Z' }, features: ['cover', 'page'] } as Me,
  riddle: riddle(), flags: { write: 'max', riddle: 'pro', contest: 'max', cover: 'all', link: 'pro', face: 'pro', page: 'all' } as Record<string, string>, trial: null as unknown, referees: REFEREES(),
  points: { items: [{ id: 'star', name: '星星', unit: '星星', step: '1', url: 'https://stars.example.com/hb', on: true, used: 4, tested: ['错的密钥要被认出来', '查余额', '没发过的单查不到', '发一个最小单位', '同一单再发，不会转两次'].map((name) => ({ name, ok: true, said: '' })), testedAt: ago(900) }] },
  cvv: '306184', invites: [] as Invite[], invited: { look: 'pro' as Look, by: 'lan_tian', stand: 'ok' as string | null },
  staff: { items: [{ id: 1, username: me.username, avatar: me.avatar, owner: true, me: true, since: null as string | null, by: null as string | null }, { id: 5, username: dou.username, avatar: dou.avatar, owner: false, me: false, since: ago(2900), by: me.username }],
    log: [{ id: 3, user: 'doudou', what: 'POST ban', body: '{"userId":6,"reason":"小号刷红包"}', status: 200, at: ago(55) }, { id: 2, user: 'yuki', what: 'POST merchant', body: '{"pid":"demo-client-id","secret":"***"}', status: 200, at: ago(700) }, { id: 1, user: 'doudou', what: 'POST adjust', body: '{"userId":4,"amount":"-900","reason":"扣错了"}', status: 409, at: ago(1400) }] },
  contest: race(), judges: { waiting: 2, news: '判得更快了', items: [{ id: 'j2', name: 'VM-0-7-ubuntu', pair: '4172' as string | null, online: false, seenAt: null as string | null, done: 0, update: null as string | null, note: null as string | null }, { id: 'j1', name: 'shanghai', pair: null, online: true, seenAt: ago(0.5), done: 318, update: 'new', note: null, root: true }] },
  rank: RANK, packet: packet() as Packet | null, share: '2.68', live: false, square: SQUARE, ledger: LEDGER, more: false, credit,
  sent: [{ ...item(CODE, '谢谢大家', 'yuki', '20.00', 8, 5), over: false, amount: null as string | null, at: ago(45) }, { ...item('nanf0001', '手慢无', 'yuki', '5.00', 5, 2), over: true, amount: null, at: ago(1500) }, { ...item('lant0001', '晚安', 'yuki', '8.88', 8, 0), over: true, amount: null, at: ago(4300) }],
  got: [{ ...item('kite0001', '周末愉快', 'kite', '6.66', 6, 2, { cover: 'wine' }), over: false, amount: '2.35' as string | null, at: ago(6) }, { ...item('lant0002', '新站开张，来踩踩', 'lan_tian', '100.00', 50, 31, { currency: 'ldc' }), over: false, amount: '1.72', at: ago(900) }],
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
  pay: { name: '一个月会员', amount: '5.00', app: '小店', site: 'shop.example', owner: { username: lan.username, avatar: lan.avatar }, status: 'unpaid', expired: false, cancelled: false, still: true, home: 'https://shop.example/', mine: false, own: false, promo: null as string | null, off: null as string | null, noPromo: null as string | null, back: null as string | null, via: 'drip', ldc: false, topUp: null as null | { need: string; gross: string }, canDispute: false, dispute: null as null | { reason: string; end: 'withdrawn' | 'refused' | 'refunded' | null; reply: string | null; due: string } },
  admin: {
    overview: { users: 109, usersToday: 12, packets: 38, packetsLive: 4, grabsToday: 57, inWallets: '1204.36', inPackets: '88.20', issued: '1292.56', keep: { total: '1348.31', available: '1200.00', wallets: '1204.36', packets: '88.20', sending: '43.00', disputed: '12.75', owed: '3.20' }, purse: null as null | { trouble: null | 'login' | 'shield' | 'other' | 'down' | 'silent'; heardAt: string; readAt: string; available: string; soon: string; free: string; short: boolean } },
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
  ['GET', /^\/admin\/judges\/\w+\/shell$/, () => ({ items: [{ id: 'o2', cmd: 'systemctl is-active drip-judge', out: 'active\n', code: 0, state: 'done', at: ago(3) }, { id: 'o1', cmd: 'df -h /', out: 'Filesystem      Size  Used Avail Use% Mounted on\n/dev/vda2        40G   11G   27G  29% /\n', code: 0, state: 'done', at: ago(8) }] })],
  ['POST', /^\/admin\/judges\/\w+\/shell$/, () => ({})],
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
  ['GET', /^\/packets\/\w+\/proof$/, async (w) => { const over = w.packet!.over || !w.packet!.left, all = [await batch(0, 1200, 4), await batch(1, 800, 2)]; return { id: PROOF, rule: 'double', spread: null, batches: all.map((b) => (over ? b : { ...b, seed: null, shares: null })) }; }],
  ['GET', /^\/page\/check/, (_, m) => ({ url: '', shows: m.input.includes('no.example') ? 'no' : 'yes' })], ['POST', /^\/admin\/pages\/\w+$/, (w, _, b) => { w.packet!.pageStopped = b.stop; return { stopped: b.stop }; }],
  ['GET', /^\/rank/, (w) => w.rank], ['POST', /^\/rank$/, (w, _, b) => { w.rank = { ...w.rank, hidden: b.hidden }; return { hidden: b.hidden }; }],
  ['POST', /^\/packets\/\w+\/resume$/, (w) => { Object.assign(w.packet!, { paused: false, pausedWhy: null, unpaid: 0 }); return { paused: null, unpaid: 0, tried: 1 }; }],
  ['POST', /^\/packets$/, (w, _, b) => {
    if (b.currency !== 'ldc') w.user.balance = add(w.user.balance, -Number(b.total));
    w.packet = packet({ title: b.title, total: Number(b.total).toFixed(2), count: b.count, left: b.count, kind: b.kind, cover: b.cover, rule: b.kind === 'lucky' ? b.rule ?? 'double' : null, spread: b.spread ?? null, currency: b.currency, sender: me, isSender: true, takers: [], fastest: null, luckiest: null, unluckiest: null, openAt: b.openAt ?? new Date().toISOString(), hasPassword: b.passwords.length > 0, passwordCount: b.passwords.length, minLevel: b.minLevel, tokensOk: b.tokensOk, checks: [...b.checks] });
    return { code: CODE, again: false };
  }],
  ['GET', /^\/mine$/, (w, m) => { const items = m.input.includes('kind=got') ? w.got : w.sent; return { items, more: false, sum: !items.length ? { n: 0, drip: '0.00', ldc: '0.00' } : m.input.includes('kind=got') ? { n: 27, drip: '86.40', ldc: '12.72' } : { n: 12, drip: '143.88', ldc: '0.00' } }; }],
  ['GET', /^\/wallet\/ledger$/, (w, m) => m.input.includes('before=') ? { items: [], more: false } : { items: w.ledger, more: w.more }],
  ['GET', /^\/credit$/, (w) => w.credit],
  ['POST', /^\/credit\/withdraw$/, (w, _, b) => { w.user.balance = add(w.user.balance, -Number(b.amount)); return { status: 'done', note: null, net: (Number(b.amount) * 0.86).toFixed(2) }; }],
  ['POST', /^\/credit\/check\/\w+$/, async (w) => { await new Promise((ok) => setTimeout(ok, 900)); w.user.balance = add(w.user.balance, 43); return { status: 'done' }; }],
  ['POST', /^\/credit\/deposit$/, () => no('off')],
  ['POST', /^\/letters$/, () => ({})], ['POST', /^\/tell$/, (w, _, b) => { w.user.tell = b.on; return {}; }],
  ['GET', /^\/next$/, (w) => ({ items: w.square.filter((x) => x.left > 0 && x.code !== CODE).slice(1, 4) })],
  ['POST', /^\/card\/greeted$/, (w) => { w.user.card!.greeted = true; return {}; }],
  ['POST', /^\/card\/sign$/, (w, _, b) => { const sign = b.png ? `data:image/png;base64,${b.png}` : null; w.user.card!.sign = sign; return { sign }; }],
  ['POST', /^\/card\/cvv$/, (w, _, b) => { if (b.fresh) { w.cvv = String(Math.random()).slice(2, 8); w.user.card!.locked = null; } return { cvv: w.cvv }; }],
  ['POST', /^\/card\/tier$/, (w, _, b) => { w.user.card!.tier = b.tier; return {}; }],
  ['GET', /^\/card\/\d+$/, () => mori],
  ['POST', /^\/transfer$/, (w, _, b) => { const n = add(w.user.balance, -Number(b.amount)); if (Number(n) < 0) no('balance'); w.user.balance = n; w.ledger = [{ id: Date.now(), delta: `-${Number(b.amount).toFixed(2)}`, after: n, kind: 'transfer_out', at: ago(0), title: null, code: null, order: null, note: `@${[mori, lan, kite, dou, nan].find((u) => u.id === b.to)?.username}${b.remark ? `（${b.remark}）` : ''}` } as any, ...w.ledger]; return { balance: n }; }],
  ['POST', /^\/card\/face$/, (w, _, b) => { w.user.card!.face = b.face; return {}; }],
  ['GET', /^\/admin\/flags$/, (w) => ({ items: w.flags })],
  ['POST', /^\/admin\/flags$/, (w, _, b) => { w.flags = { ...w.flags, [b.name]: b.level }; return { items: w.flags }; }],
  ['GET', /^\/contests\/open$/, () => ({ open: true })],
  ['GET', /^\/riddles\/ready$/, () => ({ open: true })],
  ['GET', /^\/referees$/, (w, m) => ({ items: m.input.includes('tab=picked') ? w.referees.filter((r) => r.picked) : m.input.includes('tab=mine') ? [ref(7, '接龙', '说一个跟上一个首尾相接的词', me, { listed: false, open: false, n: 2, used: 0, judged: 0, paid: 0, params: 1 })] : w.referees })],
  ['GET', /^\/referees\/[\w-]+$/, (w, m): RefereePage => { const own = m.input.endsWith('7'), r = own ? ref(7, '接龙', '说一个跟上一个首尾相接的词', me, { listed: false, open: false, n: 2, used: 0, judged: 0, paid: 0, params: 1 }) : w.referees.find((x) => m.input.includes(x.id)) ?? w.referees[0]; return { ...r, own, downWhy: null, at: ago(9000), source: guessSource, tests: own ? guessTests : null, pageSource: null, from: null, decl: { params: PARAMS, never: ['back'], rules: { prompt: '猜一个整数' }, check: true, explain: true, takes: 'text' }, versions: [{ n: 3, at: ago(900), used: 8 }, { n: 2, at: ago(6000), used: 3 }, { n: 1, at: ago(9000), used: 1 }], packets: [{ code: CODE, title: '猜数字', total: '20.00', cover: 'night', sender: 'mori', over: false }, { code: 'kite0001', title: '猜我的幸运数字', total: '8.88', cover: 'gold', sender: 'kite', over: true }] }; }],
  ['POST', /^\/referees$/, (w, _, b) => { const bad = !/export (?:async )?function judge/.test(b.source); w.trial = bad ? { ok: false, problems: ['judge.js 没有导出 judge 函数'], runs: [] } : { ok: true, problems: [], runs: (JSON.parse(b.tests).tests as any[]).map((x) => ({ name: x.name, passed: true, problem: null, logs: [] })), id: b.dry ? null : G, n: 1 }; return { id: 'demo' }; }],
  ['POST', /^\/(?:admin\/)?referees\/.+$/, () => ({ ok: true })],
  ['POST', /^\/riddles\/(fill|try|open)$/, (w, [, k], b) => { const v = valuesOf(PARAMS, b.params) as any, x = b.params, wrong = x.answer > x.max ? [{ key: 'answer', message: `答案不能大于最大（${x.max}）` }] : []; w.trial = k === 'open' ? (wrong.length ? { problems: wrong } : { ok: true }) : k === 'fill' ? { problems: wrong, hints: { winners: `每份 ${(Number(b.total) / (x.winners || 1)).toFixed(2)}` }, warnings: {}, summary: [`最多 ${x.winners} 个人能领`] } : Number(b.input) === x.answer ? { added: Math.floor((Number(b.total) * 100) / x.winners), settled: true, message: '猜中了！', view: null, own: null, logs: [] } : { added: 0, settled: false, message: Number(b.input) > x.answer ? '大了，还能猜 4 次' : '小了，还能猜 4 次', view: null, own: null, logs: [] }; void v; return { id: 'demo' }; }],
  ['GET', /^\/trials\/\w+$/, (w) => ({ state: 'done', result: w.trial })],
  ['POST', /^\/riddles$/, (w, _, b) => { w.user.balance = add(w.user.balance, -Number(b.total)); w.packet = packet({ kind: 'riddle', rule: null, title: b.title, total: b.total, count: 1, left: 1, cover: b.cover, sender: me, isSender: true, takers: [], fastest: null, luckiest: null, unluckiest: null }); w.riddle = riddle({ note: b.note, unclaimed: b.total, judged: 0, people: 0, mine: [], me: null, values: { ...w.riddle.values, answer: 527 } }); return { code: CODE }; }],
  ['GET', /^\/riddles\/\w+/, (w) => w.riddle],
  ['POST', /^\/riddles\/\w+\/tries$/, (w, _, b) => {
    const e = { ...seen(`t${Date.now()}`, b.answer, '', 0), state: 'running' as 'running' | 'done', say: null as string | null }; w.riddle.mine = [e as any, ...w.riddle.mine];
    setTimeout(() => {
      const x = Number(b.answer);
      if (w.riddle.page) { const f = w.riddle.view!.data as typeof FIELD; f.guessed = [...f.guessed, x]; if (x < 57) f.low = Math.max(f.low, x + 1); else f.high = Math.min(f.high, x - 1); w.riddle = { ...w.riddle, view: { summary: `第 2 颗炸弹 · 安全区间 ${f.low}–${f.high}`, data: { ...f }, at: ago(0) }, judged: w.riddle.judged + 1, notes: [{ n: Date.now(), text: `猜 ${x}，安全`, at: ago(0), username: me.username, avatar: me.avatar }, ...w.riddle.notes] }; Object.assign(w.riddle.mine[0], { state: 'done', say: `安全，炸弹在 ${f.low} 到 ${f.high} 之间` }); return; }
      const g = guess(b.answer), p = w.packet!; Object.assign(e, { state: 'done', say: g.say, ...(g.ok ? { added: '4.00', amount: '4.00', settled: true } : {}) }); w.riddle.judged++;
      if (g.ok) { p.mine = '4.00'; w.riddle.me = { param: null, unpaid: null, pending: '0.00', settled: true, paid: '4.00', view: null }; w.riddle.unclaimed = add(w.riddle.unclaimed, -4); p.takers = [{ username: me.username, avatar: me.avatar, amount: '4.00', at: new Date().toISOString() }, ...p.takers]; w.user.balance = add(w.user.balance, 4); }
    }, 500);
    return { id: e.id };
  }],
  ['GET', /^\/invites$/, (w) => ({ may: w.user.isAdmin ? (['pro', 'max', 'staff'] as const).map((look) => ({ look, left: null })) : w.user.card!.tier === 'max' ? [{ look: 'pro', left: 7 }, { look: 'max', left: 2 }] : w.user.card!.tier === 'pro' ? [{ look: 'pro', left: 3 - w.invites.reduce((n, x) => n + (x.ended ? x.taken.length : x.most), 0) }] : [], items: w.invites })],
  ['POST', /^\/invites$/, (w, _, b) => { const x: Invite = { id: `i${Date.now()}`, look: b.look, who: b.who, most: b.most, endsAt: Date.now() + b.minutes * 60_000, ended: false, link: 'https://drip.abnt.it/i/demo2345demo2345', taken: [] }; w.invites = [x, ...w.invites]; return x; }],
  ['POST', /^\/invites\/(\w+)\/time$/, (w, m, b) => { w.invites.find((x) => x.id === m[1])!.endsAt = Date.now() + b.minutes * 60_000; return {}; }],
  ['POST', /^\/invites\/(\w+)\/end$/, (w, m) => { w.invites.find((x) => x.id === m[1])!.ended = true; return {}; }],
  ['GET', /^\/invites\/\w+$/, (w) => w.invited],
  ['POST', /^\/invites\/\w+\/accept$/, (w) => { const l = w.invited.look; if (l === 'staff') w.user.isAdmin = true; else Object.assign(w.user.card!, { tier: l, given: l, inviter: w.invited.by }); return {}; }],
  ['GET', /^\/admin\/staff$/, (w) => w.staff],
  ['POST', /^\/admin\/staff\/end$/, (w, _, b) => { w.staff.items = w.staff.items.filter((x) => x.id !== b.id); if (b.id === me.id) w.user.isAdmin = false; return {}; }],
  ['GET', /^\/points$/, () => ({ items: [{ id: 'star', name: '星星', unit: '星星', step: 100, host: 'stars.example.com', account: null }] })],
  ['POST', /^\/points\/\w+\/key$/, () => ({ account: me.username, available: '3200' })],
  ['GET', /^\/admin\/points$/, (w) => w.points], ['POST', /^\/admin\/points/, (w) => w.points],
  ['POST', /^\/packets\/\w+\/raise$/, (w, _, b) => {
    const p = w.packet!, n = Number(b.amount), to = p.kind === 'riddle' ? w.riddle : p, x = { n: (to.raises?.length ?? 0) + 1, username: me.username, avatar: me.avatar, amount: b.amount, count: b.count ?? null, at: new Date().toISOString() };
    if (n > Number(w.user.balance)) no('balance');
    p.total = add(p.total, n); p.count += b.count ?? 0; p.left += b.count ?? 0; w.user.balance = add(w.user.balance, -n);
    Object.assign(to, { raised: add(to.raised, n), raises: [x, ...(to.raises ?? [])] }); if (p.kind === 'riddle') w.riddle.unclaimed = add(w.riddle.unclaimed, n);
    return { total: p.total };
  }],
  ['POST', /^\/packets\/\w+\/collect$/, () => ({ pay: 'failed', note: '收款人不存在' })],
  ['POST', /^\/admin\/purse$/, () => ({ key: `drip_purse_${SECRET}` })],
  ['DELETE', /^\/admin\/purse$/, (w) => { w.admin.overview.purse = null; return {}; }],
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
  ['POST', /^\/pay\/\w+\/cancel$/, (w, _, b) => { w.pay.cancelled = w.pay.expired = !b.undo; return {}; }],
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
