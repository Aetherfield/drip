<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, type SquareItem } from '../lib/api';
  import Oops_ from '../lib/Oops.svelte';
  import { oopsOf, type Oops } from '../lib/oops';
  

  let items = $state<SquareItem[] | null>(null);
  let bad = $state<Oops | null>(null);
  const load = async () => { try { items = (await api<{ items: SquareItem[] }>('/square')).items; } catch (e) { bad = oopsOf(e); } };
  onMount(load);
</script>

{#if bad}
  <Oops_ oops={bad} retry={() => { bad = null; load(); }} />
{:else}
<main class="page broad">
  <h1 class="large-title">{t('广场')}</h1>
  <p class="footnote">{t('发红包时打开「出现在广场」的才会在这里。')}</p>
  {#if items && items.length}
    <div class="list">
      {#each items as it, i (it.code)}
        <a class="card rise" style="--i:{i}" href="/r/{it.code}">
          <span class="footnote">{it.sender} · {it.kind === 'lucky' ? t('拼手气') : t('均分')}</span>
          <span class="title2">{it.title}</span>
          <span class="meta"><Amount value={it.total} unit={it.currency} /> <span class="footnote">{it.left > 0 ? t('还剩 {0} / {1} 份', it.left, it.count) : t('抢完了')}</span></span>
        </a>
      {/each}
    </div>
  {:else if !items}
    <div class="list" aria-busy="true">{#each [0, 1, 2] as i}<div class="bone" style="height: 116px; opacity: {1 - i * 0.3}"></div>{/each}</div>
  {:else}
    <p class="subhead empty">{t('广场上暂时没有红包。')}</p>
  {/if}
</main>
{/if}

<style>
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); gap: 12px; margin-top: 20px; }
  .card { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-radius: var(--r-card); background: var(--card); transition: transform 0.4s cubic-bezier(0.3, 1.5, 0.4, 1), box-shadow 0.3s ease; }
  @media (hover: hover) { .card:hover { transform: translateY(-3px); box-shadow: 0 12px 30px rgba(0, 0, 0, 0.1); } }
  .card:active { transform: scale(0.975); }
  .meta { display: flex; align-items: baseline; justify-content: space-between; margin-top: 6px; }
  .empty { margin-top: 32px; color: var(--label2); }
</style>
