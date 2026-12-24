import { locale, t } from './i18n.svelte';

/** 今天, 昨天, then the date. Expects the newest first. */
export function byDay<T extends { at: string }>(items: T[]): { name: string; items: T[] }[] {
  const day = (d: Date) => d.toLocaleDateString(locale(), { month: 'long', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  const now = day(new Date()), before = day(new Date(Date.now() - 86400_000));
  const out: { name: string; items: T[] }[] = [];
  for (const it of items) {
    const d = day(new Date(it.at)), name = d === now ? t('今天') : d === before ? t('昨天') : d;
    if (out.at(-1)?.name !== name) out.push({ name, items: [] });
    out.at(-1)!.items.push(it);
  }
  return out;
}
