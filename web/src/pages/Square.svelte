<script lang="ts">
  import { onMount } from 'svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, type SquareItem } from '../lib/api';
  

  let items = $state<SquareItem[] | null>(null);
  onMount(async () => { items = (await api<{ items: SquareItem[] }>('/square')).items; });
</script>

<main class="page">
  <h1 class="large-title">广场</h1>
  <p class="footnote">发红包时打开「出现在广场」的才会在这里。</p>
  {#if items && items.length}
    <div class="list">
      {#each items as it, i (it.code)}
        <a class="card rise" style="--i:{i}" href="/r/{it.code}">
          <span class="footnote">{it.sender} · {it.kind === 'lucky' ? '拼手气' : '均分'}</span>
          <span class="title2">{it.title}</span>
          <span class="meta"><Amount value={it.total} /> <span class="footnote">{it.left > 0 ? `还剩 ${it.left} / ${it.count} 份` : '抢完了'}</span></span>
        </a>
      {/each}
    </div>
  {:else if items}
    <p class="subhead empty">广场上暂时没有红包。</p>
  {/if}
</main>

<style>
  .list { display: grid; gap: 12px; margin-top: 20px; }
  .card { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-radius: var(--r-card); background: var(--card); transition: transform 0.15s ease; }
  .card:active { transform: scale(0.985); }
  .meta { display: flex; align-items: baseline; justify-content: space-between; margin-top: 6px; }
  .empty { margin-top: 32px; color: var(--label2); }
</style>
