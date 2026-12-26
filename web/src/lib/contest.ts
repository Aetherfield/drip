import { t, locale } from './i18n.svelte';
export type Lang = 'c' | 'cpp' | 'rust' | 'js' | 'py';
export const LANGS: readonly (readonly [Lang, string])[] = [['cpp', 'C++'], ['c', 'C'], ['rust', 'Rust'], ['js', 'JavaScript'], ['py', 'Python']];
export const langName = (l: Lang) => LANGS.find(([k]) => k === l)![1];
export type Place = { id: string; place: number; username: string; avatar: string | null; lang: Lang; points: number; wrong?: number; at: string; amount: string | null };
export type Entry = { id: string; lang: Lang; bytes: number; state: 'queued' | 'running' | 'done'; passed: number; total: number; fuel: number | null; ms?: number | null; why: string | null; detail: string | null; at: string; ahead: number | null };
export type Contest = {
  statement: string; score: 'short' | 'fuel' | 'first'; /** Run as they are, not as WebAssembly. */ native?: boolean; limitMs?: number; tests: number; samples: { n: number; in: string; out: string; /** Longer than what is here. */ cut: boolean }[]; prizes: string[]; settled: boolean; waiting: number; people: number;
  judge: boolean; left: number | null; board: Place[]; mine: Entry[];
};
export const bytesOf = (s: string) => new TextEncoder().encode(s).length;
/** To the last digit: people overtake each other by very little. */
export const points = (score: Contest['score'], n: number) => (score === 'short' ? t('{0} 字节', n.toLocaleString(locale())) : score === 'first' ? (n >= 3600 ? t('{0} 小时 {1} 分', Math.floor(n / 3600), Math.floor((n % 3600) / 60)) : t('{0} 分 {1} 秒', Math.floor(n / 60), n % 60)) : t('{0} 条指令', n.toLocaleString(locale())));
export const why = (w: string) => (({ compile: t('编译不过'), wrong: t('答案不对'), fuel: t('跑太久了'), time: t('等太久了'), memory: t('内存超了'), output: t('输出太多'), crash: t('中途崩了'), broke: t('判题机没判出来，再交一次') } as Record<string, string>)[w] ?? w);
