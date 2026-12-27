<script lang="ts">
  // 判定器广场.
  import { t } from '../lib/i18n.svelte';
  import Seg from '../lib/Seg.svelte';
  import Menu from '../lib/Menu.svelte';
  import Oops_ from '../lib/Oops.svelte';
  import RefereeCard from '../lib/RefereeCard.svelte';
  import { api } from '../lib/api';
  import { oopsOf, type Oops } from '../lib/oops';
  import { go, session } from '../lib/state.svelte';
  import type { Referee } from '../lib/riddle';
  type Tab = 'all' | 'picked' | 'mine';
  let tab = $state<Tab>('all'), sort = $state<'new' | 'top'>('new'), items = $state<Referee[] | null>(null), bad = $state<Oops | null>(null), last = 0;
  async function load() { const n = ++last; items = null; try { const r = await api<{ items: Referee[] }>(`/referees?tab=${tab}&sort=${sort}`); if (n === last) items = r.items; } catch (e) { if (n === last) bad = oopsOf(e); } }
  $effect(() => { tab; sort; load(); });
  const may = $derived(!!session.me?.features?.includes('write'));
</script>

{#if bad}<Oops_ oops={bad} retry={() => { bad = null; load(); }} />
{:else}
<main class="page broad">
  <div class="head"><h1 class="large-title">{t('判定器广场')}</h1>{#if may}<a class="btn btn-dark new" href="/judges/new">{t('自己写一个')}</a>{/if}</div>
  <div class="which"><Seg label={t('广场')} value="judges" options={[['packets', t('红包')], ['judges', t('判定器')], ['rank', t('排行榜')]]} onpick={(v) => { if (v !== 'judges') go(v === 'packets' ? '/square' : '/rank'); }} /></div>
  <p class="footnote">{t('判定器决定谁能拿、拿多少。挑一个，填几项就能发，不用会写代码。')}</p>
  <div class="bar"><Seg small label={t('哪些')} bind:value={tab} options={[['all', t('大家做的')], ['picked', t('精选')], ...(session.me?.user ? [['mine', t('我的##judges')] as const] : [])] as [Tab, string][]} />
    {#if tab === 'all'}<Menu label={t('排序')} bind:value={sort} options={[['new', t('最近')], ['top', t('用得最多')]]} />{/if}</div>
  {#if items?.length}<div class="list">{#each items as r, i (r.id)}<div class="rise-pane" style="--i:{Math.min(i, 12)}"><RefereeCard {r} /></div>{/each}</div>
  {:else if !items}<div class="list" aria-busy="true">{#each [0, 1, 2] as i}<div class="bone" style="height: 128px; border-radius: 22px; opacity: {1 - i * 0.3}"></div>{/each}</div>
  {:else}<p class="subhead empty">{tab === 'mine' ? t('你还没写过。') : tab === 'picked' ? t('还没有精选的判定器。') : t('还没有人用判定器发过红包。发过一次的才会在这里。')}</p>{/if}
</main>
{/if}

<style>
  .head { display: flex; align-items: center; justify-content: space-between; gap: 12px; } .new { min-height: 40px; height: 40px; padding: 0 18px; font-size: 15px; width: auto; margin: 0; }
  .which { max-width: 420px; margin: 14px 0 12px; } .bar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; margin-top: 16px; } .bar > :global(:first-child) { min-width: 0; flex: 0 1 300px; }
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); gap: 14px; margin-top: 14px; } .empty { margin-top: 28px; color: var(--label2); }
</style>
