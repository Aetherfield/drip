// The little names behind somebody in a 红包. The server says who (kings() in worker/core.ts); this puts them into words.
import { t } from './i18n.svelte';
import type { Packet } from './api';

const LUCKY = new Set(['0.66', '0.88', '1.68', '1.88', '2.33', '2.88', '5.20', '6.66', '6.88', '8.88', '9.99', '13.14', '16.88', '18.88', '23.33', '52.00', '66.66', '88.88', '99.99', '114.51', '233.33', '520.00', '666.66', '888.88']);
export type Tag = { name: string; look: 'luck' | 'fast' | 'grey' | 'fun' };

/** At most two, the weightier first. `end`: the 红包 is finished, so nothing changes any more. */
export function tagsOf(p: Packet, k: { username: string; amount: string }, end: boolean): Tag[] {
  const is = (x: { username: string } | null | undefined) => x?.username === k.username;
  const out: Tag[] = [];
  if (k.username === p.sender.username) return [{ name: t('自领'), look: 'grey' }];
  const luck = is(p.luckiest), fast = is(p.fastest), bad = is(p.unluckiest);
  if (end && luck && fast) out.push({ name: t('双冠王'), look: 'luck' });
  else {
    if (luck) out.push({ name: t('手气王'), look: 'luck' });
    if (end && fast && bad) out.push({ name: t('白跑一趟'), look: 'fun' });
    else if (fast) out.push({ name: t('手速王'), look: 'fast' });
  }
  if (end && bad && !fast) out.push({ name: t('手气亡'), look: 'grey' });
  if (end && is(p.slowest)) out.push({ name: t('手速亡'), look: 'grey' });
  if (end && p.twins?.includes(k.username)) out.push({ name: t('撞车'), look: 'fun' });
  if (p.kind === 'lucky' && LUCKY.has(k.amount)) out.push({ name: t('吉利数'), look: 'fun' });
  return out.slice(0, 2);
}
