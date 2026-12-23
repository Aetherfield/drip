<script lang="ts">
  import { onMount } from 'svelte';
  import { faCheck } from '@fortawesome/free-solid-svg-icons';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, ApiError, avatar, loginUrl } from '../lib/api';
  import { shake } from '../lib/motion';
  import { session, refreshMe } from '../lib/state.svelte';

  let { id }: { id: string } = $props();
  type O = { name: string; amount: string; app: string; site: string; owner: { username: string; avatar: string | null }; status: 'unpaid' | 'paid' | 'refunded'; expired: boolean; mine: boolean; own: boolean; back: string | null };
  let o = $state<O | null>(null);
  let gone = $state(false);
  let busy = $state(false);
  let msg = $state('');
  let button = $state<HTMLButtonElement>();
  const short = $derived(!!o && !!session.me?.user && Number(session.me.balance ?? 0) < Number(o.amount) && !o.own);
  const ERR: Record<string, string> = { balance: '雨额不够', frozen: '有争议没还清，先不能付', expired: '这笔订单过期了，回原来的站重新下单', done: '这笔已经付过了', missing: '这笔订单不在了' };

  async function load() { try { o = await api<O>(`/pay/${id}`); } catch (e) { if (e instanceof ApiError && e.status === 404) gone = true; else msg = '没连上，刷新再试'; } }
  onMount(async () => { if (session.loading) await refreshMe(); load(); });

  async function pay() {
    if (busy || !o) return;
    busy = true; msg = '';
    try {
      const r = await api<{ back: string; balance: string }>(`/pay/${id}`, { body: {} });
      if (session.me) session.me.balance = r.balance;
      o.status = 'paid'; o.mine = true; o.back = r.back;
      setTimeout(() => location.assign(r.back), 1600);
    } catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || '没连上。先刷新看看付没付成，再试'; shake(button); }
    finally { busy = false; }
  }
</script>

<main class="page">
  {#if gone}
    <h1 class="large-title">找不到这笔订单</h1><p class="subhead">可能过期了，或者对方关掉了收款。</p>
  {:else if !o}
    {#if msg}<p class="subhead" role="status">{msg}</p>{:else}<div class="bone" style="height: 340px" aria-busy="true"></div>{/if}
  {:else}
    <section class="card">
      {#if avatar(o.owner.avatar, 96)}<img src={avatar(o.owner.avatar, 96)} alt="" width="56" height="56" />{/if}
      <h1 class="title2">{o.app}</h1>
      <p class="footnote">{o.site} · 收款人 @{o.owner.username}</p>
      <div class="sum"><Amount value={o.amount} size={52} /></div>
      <p class="subhead">{o.name}</p>
      {#if o.status === 'paid'}
        <p class="done"><Icon icon={faCheck} size={14} /> {o.mine ? '付好了' : '这笔已经付过了'}</p>
        {#if o.back}<a class="btn btn-dark" href={o.back}>回到 {new URL(o.back).host}</a>{/if}
      {:else if o.status === 'refunded'}<p class="done">已退款</p>
      {:else if o.expired}<p class="footnote">这笔订单过期了，回原来的站重新下单。</p>
      {:else if !session.me?.user}
        {#if !session.loading}<a class="btn btn-dark" href={loginUrl()}>用 LINUX DO 登录后付款</a>{/if}
      {:else}
        {#if short}<p class="footnote">你有 {session.me.balance}，不够付</p><a class="btn btn-dark" href="/wallet">去转入</a>
        {:else}<button class="btn btn-dark" bind:this={button} disabled={busy} onclick={pay}>{busy ? '在付…' : '确认付款'}</button>{/if}
        <p class="footnote">{o.own ? '这是你自己的应用，付了余额不变，适合试一下。' : '雨额直接付给收款人，Drip 不担保。确认你认识这个站再付。'}</p>
      {/if}
      {#if msg}<p class="footnote bad" role="status">{msg}</p>{/if}
    </section>
  {/if}
</main>

<style>
  .card { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 20px 24px; border-radius: 28px; background: var(--card); text-align: center; max-width: 420px; margin: 0 auto; }
  .card img { border-radius: 50%; }
  .card p { margin: 0; overflow-wrap: anywhere; }
  .card .btn { width: 100%; margin-top: 16px; }
  .sum { margin: 14px 0 2px; }
  .done { display: inline-flex; align-items: center; gap: 6px; margin-top: 12px; font-weight: 600; }
  .bad { color: var(--red); }
</style>
