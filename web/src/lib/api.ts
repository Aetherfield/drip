export class ApiError extends Error {
  constructor(public status: number, public code: string, /** The whole answer. */ public data?: unknown) { super(code); }
}

/** Told whenever the site itself is down (state.svelte.ts). */
export const broken = { tell: (_: ApiError) => {} };
/** Told with every answer that knows: 'main', or 'spare' and maybe until when. */
export const line = { tell: (_: string) => {} };

type Init = { method?: string; body?: unknown; /** JSON of its own, on the line after the body. */ tail?: string };
/** The UI preview (/ui/…, see demo/): the real pages, answered from memory instead of by the server. */
export const demo = {
  on: /^\/ui\/./.test(location.pathname),
  answer: (async () => { throw new ApiError(500, 'server'); }) as (method: string, path: string, body: any) => Promise<unknown>,
  login: () => {},
};

export async function api<T>(path: string, init?: Init): Promise<T> {
  if (demo.on) return structuredClone(await demo.answer(init?.method ?? (init?.body ? 'POST' : 'GET'), path, init?.tail ? { ...(init.body as object), tests: JSON.parse(init.tail) } : init?.body)) as T;
  const res = await fetch(`/api${path}`, {
    method: init?.method ?? (init?.body ? 'POST' : 'GET'),
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body ? JSON.stringify(init.body) + (init.tail ? `\n${init.tail}` : '') : undefined,
    credentials: 'same-origin',
  });
  const on = res.headers.get('x-drip-line');
  if (on) line.tell(on);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // An answer that is not ours is Cloudflare's: the Worker did not run, or did not live to the end.
    const e = new ApiError(res.status, data.error ?? (res.status >= 500 || res.status === 429 ? 'down' : 'server'), data);
    if (e.code === 'down') broken.tell(e);
    throw e;
  }
  return data as T;
}

