import { t } from './i18n.svelte';
import { RAIN, type Tier } from './card';
/** 封面 of a 红包. The colours stand in app.css under [data-cover]. */
export type Cover = 'red' | 'wine' | 'gold' | 'night' | 'steel' | 'rain';
export const COVERS: readonly (readonly [Cover, string, Tier])[] = [['red', t('朱红'), 'drip'], ['wine', t('酒红'), 'drip'], ['gold', t('暗金'), 'drip'], ['night', t('夜蓝'), 'drip'], ['steel', t('石墨'), 'pro'], ['rain', t('彩雨'), 'max']];
export type Face = 'steel' | 'wine' | 'pine' | 'rain';
export const FACES: readonly (readonly [Face, string, Tier])[] = [['steel', t('石墨'), 'pro'], ['wine', t('酒红'), 'pro'], ['pine', t('松绿'), 'pro'], ['rain', t('彩雨'), 'max']];
/** The classes in which a card is drawn: metal in its colours, or the rain. */
export const skin = (tier: Tier, face?: Face | null) => (!face ? tier : face === 'rain' ? 'max' : face === 'steel' ? 'pro' : `pro ${face}`);
const RANK: Record<Tier, number> = { drip: 0, pro: 1, max: 2 };
export const upTo = <T extends readonly [string, string, Tier]>(list: readonly T[], tier: Tier) => list.filter((x) => RANK[x[2]] <= RANK[tier]);
/** For style: on the element that carries data-cover. */
export const rainOf = (c: Cover | undefined) => (c === 'rain' ? RAIN : null);
