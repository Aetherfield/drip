<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from './api';

  type Holder = { username: string; here: string; gone: string; held: string | null; path: string[] };
  type Item = { userId: number; username: string; gross: string; owed: string; at: string; released: boolean; scattered: string | null; cut: boolean; holders: Holder[] };
  let items = $state<Item[] | null>(null);
  let failed = $state(false);
  let busy = $state(false);
  const when = (s: string) => new Date(s).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  async function load() { try { items = (await api<{ items: Item[] }>('/admin/disputes')).items; failed = false; } catch { failed = true; } }
  onMount(load);
  async function release(it: Item) {
    busy = true;
    try { await api('/admin/disputes/release', { body: { userId: it.userId, release: !it.released } }); await load(); } catch { failed = true; } finally { busy = false; }
  }
</script>

{#if failed}<p class="footnote" role="status">没读到，再点一次「争议」试试。</p>{/if}
{#if items && !items.length}<p class="subhead">没有争议中的转入。</p>{/if}
{#each items ?? [] as it (it.userId)}
  <section class="group">
    <div class="row"><span class="grow"><span class="headline">{it.username}</span><span class="footnote">{when(it.at)} · 争议 {it.gross} · {it.owed === '0.00' ? '已经全部扣回' : `还差 ${it.owed} 没扣回`}</span></span>
      {#if it.owed !== '0.00'}<button class="small" disabled={busy} onclick={() => release(it)}>{it.released ? '重新冻结' : '放行'}</button>{/if}</div>
    {#each it.holders as h (h.username)}
      <div class="row"><span class="grow"><span>{h.path.join(' → ')}</span>
        <span class="footnote">{h.here === '0.00' ? '' : `手里还有 ${h.here}`}{h.here !== '0.00' && h.gone !== '0.00' ? ' · ' : ''}{h.gone === '0.00' ? '' : `已经转出 ${h.gone}`}</span></span>
        <span class={['footnote', { held: h.held }]}>{h.held ? `冻结转出 ${h.held}` : h.here === '0.00' ? '追不回' : '太散，没冻'}</span></div>
    {/each}
    {#if it.released}<div class="row footnote">已放行，拿到的人能正常转出。</div>{/if}
    {#if it.scattered}<div class="row footnote">另外 {it.scattered} 打得太散，没往下追。</div>{/if}
    {#if it.cut}<div class="row footnote">经手的人或流水太多，只追了一部分。</div>{/if}
  </section>
{/each}

<style>
  section { margin-bottom: 16px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; }
  .held { color: var(--red); }
</style>
