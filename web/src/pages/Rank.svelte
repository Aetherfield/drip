<script lang="ts">
  import { untrack } from 'svelte';
  // 排行榜: who gave most, who got most (worker/rank.ts).
  import { t } from '../lib/i18n.svelte';
  import { flip } from 'svelte/animate';
  import { fade } from 'svelte/transition';
  import Amount from '../lib/Amount.svelte';
  import Icon from '../lib/Icon.svelte';
  import Oops_ from '../lib/Oops.svelte';
  import Seg from '../lib/Seg.svelte';
  import Tile from '../lib/Tile.svelte';
  import { api, avatar } from '../lib/api';
  import { dur } from '../lib/motion';
  import { oopsOf, type Oops } from '../lib/oops';
  import { go } from '../lib/state.svelte';
  import type { Rank, RankPlace } from '../lib/api';

  let side = $state<'sent' | 'got'>('sent'), days = $state<'7' | 'all'>('7'), bad = $state<Oops | null>(null), hidden = $state<boolean | null>(null);
  /** What is there already stays on the screen while the other is fetched. */
  let had = $state.raw<Record<string, Rank>>({}), at = $state<'7' | 'all'>('7'), last = 0;
  async function load(which: '7' | 'all') { const n = ++last; try { const r = await api<Rank>(`/rank?v=2&days=${which}`); had = { ...had, [which]: r }; hidden = r.hidden; if (n === last) at = which; } catch (e) { if (n === last && !had[at]) bad = oopsOf(e); } }
  // Only `days` may start it: load() writes `had`, and reading that here as well made it ask again for ever.
  $effect(() => { const d = days; untrack(() => { if (had[d]) at = d; load(d); }); });
  const now = $derived(had[at]?.[side]), top = $derived(now && now.items.length > 2 ? now.items.slice(0, 3) : []), rest = $derived(now?.items.slice(top.length) ?? []);
  const name = (x: RankPlace) => x.username ?? t('不想露面');
  const key = (x: RankPlace) => x.username ?? `#${x.place}`;
  async function hide() { const to = !hidden; hidden = to; try { await api('/rank', { body: { hidden: to } }); had = {}; load(days); } catch { hidden = !to; } }
</script>

{#snippet face(x: RankPlace, size: number)}{#if x.username && avatar(x.avatar, 96)}<img class="av" src={avatar(x.avatar, 96)} alt="" style="width:{size}px; height:{size}px" />{:else}<span class="av ph" style="width:{size}px; height:{size}px; font-size:{size * 0.42}px">{x.username?.[0] ?? '?'}</span>{/if}{/snippet}

{#if bad}<Oops_ oops={bad} retry={() => { bad = null; load(days); }} />
{:else}
<main class="page">
  <h1 class="large-title">{t('排行榜')}</h1>
  <div class="which"><Seg label={t('广场')} value="rank" options={[['packets', t('红包')], ['judges', t('判定器')], ['rank', t('排行榜')]]} onpick={(v) => { if (v !== 'rank') go(v === 'judges' ? '/judges' : '/square'); }} /></div>
  <div class="bar"><Seg small label={t('排什么')} bind:value={side} options={[['sent', t('发得最多')], ['got', t('抢得最多')]]} /><Seg small label={t('多久')} bind:value={days} options={[['7', t('7 天')], ['all', t('全部')]]} /></div>
  {#if now?.items.length}
    {#if top.length}<div class="podium">{#each [top[1], top[0], top[2]] as x (`${side}${key(x)}`)}
      <div class={['stand', `p${x.place}`, { me: x.me }]} in:fade={{ duration: dur(220) }}>
        <span class="pic">{@render face(x, x.place === 1 ? 72 : 56)}<span class="medal num">{#if x.place === 1}<Icon icon="crown" size={13} />{:else}{x.place}{/if}</span></span>
        <b class="one">{name(x)}</b><Amount value={x.amount} size={x.place === 1 ? 20 : 17} /><span class="footnote">{t('{0} 个红包', x.n)}</span>
      </div>{/each}</div>{/if}
    {#if rest.length}<div class="group">{#each rest as x (key(x))}<div class={['row', { me: x.me }]} animate:flip={{ duration: dur(380) }}><span class="place num">{x.place}</span>{@render face(x, 32)}<span class="grow"><b class="one">{name(x)}</b><span class="footnote">{t('{0} 个红包', x.n)}</span></span><Amount value={x.amount} /></div>{/each}</div>{/if}
    {#if now.mine && now.mine.place > now.items.length}<div class="group own"><div class="row me"><span class="place num">{now.mine.place}</span>{@render face(now.mine, 32)}<span class="grow"><b class="one">{name(now.mine)}</b><span class="footnote">{t('{0} 个红包', now.mine.n)}</span></span><Amount value={now.mine.amount} /></div></div>{/if}
  {:else if now}<p class="subhead empty">{t('这段时间还没人上榜。')}</p>
  {:else}<div class="bone" style="height: 190px; border-radius: 26px; margin-top: 18px" aria-busy="true"></div>{/if}
  <p class="footnote under">{side === 'sent' ? t('只算真被别人抢走的，退回来的和自己抢自己的不算。加注算加的人。') : t('自己抢自己的不算。')}{' '}{t('雨额和 LDC 按 1:1 加在一起，三方积分不算。')}</p>
  {#if hidden !== null}<div class="group"><label class="row"><Tile icon="people" tint="#8e8e93" /><span class="grow">{t('榜上不露名字')}<span class="footnote">{t('名次和金额还在，别人看不到是你')}</span></span><input type="checkbox" class="switch" checked={hidden} onchange={hide} /></label></div>{/if}
</main>
{/if}

<style>
  .which { max-width: 420px; margin: 14px 0 12px; } .bar { display: flex; justify-content: space-between; gap: 12px; margin-bottom: 18px; } .bar > :global(*) { flex: 0 1 auto; }
  .podium { display: grid; grid-template-columns: 1fr 1.12fr 1fr; align-items: end; gap: 10px; margin: 26px 0 18px; }
  .stand { display: flex; flex-direction: column; align-items: center; gap: 2px; min-width: 0; padding: 0 8px 14px; border-radius: 24px; background: var(--card); text-align: center; --m: #a9b1ba; } .p1 { --m: #f0b429; padding-bottom: 26px; } .p3 { --m: #c98455; }
  .pic { position: relative; display: flex; margin: -14px 0 8px; } .pic .av { box-shadow: 0 0 0 3px var(--m); }
  .medal { position: absolute; left: 50%; bottom: -8px; translate: -50% 0; min-width: 22px; height: 22px; border-radius: 11px; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; color: #2b1c05; background: var(--m); }
  .one { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .av { flex: none; border-radius: 50%; object-fit: cover; background: var(--fill2, var(--fill)); } .ph { display: inline-flex; align-items: center; justify-content: center; font-weight: 700; color: var(--label2); background: color-mix(in srgb, var(--label) 12%, var(--card)); }
  .place { flex: none; width: 24px; text-align: center; font-weight: 600; color: var(--label2); } .me .one, .me .place { color: var(--blue); }
  .own { margin-top: 12px; } .under { margin: 10px 16px 20px; } .empty { margin: 28px 0; color: var(--label2); }
</style>
