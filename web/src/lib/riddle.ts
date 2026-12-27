import { t } from './i18n.svelte';
import type { Lang } from './contest';
import { money, toCents } from './api';
import type { ParamDeclaration } from '../../public/judge/judge';

export type Param = ParamDeclaration & { [k: string]: any };
export type View = { summary: string | null; data: unknown; at: string | null };
export type Try = { id: string; answer: string; lang: Lang | null; state: 'queued' | 'running' | 'done'; why: string | null; say: string | null; added: string | null; pending: string | null; settled: boolean; amount: string | null; at: string; ahead: number | null };
export type Note = { n: number; text: string; at: string; username: string; avatar: string | null };
export type Riddle = {
  id: string; page: string; note: string; referee: { id: string | null; name: string; author: string; n: number }; takes: 'text' | 'code'; prompt: string | null;
  params: { key: string; label: string; type: string; options?: { value: string; label: string }[]; columns?: { key: string; label: string; type: string }[]; when: When }[]; values: Record<string, unknown>;
  /** Of what is told only at the end, and of the random numbers; what they were made of, once it is over. */
  seal: string | null; seedSeal: string; opened: { salt: string; seed: string } | null; source: string | null;
  over: boolean; judged: number; waiting: number; people: number; judge: boolean; broken: boolean; wrong: string | null; unclaimed: string; view: View | null; notes: Note[];
  /** Its page on a site of its own. */ site: string | null; lang: 'js' | 'py'; /** Where the code asks. */ network: unknown[] | null; paused: boolean;
  raise: { on: boolean; everyone: boolean } | null; raised: string; raises: { n: number; username: string; avatar: string | null; amount: string; at: string }[];
  me: { /** ?p= of the link this person shares. */ param: string | null; /** Won, and why it could not be paid. */ unpaid: string | null; pending: string | null; settled: boolean; paid: string | null; view: View | null } | null; mine: Try[];
};
/** Who may see a value, and when. */
export type When = 'now' | 'end' | 'never';
export const whenName = (w: When) => ({ now: t('展示'), end: t('结束后展示'), never: t('秘密') })[w];
export const whenOf = (p: Param, never: string[]): When => (never.includes(p.key) || p.type === 'key' ? 'never' : p.revealAtEnd || p.secret ? 'end' : 'now');

export type Referee = { id: string; name: string; about: string; author: { username: string; avatar: string | null }; open: boolean; listed: boolean; picked: boolean; down: boolean; n: number; takes: 'text' | 'code'; page: boolean; params: number; used: number; judged: number; paid: number };
export type RefereePage = Referee & {
  own: boolean; downWhy: string | null; at: string; source: string | null; tests: string | null; pageSource: string | null; from: { id: string | null; name: string; username: string } | null;
  decl: { params: Param[]; never: string[]; rules: { total?: { min?: number; max?: number; default?: number }; title?: string; note?: string; prompt?: string; pageAutoOpen?: boolean; deadline?: { value: number; unit: 'minutes' | 'hours' | 'days' } } | null; check: boolean; explain: boolean; takes: 'text' | 'code'; network?: (string | { param: string } | { url: string })[] | null; page?: string | { param: string } | null; points?: boolean; raise?: boolean }; lang?: 'js' | 'py';
  versions: { n: number; at: string; used: number }[]; packets: { code: string; title: string; total: string; cover: import('./cover').Cover; sender: string; over: boolean }[];
};
export type Problem = { key: string; message: string };

/** To begin with. Three of them are lafish's (MIT, samples/LICENSE). */
export const samples = () => [
  { id: 'guess-number', name: t('猜数字') }, { id: 'number-bomb', name: t('数字炸弹') }, { id: 'scratch-card', name: t('刮刮乐') }, { id: 'short-code', name: t('交代码') }, { id: 'guess-number-py', name: t('猜数字 Python') }, { id: 'team', name: t('拼团 Python') },
] as const;
const files = import.meta.glob('../samples/*/*', { query: '?raw', import: 'default' }) as Record<string, () => Promise<string>>;
export async function sample(id: string) {
  const lang: 'js' | 'py' = files[`../samples/${id}/judge.py`] ? 'py' : 'js';
  const [source, tests, page] = await Promise.all([`judge.${lang}`, 'tests.json', 'page.html'].map((f) => files[`../samples/${id}/${f}`]?.() ?? ''));
  return { source, tests, page, lang };
}

