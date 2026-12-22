<script lang="ts">
  import { onMount } from 'svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, loginUrl } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';

  type Item = { id: number; delta: string; after: string; kind: string; at: string; title: string | null; code: string | null };
  let items = $state<Item[] | null>(null);
  const KIND: Record<string, string> = { send: '发红包', grab: '抢到', refund: '退回', mint: '测试发放', adjust: '站长调整', transfer_in: '收到转账', transfer_out: '转账', deposit: '转入', withdraw: '转出' };

  async function load() {
    if (!session.me?.user) return;
    items = (await api<{ items: Item[] }>('/wallet/ledger')).items;
  }
  onMount(async () => { if (session.loading) await refreshMe(); load(); });

  async function mint() { await api('/dev/mint', { method: 'POST', body: {} }); await refreshMe(); load(); }
  async function logout() { await api('/auth/logout', { method: 'POST', body: {} }); await refreshMe(); go('/'); }
  const when = (s: string) => new Date(s).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<main class="page">
  {#if !session.me?.user}
    {#if !session.loading}
      <h1 class="large-title">雨额</h1>
      <p class="subhead">登录后才能看。</p>
      <a class="btn btn-dark" href={loginUrl()}>用 LINUX DO 登录</a>
    {/if}
  {:else}
    <p class="footnote">雨额 · 1<span class="drop"></span> = 1 LDC</p>
    <div class="bal"><Amount value={session.me.balance ?? '0.00'} size={48} tween /></div>
    <div class="acts">
      <a class="btn btn-dark" href="/send">发红包</a>
      {#if session.me.canMint}<button class="btn btn-plain" onclick={mint}>领 100 测试雨额</button>{/if}
    </div>
    <p class="footnote">转入、转出 Credit 还没做。</p>

    <h2 class="section-head">记录</h2>
    {#if items && items.length}
      <div class="group">
        {#each items as it, i (it.id)}
          {#snippet body()}
            <span class="grow"><span>{KIND[it.kind] ?? it.kind}{it.title ? ` · ${it.title}` : ''}</span><span class="footnote">{when(it.at)}</span></span>
            <span class={{ plus: !it.delta.startsWith('-') }}><Amount value={it.delta.startsWith('-') ? it.delta : `+${it.delta}`} /></span>
          {/snippet}
          {#if it.code}<a class="row rise" style="--i:{Math.min(i, 12)}" href="/r/{it.code}">{@render body()}</a>{:else}<div class="row rise" style="--i:{Math.min(i, 12)}">{@render body()}</div>{/if}
        {/each}
      </div>
    {:else if items}
      <p class="footnote">还没有记录。</p>
    {/if}
    <button class="btn btn-plain logout" onclick={logout}>退出登录</button>
  {/if}
</main>

<style>
  .bal { margin: 4px 0 20px; }
  .acts { display: flex; gap: 10px; flex-wrap: wrap; }
  .grow { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .plus { color: #1f8a3b; }
  .logout { margin-top: 32px; width: 100%; color: var(--red); }
</style>