/** Someone disputed a 转入 at Credit after spending it; part of it is with me, or they bought something from me. */
export type Notice = { payer: string; held: string | null; via: string[]; packets: { code: string; title: string }[]; orders: { id: string; pid: string; no: string; name: string; app: string; buyer: string; amount: string }[] };
/** A buyer disputes something I sold for 💧. */
export type Claim = { id: string; pid: string; no: string; name: string; app: string; buyer: string; amount: string; reason: string; due: string };
export type MyCard = { number: string; tier: import('./card').Tier; /** 卡面, if another than that of the tier. */ face?: import('./cover').Face | null; /** Where the picture of their 签名 is, or the lines of one of the first (sign.ts). */ sign?: string | null; /** The most they were invited to. */ given: import('./card').Tier; /** It was handed over already. */ greeted: boolean; /** Has a CVV, so it can pay. */ cvv: boolean; /** Too many wrong CVVs: no 用卡付 until then. */ locked: string | null; inviter: string | null; since: string };
export type Me = { /** Waits for a letter about the next 红包. */ tell?: boolean; letters?: 'on' | 'off' | 'relogin' | null; held?: string | null; notices?: Notice[]; claims?: Claim[]; disputes?: number; card?: MyCard; /** New functions this person has by now: worker/flags.ts. */ features?: string[]; /** The 站长 himself. */ isOwner?: boolean; user: { id: number; username: string; name: string | null; avatar: string | null } | null; balance?: string; canMint?: boolean; isAdmin?: boolean; owed?: string | null; /** By the 站长: may not grab or send. */ banned?: { reason: string } | null };
/** 手速王 / 手气王. ms: how long after opening they took it. */
export type King = { username: string; avatar: string | null; amount: string; ms: number };
export type Packet = {
  code: string; currency: 'drip' | 'ldc' | 'points'; points?: import('./points').About | null;
  /** LDC 红包: my payment, whether it is stopped, and (for the sender) why and how many still wait. */
  pay: 'done' | 'pending' | 'failed' | null; paused: boolean; pausedWhy: string | null; unpaid: number;
  /** code: 比代码, see pages/Contest.svelte. riddle: 判定器, pages/Riddle.svelte. */
  kind: 'lucky' | 'equal' | 'code' | 'riddle'; cover?: import('./cover').Cover; rule: 'double' | 'band' | 'cut' | null; spread: number | null; title: string; total: string; count: number; left: number;
  openAt: string; expiresAt: string; over: boolean; minLevel: number; tooLow: boolean; /** The sender keeps me out. */ blocked: boolean; tokensOk: boolean; hasPassword: boolean; hint: string | null;
  /** The 人机验证 it asks for, and those I still have to pass before opening it. */
  checks: import('./human').Human['kind'][]; human?: import('./human').Human[] | null;
  /** 加注: whether I may, whether others may, and what a share of a 均分 costs. null: a 判定器 tells itself. */ raise?: { on: boolean; everyone: boolean; each?: string | null } | null; raised?: string; raises?: { n: number; username: string; avatar: string | null; amount: string; count?: number | null; at: string }[];
  /** 拼手气: the seals of what it was drawn from (Proof.svelte). */ seals?: { n: number; seal: string }[];
  /** 附带网页. `auto` null: as the 判定器 says. */ page?: { url: string; auto: boolean | null } | null; /** By the 站长. */ pageStopped?: boolean;
  isSender: boolean; passwordCount: number | null;
  sender: { username: string; name: string | null; avatar: string | null };
  mine: string | null;
  takers: { username: string; avatar: string | null; amount: string; at: string; token?: boolean }[];
  fastest: King | null; luckiest: King | null; /** The smallest share, and (at the end) the last taker and two who got the same. */ unluckiest?: King | null; slowest?: King | null; twins?: string[];
};
/** How its amounts are marked: see Amount.svelte. */
export const unitOf = (x: { currency: string; unit?: string; points?: { unit: string } | null }) => (x.currency === 'points' ? x.points?.unit ?? x.unit ?? '' : x.currency);
export type SquareItem = { code: string; currency: 'drip' | 'ldc' | 'points'; unit?: string; kind: 'lucky' | 'equal' | 'code' | 'riddle'; cover?: import('./cover').Cover; title: string; total: string; count: number; left: number; /** 判定器: what nobody has been paid yet. */ pool?: string; openAt: string; sender: string; avatar?: string | null; hasPassword: boolean; /** It has an 附带网页. */ page?: boolean; minLevel: number; /** How many others of the same person can be had: the square shows one of each. */ more?: number };

export type RankPlace = { place: number; me: boolean; /** null: would rather not be shown. */ username: string | null; avatar: string | null; amount: string; n: number };
export type RankSide = { items: RankPlace[]; mine: RankPlace | null; people: number };
export type Rank = { sent: RankSide; got: RankSide; hidden: boolean | null };

/** Shown inside another site: nobody can be logged in here, so logging in means opening Drip itself. */
export const embedded = !demo.on && (() => { try { return window.self !== window.top; } catch { return true; } })();

export function loginUrl(back = location.pathname) {
  return `/api/auth/login?back=${encodeURIComponent(back)}`;
}

/** LINUX DO avatar templates look like /user_avatar/.../{size}/x.png */
export function avatar(url: string | null, size = 96) {
  if (!url) return null;
  const u = url.replace('{size}', String(size));
  return /^(http|data:image\/svg)/.test(u) ? u : `https://linux.do${u}`;
}

/** The /credit answer: whether 转入/转出 are open, what they cost, and my recent orders. */
export type Credit = {
  /** Frozen: someone else's disputed 转入, or a sale the buyer disputes. */
  held: string | null;
  depositOn: boolean; withdrawOn: boolean; feeIn: number; feeOut: number; min: string; dailyOut: string; leftToday: string;
  orders: { id: string; dir: 'in' | 'out'; gross: string; net: string; status: 'pending' | 'done' | 'failed' | 'disputed'; note: string | null; at: string }[];
};
export const toCents = (s: string) => {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(s.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : NaN;
};
export const money = (cents: number) => (cents / 100).toFixed(2);
export const fee = (cents: number, percent: number) => Math.floor((cents * percent + 50) / 100);
