import { t } from '../lib/i18n.svelte';
import { oops } from '../lib/state.svelte';
import type { Oops } from '../lib/oops';
import { contest, done, CLAIM, CODE, INVITES, NOTICE, PASSWORD, PAY_ID, PEOPLE, ago, later, packet, type World } from './world';

export type Scene = { id: string; name: string; path: string; set?: (w: World) => void; /** Clicked in turn once the page is there. */ click?: string[] };
export type Group = { name: string; scenes: Scene[] };

const out = (w: World) => { w.user = { user: null }; };
const fail = (o: Oops) => (w: World) => { if (o.kind !== 'offline' && o.kind !== 'server') w.user = { user: null }; oops.now = o; };
const boss = (w: World) => { w.user.isAdmin = true; w.user.disputes = 1; };
const mineSender = { isSender: true, sender: PEOPLE.me };
const R = `/r/${CODE}`, P = `/pay/${PAY_ID}`;
const I = '/i/demo2345demo2345';
const card = (tier: 'pro' | 'max') => (w: World) => { Object.assign(w.user.card!, { tier, given: tier, inviter: 'lan_tian' }); };
const tab = (n: number) => `.seg [role=radio]:nth-of-type(${n})`;

/** Built when asked, so the names come in the language of the moment. */
export const groups = (): Group[] => [
  { name: t('首页和菜单'), scenes: [
    { id: 'home', name: t('首页'), path: '/' },
    { id: 'home-out', name: t('首页，没登录'), path: '/', set: out },
    { id: 'menu', name: t('头像菜单'), path: '/', set: (w) => { w.user.isAdmin = true; }, click: ['button.me'] },
    { id: 'menu-out', name: t('设置，没登录'), path: '/', set: out, click: ['button.me'] },
    { id: 'square', name: t('广场'), path: '/square' },
    { id: 'square-empty', name: t('广场，空的'), path: '/square', set: (w) => { w.square = []; } },
  ] },
  { name: t('红包'), scenes: [
    { id: 'packet', name: t('能抢，有人在抢'), path: R, set: (w) => { w.live = true; } },
    { id: 'packet-password', name: t('要口令：{0}', PASSWORD), path: R, set: (w) => { w.packet = packet({ hasPassword: true, hint: '一楼最后一句' }); } },
    { id: 'packet-checks', name: t('人机验证'), path: R, set: (w) => { w.packet = packet({ checks: ['cap', 'turnstile', 'hcaptcha'], human: [{ kind: 'cap', key: null }, { kind: 'turnstile', key: null }, { kind: 'hcaptcha', key: null }] }); } },
    { id: 'packet-wait', name: t('还没开抢'), path: R, set: (w) => { w.packet = packet({ openAt: later(3), left: 8, takers: [], fastest: null, luckiest: null, unluckiest: null }); } },
    { id: 'packet-mine', name: t('抢到了'), path: R, set: (w) => { w.packet = packet({ mine: '3.18', left: 4 }); } },
    { id: 'packet-gone', name: t('抢完了'), path: R, set: (w) => { w.packet = packet(done()); } },
    { id: 'packet-double', name: t('抢完了，双冠王'), path: R, set: (w) => { w.packet = packet(done(true)); } },
    { id: 'packet-over', name: t('过期了'), path: R, set: (w) => { w.packet = packet({ over: true }); } },
    { id: 'packet-level', name: t('等级不够'), path: R, set: (w) => { w.packet = packet({ minLevel: 3, tooLow: true }); } },
    { id: 'packet-blocked', name: t('被发的人拉黑了'), path: R, set: (w) => { w.packet = packet({ blocked: true }); } },
    { id: 'packet-out', name: t('没登录'), path: R, set: out },
    { id: 'packet-sender', name: t('我发的'), path: R, set: (w) => { w.packet = packet({ ...mineSender, hasPassword: true, passwordCount: 3 }); } },
    { id: 'code', name: t('比代码，在比'), path: R, set: (w) => { Object.assign(w, contest()); } },
    { id: 'code-fuel', name: t('比代码，比指令数'), path: R, set: (w) => { Object.assign(w, contest({}, { score: 'fuel', board: w.contest.board.map((r, i) => ({ ...r, points: 61204411 * (i * i * 3 + 1) })) })); } },
    { id: 'code-over', name: t('比代码，结束了'), path: R, set: (w) => { Object.assign(w, contest({ over: true, expiresAt: ago(30) }, { settled: true, waiting: 0, mine: [] })); } },
    { id: 'packet-missing', name: t('找不到这个红包'), path: R, set: (w) => { w.packet = null; } },
    { id: 'ldc', name: t('LDC 红包'), path: R, set: (w) => { w.packet = packet({ currency: 'ldc', kind: 'equal', rule: null }); w.share = '2.50'; } },
    { id: 'ldc-late', name: t('LDC，等着补发'), path: R, set: (w) => { w.packet = packet({ currency: 'ldc', mine: '2.50', pay: 'failed', left: 4 }); } },
    { id: 'ldc-paused', name: t('LDC，我付不出去了'), path: R, set: (w) => { w.packet = packet({ ...mineSender, currency: 'ldc', paused: true, pausedWhy: '余额不足', unpaid: 1 }); } },
  ] },
  { name: t('发红包'), scenes: [
    { id: 'send', name: t('发雨额'), path: '/send' },
    { id: 'send-ldc', name: t('发 LDC，没配商户'), path: '/send', click: [tab(2)] },
    { id: 'send-out', name: t('没登录'), path: '/send', set: out },
    { id: 'mine', name: t('我发的'), path: '/mine' },
    { id: 'mine-got', name: t('我抢到的'), path: '/mine', click: [tab(2)] },
    { id: 'mine-empty', name: t('还没发过'), path: '/mine', set: (w) => { w.sent = []; w.got = []; } },
  ] },
  { name: t('雨额'), scenes: [
    { id: 'wallet', name: t('余额和流水'), path: '/wallet', set: (w) => { w.more = true; } },
    { id: 'card-first', name: t('第一次拿卡'), path: '/wallet', set: (w) => { w.user.card!.greeted = false; } },
    { id: 'card-pro', name: t('Pro 的卡和邀请'), path: '/wallet', set: card('pro') },
    { id: 'card-max', name: t('Max 的卡，背面'), path: '/wallet', set: card('max'), click: ['.box .turn'] },
    { id: 'card-down', name: t('退回普通版了'), path: '/wallet', set: (w) => { card('max')(w); w.user.card!.tier = 'drip'; } },
    { id: 'card-locked', name: t('CVV 被人试错了'), path: '/wallet', set: (w) => { w.user.card!.locked = later(48); } },
    { id: 'wallet-to', name: t('转给别人'), path: '/wallet', click: ['.acts button'] },
    { id: 'wallet-in', name: t('转入'), path: '/wallet', click: ['.acts button:nth-of-type(2)'] },
    { id: 'wallet-paid', name: t('转入刚到账'), path: '/wallet', set: () => { try { sessionStorage.setItem('drip.deposit', 'demo'); } catch {} } },
    { id: 'wallet-out', name: t('转出'), path: '/wallet', click: ['.acts button:last-child'] },
    { id: 'wallet-held', name: t('被冻结，还有争议要处理'), path: '/wallet', set: (w) => { w.user.held = w.credit.held = '6.05'; w.user.notices = [NOTICE]; w.user.claims = [CLAIM]; } },
    { id: 'wallet-owed', name: t('自己有争议没还清'), path: '/wallet', set: (w) => { w.user.balance = '0.00'; w.user.owed = '12.75'; } },
    { id: 'wallet-banned', name: t('被站长封了'), path: '/wallet', set: (w) => { w.user.banned = { reason: '小号刷红包' }; } },
    { id: 'wallet-new', name: t('新用户'), path: '/wallet', set: (w) => { w.user.balance = '0.00'; w.user.letters = 'relogin'; w.ledger = []; } },
  ] },
  { name: t('邀请'), scenes: [
    { id: 'invite-pro', name: t('拆 Pro 邀请'), path: I },
    { id: 'invite-max', name: t('拆 Max 邀请'), path: I, set: (w) => { w.invited.look = 'max'; } },
    { id: 'invite-staff', name: t('拆管理员邀请'), path: I, set: (w) => { w.invited.look = 'staff'; } },
    { id: 'invite-out', name: t('没登录'), path: I, set: (w) => { out(w); w.invited.stand = null; } },
    { id: 'invite-other', name: t('不是给我的'), path: I, set: (w) => { w.invited.stand = 'other'; } },
    { id: 'invite-staff-page', name: t('管理员和记录'), path: '/admin', set: (w) => { boss(w); w.user.isOwner = true; w.invites = structuredClone(INVITES); }, click: [tab(9)] },
  ] },
  { name: t('付款'), scenes: [
    { id: 'pay', name: t('确认付款'), path: P },
    { id: 'pay-card', name: t('没登录，用卡付'), path: P, set: out },
    { id: 'pay-promo', name: t('今天有立减'), path: P, set: (w) => { w.pay.promo = '2.00'; } },
    { id: 'pay-off', name: t('立减了'), path: P, set: (w) => { Object.assign(w.pay, { status: 'paid', mine: true, off: '0.88', back: `${location.origin}/ui/pay-off#` }); } },
    { id: 'pay-short', name: t('雨额不够'), path: P, set: (w) => { w.user.balance = '1.20'; } },
    { id: 'pay-ways', name: t('收银台，两种付法'), path: P, set: (w) => { w.pay.ldc = true; } },
    { id: 'pay-topup', name: t('收银台，雨额不够'), path: P, set: (w) => { w.user.balance = '1.20'; w.pay.ldc = true; w.pay.topUp = { need: '3.80', gross: '4.32' }; } },
    { id: 'pay-ldc', name: t('用 LDC 付好了'), path: P, set: (w) => { Object.assign(w.pay, { status: 'paid', via: 'ldc', mine: true, back: `${location.origin}/ui/pay-ldc#` }); } },
    { id: 'pay-done', name: t('付好了'), path: P, set: (w) => { Object.assign(w.pay, { status: 'paid', mine: true, canDispute: true, back: `${location.origin}/ui/pay-done#` }); } },
    { id: 'pay-dispute', name: t('争议中'), path: P, set: (w) => { Object.assign(w.pay, { status: 'paid', mine: true, dispute: { reason: '付了没到账', end: null, reply: null, due: later(6 * 1440) } }); } },
    { id: 'pay-refused', name: t('卖家拒绝了争议'), path: P, set: (w) => { Object.assign(w.pay, { status: 'paid', mine: true, dispute: { reason: '付了没到账', end: 'refused', reply: '已经开通了，重新登录就能看到', due: ago(60) } }); } },
    { id: 'pay-expired', name: t('订单过期'), path: P, set: (w) => { w.pay.expired = true; } },
  ] },
  { name: t('接入和商户'), scenes: [
    { id: 'keys', name: t('密钥##tab'), path: '/connect' },
    { id: 'apps', name: t('收款应用'), path: '/connect', click: [tab(2)] },
    { id: 'tokens', name: t('令牌##tab'), path: '/connect', click: [tab(3)] },
    { id: 'secret', name: t('只显示一次的密钥'), path: '/connect', click: ['form .btn-dark'] },
    { id: 'merchant', name: t('LDC 商户，没填'), path: '/merchant' },
    { id: 'merchant-set', name: t('LDC 商户，填好了'), path: '/merchant', set: (w) => { w.merchant.pid = 'demo-client-id'; } },
  ] },
  { name: t('出错'), scenes: [
    { id: 'lost', name: t('404，找不到页面'), path: '/nowhere' },
    { id: 'err-login', name: t('400，没登录上'), path: '/', set: fail({ kind: 'login' }) },
    { id: 'err-pay', name: t('400，付款参数不对'), path: '/', set: fail({ kind: 'pay', detail: '签名不对' }) },
    { id: 'err-cancel', name: t('401，没同意登录'), path: '/', set: fail({ kind: 'cancel' }) },
    { id: 'err-admin', name: t('403，不是站长'), path: '/', set: fail({ kind: 'admin' }) },
    { id: 'err-server', name: t('500，服务器出错'), path: '/', set: fail({ kind: 'server', detail: '9a1f3c5e7b2d4680-NRT' }) },
    { id: 'err-down', name: t('503，站点炸了'), path: '/', set: fail({ kind: 'down', until: new Date(Date.now() + 9.5 * 3600_000).toISOString() }) },
    { id: 'err-connect', name: t('502，LINUX DO 没回应'), path: '/', set: fail({ kind: 'connect' }) },
    { id: 'err-offline', name: t('没连上'), path: '/', set: fail({ kind: 'offline' }) },
  ] },
  { name: t('管理后台'), scenes: [
    { id: 'admin', name: t('总览'), path: '/admin', set: boss },
    { id: 'admin-users', name: t('用户'), path: '/admin', set: boss, click: [tab(2)] },
    { id: 'admin-ledger', name: t('流水'), path: '/admin', set: boss, click: [tab(3)] },
    { id: 'admin-disputes', name: t('争议##tab'), path: '/admin', set: boss, click: [tab(4)] },
    { id: 'admin-merchant', name: t('商户'), path: '/admin', set: boss, click: [tab(5)] },
    { id: 'devices', name: t('登录过的设备'), path: '/devices' },
    { id: 'check', name: t('试试人机验证'), path: '/check' },
    { id: 'admin-promo', name: t('立减'), path: '/admin', set: boss, click: [tab(7)] },
    { id: 'admin-judge', name: t('判题机'), path: '/admin', set: boss, click: [tab(8)] },
    { id: 'admin-human', name: t('验证##tab'), path: '/admin', set: boss, click: [tab(6)] },
  ] },
];
