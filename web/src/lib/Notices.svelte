<script lang="ts">
  // What is frozen in this wallet, why, and what to do about it.
  import { slide } from 'svelte/transition';
  import { api, type Claim, type Notice } from './api';
  import { unfold } from './motion';
  import { session } from './state.svelte';

  let { ondone }: { ondone: () => Promise<void> } = $props();
  let busy = $state(false);
  let msg = $state('');
  let sure = $state('');
  let refusing = $state('');
  let reply = $state('');
  const day = (s: string) => new Date(s).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  async function run(f: () => Promise<unknown>) {
    if (busy) return;
    busy = true; msg = '';
    try { await f(); refusing = ''; reply = ''; await ondone(); } catch { msg = '没成功。余额要够退才行，刷新后再试'; } finally { busy = false; }
  }
  function refund(o: { id: string; pid: string }) {
    if (sure !== o.id) { sure = o.id; setTimeout(() => { if (sure === o.id) sure = ''; }, 4000); return; }
    sure = '';
    run(() => api(`/apps/${o.pid}/refund/${o.id}`, { body: {} }));
  }
  const refuse = (c: Claim) => run(() => api(`/claims/${c.id}/refuse`, { body: { reply } }));
  /** Opens LINUX DO's own compose page; they read it and send it themselves. */
  function letter(n: Notice) {
    const what = n.orders.length ? `你在「${n.orders[0].app}」买的「${n.orders[0].name}」（订单 ${n.orders[0].no}）` : '你转给我的雨额';
    const body = `你好，你在 LINUX DO Credit 对 Drip 的一笔转入发起了争议，但${what}用的就是这笔钱，现在我这边被冻结了。\n\n麻烦你在 Credit 撤销争议，或者在 Drip 再转入一次把欠的还上，冻结会自动解开。`;
    return `https://linux.do/new-message?${new URLSearchParams({ username: n.payer, title: 'Drip 转入争议', body })}`;
  }
</script>

{#each session.me?.claims ?? [] as c (c.id)}
  <section transition:slide={unfold()}>
    <span class="headline">@{c.buyer} 对「{c.name}」发起了争议</span>
    <span class="subhead">{c.app} · {c.amount} 雨额 · 订单 <span class="code copy whole">{c.no}</span></span>
    <span class="subhead">他说：<span class="copy">{c.reason}</span></span>
    <span class="footnote">这笔先冻结。{day(c.due)} 前没处理，会自动退给他。</span>
    {#if refusing === c.id}
      <textarea bind:value={reply} rows="2" maxlength="200" placeholder="为什么拒绝？他会看到" aria-label="拒绝的理由"></textarea>
      <div class="acts"><button class="btn btn-dark" disabled={busy || !reply.trim()} onclick={() => refuse(c)}>确认拒绝</button><button class="btn btn-plain" onclick={() => (refusing = '')}>再想想</button></div>
    {:else}
      <div class="acts"><button class="btn btn-dark" disabled={busy} onclick={() => refund(c)}>{sure === c.id ? `确认退 ${c.amount}` : '退款'}</button><button class="btn btn-plain" onclick={() => (refusing = c.id)}>拒绝</button></div>
    {/if}
  </section>
{/each}

{#each session.me?.notices ?? [] as n (n.payer)}
  <section transition:slide={unfold()}>
    <span class="headline">{n.held ? `${n.held} 雨额被冻结了` : `@${n.payer} 付给你的钱有争议`}</span>
    <span class="subhead">@{n.payer} 把 LDC 转入 Drip，花掉之后又在 Credit 发起争议要回去。{n.held ? `你手里这部分就是那笔钱${n.via.length && !(n.via.length === 1 && n.via[0] === n.payer) ? `，经 ${n.via.map((v) => '@' + v).join('、')} 到你这里` : ''}。` : ''}</span>
    {#each n.packets as p (p.code)}<a class="footnote go" href="/r/{p.code}">来自红包「{p.title}」</a>{/each}
    {#each n.orders as o (o.id)}
      <div class="order">
        <span>卖给 @{o.buyer} 的「{o.name}」</span>
        <span class="footnote">{o.app} · {o.amount} 雨额 · 订单 <span class="code copy whole">{o.no}</span></span>
        <span class="footnote">建议先把服务停掉，比如禁用给他的链接。停了以后可以点退款，抵掉这笔。</span>
        <button class="btn btn-plain" disabled={busy} onclick={() => refund(o)}>{sure === o.id ? `确认退 ${o.amount}` : '已停掉服务，退款'}</button>
      </div>
    {/each}
    <a class="btn btn-dark" href={letter(n)} target="_blank" rel="noopener">私信 @{n.payer}，让他还上</a>
    <span class="footnote">他撤销争议或还清以后，会自动解冻。</span>
  </section>
{/each}
{#if msg}<p class="footnote bad" role="status">{msg}</p>{/if}

<style>
  section { display: flex; flex-direction: column; gap: 8px; margin: 16px 0 0; padding: 16px; border-radius: var(--r-card); background: color-mix(in srgb, #ff9500 16%, var(--card)); overflow-wrap: anywhere; }
  .acts { display: flex; gap: 10px; margin-top: 4px; }
  .acts .btn { flex: 1; }
  .order { display: flex; flex-direction: column; gap: 4px; padding: 12px 14px; border-radius: 16px; background: var(--card); }
  .order .btn { margin-top: 6px; }
  .go { color: var(--blue); }
  textarea { width: 100%; padding: 12px 14px; border: 0; border-radius: 16px; background: var(--card); font: inherit; resize: vertical; }
  .bad { margin: 10px 16px 0; color: var(--red); }
</style>
