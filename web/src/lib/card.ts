// The three cards. A tier is only a look and a level here: what it may do is decided by the server.
import { t } from './i18n.svelte';
export type Tier = 'drip' | 'pro' | 'max';
/** What an envelope holds: a card, or a letter that asks somebody to be an admin. */
export type Look = Tier | 'staff';
export const TIER: Record<Tier, string> = { drip: '', pro: 'Pro', max: 'Max' };

/** Rain, always the same: slanted lines, drawn once and used as a mask. */
export const RAIN = (() => {
  let s = 7;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const lines = Array.from({ length: 95 }, () => {
    const x = r() * 440 - 10, y = r() * 270 - 20, l = 14 + r() * 46;
    return `<path d="M${x.toFixed(1)} ${y.toFixed(1)}l${(-l * 0.27).toFixed(1)} ${l.toFixed(1)}" stroke-width="${(0.6 + r() * 0.9).toFixed(2)}" opacity="${(0.35 + r() * 0.65).toFixed(2)}"/>`;
  }).join('');
  return `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 265" preserveAspectRatio="none" stroke="#fff" stroke-linecap="round">${lines}</svg>`)}")`;
})();

/** What it is good for, said before anybody accepts. Only what is true today. */
export const gains = (look: Exclude<Look, 'drip'>): string[] => ({
  pro: [t('石墨灰的卡'), t('以后有新功能，先给你试'), t('能邀请 3 个人用 Pro')],
  max: [t('下着彩色雨的黑卡'), t('新功能刚做好就给你试，可能有 bug'), t('能邀请 10 个 Pro、2 个 Max')],
  staff: [t('看所有用户和流水'), t('封号、解封，处理争议'), t('改余额、商户和验证设置'), t('邀请别的管理员'), t('你做的每一步都有记录')],
})[look];
