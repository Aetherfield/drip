<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from './api';

  type Holder = { username: string; here: string; gone: string; held: string | null; path: string[] };
  type Item = { userId: number; username: string; gross: string; owed: string; at: string; released: boolean; crumbs: string | null; cut: boolean; more: number; holders: Holder[] };
  let items = $state<Item[] | null>(null);
  let failed = $state(false);
  let busy = $state(false);
  let sure = $state(0);
  const when = (t: number) => new Date(t).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const end = (it: Item) => +new Date(it.at) + 7 * 86400_000;
  type Letters = { ready: boolean; daily: number; used: number; waiting: number; reachable: number; users: number; items: { id: number; to: string; title: string; status: 'waiting' | 'sent' | 'failed'; note: string | null; at: string }[] };
  let mail = $state<Letters | null>(null);
  async function load() { try { mail = await api<Letters>('/admin/letters'); items = (await api<{ items: Item[] }>('/admin/disputes')).items; failed = false; } catch { failed = true; } }
  onMount(load);
  async function act(path: string, body: object) {
    busy = true;
    try { await api(`/admin/disputes/${path}`, { body }); await load(); } catch { failed = true; } finally { busy = false; }
  }
  function rejected(it: Item) {
    if (sure !== it.userId) { sure = it.userId; setTimeout(() => (sure = 0), 4000); return; }
    sure = 0; act('rejected', { userId: it.userId });
  }
</script>

{#if failed}<p class="footnote" role="status">没成功，再点一次「争议」试试。</p>{/if}
{#if items && !items.length}<p class="subhead">没有争议中的转入。</p>{/if}
{#if items?.length}<p class="subhead tip">最省事的是去 <a href="https://credit.linux.do" target="_blank" rel="noopener">Credit</a> 拒绝争议，LDC 就留在你号里。7 天不管，Credit 会自动退给对方。</p>{/if}
{#each items ?? [] as it (it.userId)}
  <section class="group">
    <div class="row"><span class="grow"><span class="headline">{it.username}</span>
      <span class="footnote">{when(+new Date(it.at))} 发现 · 争议 {it.gross} · {it.owed === '0.00' ? '已经从他余额里全部扣回' : `还差 ${it.owed} 没扣回`}</span>
      <span class="footnote">{Date.now() < end(it) ? `${when(end(it))} 左右自动退款` : '应该已经自动退款了'}</span></span></div>
    <div class="row acts">
      <button class="small" disabled={busy} onclick={() => rejected(it)}>{sure === it.userId ? '真的在 Credit 拒绝了？确认' : '我在 Credit 拒绝了'}</button>
      {#if it.owed !== '0.00'}<button class="small" disabled={busy} onclick={() => act('release', { userId: it.userId, release: !it.released })}>{it.released ? '重新冻结' : '放行收款人'}</button>{/if}
    </div>
    {#each it.holders as h (h.username)}
      <div class="row"><span class="grow"><span>{h.path.join(' → ')}</span>
        <span class="footnote">{h.here === '0.00' ? '' : `手里还有 ${h.here}`}{h.here !== '0.00' && h.gone !== '0.00' ? ' · ' : ''}{h.gone === '0.00' ? '' : `已经转出 ${h.gone}`}</span></span>
        <span class={['footnote', { held: h.held }]}>{h.held ? `冻结 ${h.held}` : '追不回'}</span></div>
    {/each}
    {#if it.more}<div class="row footnote">还有 {it.more} 个人，每人都更少。</div>{/if}
    {#if it.released}<div class="row footnote">已放行，收款人能正常使用。</div>{/if}
    {#if it.crumbs}<div class="row footnote">另外 {it.crumbs} 是不到 0.10 的零头，或者没追到。</div>{/if}
    {#if it.cut}<div class="row footnote">经手的人或流水太多，只追了一部分。</div>{/if}
  </section>
{/each}

{#if mail}
  <h2 class="section-head">LINUX DO 私信</h2>
  <div class="group">
    <div class="row"><span class="grow"><span>{mail.ready ? `今天发了 ${mail.used} / ${mail.daily}` : '还没开'}</span>
      <span class="footnote">{mail.ready ? `排队 ${mail.waiting} · ` : '要在 Cloudflare 填 MAIL_FROM 和 MAIL_TOKEN · '}{mail.reachable} / {mail.users} 人收得到，其他人重新登录一次就行</span></span></div>
    {#each mail.items as l (l.id)}
      <div class="row"><span class="grow"><span>{l.title}</span><span class="footnote">@{l.to} · {when(+new Date(l.at))}{#if l.note} · <span class="copy">{l.note}</span>{/if}</span></span>
        <span class={['footnote', { held: l.status === 'failed' }]}>{l.status === 'sent' ? '发了' : l.status === 'waiting' ? '排队' : '没发成'}</span></div>
    {/each}
  </div>
{/if}

<style>
  section { margin-bottom: 16px; }
  .tip { margin: 0 16px 14px; }
  .tip a { color: var(--blue); }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
  .acts { flex-wrap: wrap; gap: 8px; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; }
  .held { color: var(--red); }
</style>