// ---------- A form made of what the code declares ----------
/** What stands in the boxes. Numbers stay as they are typed until they are read. */
export type Form = Record<string, any>;
export function formOf(list: Param[]): Form {
  const f: Form = {};
  for (const p of list) f[p.key] = p.type === 'switch' ? p.default === true : p.type === 'table' ? (p.default ?? []).map((r: any) => rowOf(p, r)) : p.type === 'list' ? (p.default ?? []).join('\n') : p.type === 'money' ? (p.default === undefined ? '' : money(p.default)) : p.type === 'choice' ? p.default ?? '' : String(p.default ?? '');
  return f;
}
export const rowOf = (p: Param, r: any = {}) => Object.fromEntries(p.columns.map((c: any) => [c.key, r[c.key] === undefined ? '' : c.type === 'money' ? money(r[c.key]) : String(r[c.key])]));
/** `k`: how many 0.01 the code counts as one, with 三方积分. */
const number = (type: string, s: string, k = 1): unknown => { const x = s.trim(); if (!x) return undefined; const n = type === 'money' ? (toCents(x) % k ? NaN : toCents(x) / k) : Number(x); return Number.isNaN(n) ? x : n; };
/** Left out where nothing was filled in: then it is the code's own default, or missing. */
export function valuesOf(list: Param[], f: Form, k = 1): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const p of list) {
    if (p.type === 'key') continue; // keysOf
    const v = f[p.key], x = p.type === 'switch' ? !!v : p.type === 'integer' || p.type === 'money' ? number(p.type, v ?? '', k) : p.type === 'list' ? String(v ?? '').split('\n').map((s) => s.trim()).filter(Boolean)
      : p.type === 'table' ? (v ?? []).map((r: any) => Object.fromEntries(p.columns.map((c: any) => [c.key, c.type === 'text' ? r[c.key] : number(c.type, r[c.key], k)]).filter(([, y]: any) => y !== undefined))) : v === '' ? undefined : v;
    if (x !== undefined) out[p.key] = x;
  }
  return out;
}
/** 密钥 go another way: the code is never given them. */
export const keysOf = (list: Param[], f: Form): Record<string, string> => Object.fromEntries(list.filter((p) => p.type === 'key' && String(f[p.key] ?? '').trim()).map((p) => [p.key, String(f[p.key]).trim()]));
export function shown(list: Param[], f: Form): Param[] {
  const on = new Set<string>();
  for (const p of list) if (!p.when || (on.has(p.when.param) && [p.when.is].flat().includes(f[p.when.param]))) on.add(p.key);
  return list.filter((p) => on.has(p.key));
}
/** A value in words. */
export function told(p: { type: string; options?: { value: string; label: string }[]; columns?: any[] }, v: unknown, k = 1): string {
  if (v === null || v === undefined || v === '') return t('没填');
  if (p.type === 'money') return money((v as number) * k);
  if (p.type === 'switch') return v ? t('开') : t('关');
  if (p.type === 'choice') return p.options?.find((o) => o.value === v)?.label ?? String(v);
  if (p.type === 'list') return (v as string[]).join(t('、'));
  if (p.type === 'table') return (v as any[]).map((r) => p.columns!.map((c) => (c.type === 'money' ? money(r[c.key] * k) : r[c.key])).join(' · ')).join('\n');
  return String(v);
}

/** Wait for a machine. `on` false: somebody has asked for something else meanwhile. */
export async function awaited<T>(api: <X>(p: string) => Promise<X>, id: string, on = () => true): Promise<T | null> {
  for (let i = 0; i < 120 && on(); i++) {
    await new Promise((ok) => setTimeout(ok, i < 15 ? 150 : 700));
    if (!on()) return null;
    const r = await api<{ state: string; result: T }>(`/trials/${id}`);
    if (r.state === 'done') return r.result;
  }
  return null;
}
export const said = (x: Pick<Try, 'why' | 'say'>) => x.why === 'judge' ? t('判定器的代码出错了，这次不算') : x.why === 'broke' ? t('没判出来，再交一次') : x.why ? ({ compile: t('编译不过'), time: t('跑太久了'), memory: t('内存超了'), output: t('输出太多') } as Record<string, string>)[x.why] ?? t('中途崩了') : x.say || t('交上去了');
