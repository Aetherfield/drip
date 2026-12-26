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

const svg = (w: number, h: number, body: string) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`)}")`;
/** One drop inside another, cut into the card like the lines on a banknote. A mask. */
export const RINGS = svg(420, 265, `<g fill="none" stroke="#fff">${Array.from({ length: 30 }, (_, i) => { const k = 0.35 + i * 0.235; return `<path transform="translate(318 158) scale(${k.toFixed(3)}) translate(-31 -51)" d="M31 1.5C44.5 19 59 37.5 59 52.5a28 28 0 0 1-56 0C3 37.5 17.5 19 31 1.5Z" stroke-width="${(0.75 / k).toFixed(3)}" opacity="${Math.max(0.12, 1 - i * 0.032).toFixed(2)}"/>`; }).join('')}</g>`);
const noise = (freq: string, slope: number) => `<filter id="n" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="2" seed="4" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${slope} 0 0 0 ${-slope * 0.44}"/></filter><rect width="100%" height="100%" filter="url(#n)"/>`;
/** The tooth of a matt surface, and the fine strokes of brushed metal. */
export const GRAIN = svg(220, 220, noise('0.9', 1.6)), BRUSH = svg(420, 265, noise('0.004 0.95', 1.5));

/** What it is good for, said before anybody accepts. Only what is true today. */
export const gains = (look: Exclude<Look, 'drip'>): string[] => ({
  pro: [t('石墨灰的卡，还能换酒红、松绿'), t('红包链接可以自己起'), t('新功能先给你试'), t('能邀请 3 个人用 Pro')],
  max: [t('下着彩色雨的黑卡和封面'), t('新功能刚做好就给你试，可能有 bug'), t('Pro 有的都有'), t('能邀请 10 个 Pro、2 个 Max')],
  staff: [t('看所有用户和流水'), t('封号、解封，处理争议'), t('改余额、商户和验证设置'), t('邀请别的管理员'), t('你做的每一步都有记录')],
})[look];
