// The Chinese text is the key; en.ts holds the English and is only downloaded when someone needs it.
// {0} {1} … stand for the values. Pages read t() once, so switching mounts the app again (main.ts).
export type Lang = 'zh' | 'en';
export type Pick = 'system' | Lang;
const KEY = 'drip.lang';
const saved = (): Pick => { try { const v = localStorage.getItem(KEY); return v === 'zh' || v === 'en' ? v : 'system'; } catch { return 'system'; } };
const ofSystem = (): Lang => (/^zh\b/i.test(navigator.language) ? 'zh' : 'en');

export const lang = $state<{ pick: Pick; now: Lang }>({ pick: 'system', now: 'zh' });
let words: Record<string, string> = {};

export async function useLang(pick: Pick = saved()) {
  const now = pick === 'system' ? ofSystem() : pick;
  // Without its dictionary English would be Chinese anyway, so a failed download just stays there.
  if (now === 'en') words = await import('./en').then((m) => m.en, () => ({}));
  else words = {};
  lang.pick = pick; lang.now = now;
  document.documentElement.lang = now === 'zh' ? 'zh-CN' : 'en';
}
export async function setLang(pick: Pick) {
  try { pick === 'system' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, pick); } catch {}
  await useLang(pick);
  dispatchEvent(new Event('drip:lang'));
}

addEventListener('storage', async (e) => { if (e.key === KEY) { await useLang(); dispatchEvent(new Event('drip:lang')); } });

export function t(key: string, ...values: unknown[]): string {
  const s = words[key] ?? key.split('##')[0];
  return values.length ? s.replace(/\{(\d)\}/g, (_, i) => String(values[Number(i)] ?? '')) : s;
}
export const locale = () => (lang.now === 'zh' ? 'zh-CN' : 'en-US');
