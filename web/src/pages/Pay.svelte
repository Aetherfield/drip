<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, ApiError, avatar, loginUrl } from '../lib/api';
  import { shake } from '../lib/motion';
  import { session, refreshMe } from '../lib/state.svelte';

  let { id }: { id: string } = $props();
  type O = { name: string; amount: string; app: string; site: string; owner: { username: string; avatar: string | null }; status: 'unpaid' | 'paid' | 'refunded'; expired: boolean; mine: boolean; own: boolean; back: string | null; canDispute: boolean; dispute: { reason: string; end: 'withdrawn' | 'refused' | 'refunded' | null; reply: string | null; due: string } | null };
  let o = $state<O | null>(null);
  let gone = $state(false);
  let busy = $state(false);
  let msg = $state('');
  let button = $state<HTMLButtonElement>();
  const short = $derived(!!o && !!session.me?.user && Number(session.me.balance ?? 0) < Number(o.amount) && !o.own);
  const ERR: Record<string, string> = { balance: t('雨额不够'), frozen: t('有争议没还清，先不能付'), held: t('有一部分雨额因为争议冻结了，不够付'), expired: t('这笔订单过期了，回原来的站重新下单'), done: t('这笔已经付过了'), missing: t('这笔订单不在了') };

  async function load() { try { o = await api<O>(`/pay/${id}`); } catch (e) { if (e instanceof ApiError && e.status === 404) gone = true; else msg = t('没连上，刷新再试'); } }
  onMount(async () => { if (session.loading) await refreshMe(); load(); });

  let asking = $state(false);
  let reason = $state('');
  const day = (s: string) => new Date(s).toLocaleDateString(locale(), { month: 'numeric', day: 'numeric' });
  async function dispute(open: boolean) {
    if (busy) return;
    busy = true; msg = '';
    try { await api(`/pay/${id}/dispute`, open ? { body: { reason } } : { method: 'DELETE', body: {} }); asking = false; reason = ''; await load(); }
    catch { msg = t('没成功，刷新看看这笔的状态'); } finally { busy = false; }
  }

  async function pay() {
    if (busy || !o) return;
    busy = true; msg = '';
    try {
      const r = await api<{ back: string; balance: string }>(`/pay/${id}`, { body: {} });
      if (session.me) session.me.balance = r.balance;
      o.status = 'paid'; o.mine = true; o.back = r.back;
      setTimeout(() => { if (!asking) location.assign(r.back); }, 1600);
    } catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || t('没连上。先刷新看看付没付成，再试'); shake(button); }
    finally { busy = false; }
  }
</script>

<main class="page">
  {#if gone}
    <h1 class="large-title">{t('找不到这笔订单')}</h1><p class="subhead">{t('可能过期了，或者对方关掉了收款。')}</p>
  {:else if !o}
    {#if msg}<p class="subhead" role="status">{msg}</p>{:else}<div class="bone" style="height: 340px" aria-busy="true"></div>{/if}
  {:else}
    <section class="card">
      {#if avatar(o.owner.avatar, 96)}<img src={avatar(o.owner.avatar, 96)} alt="" width="56" height="56" />{/if}
      <h1 class="title2">{o.app}</h1>
      <p class="footnote">{t('{0} · 收款人 @{1}', o.site, o.owner.username)}</p>
      <div class="sum"><Amount value={o.amount} size={52} /></div>
      <p class="subhead">{o.name}</p>
      {#if o.status === 'paid'}
        <p class="done"><Icon icon="check" size={14} /> {o.mine ? t('付好了') : t('这笔已经付过了')}</p>
        {#if o.back}<a class="btn btn-dark" href={o.back}>{t('回到 {0}', new URL(o.back).host)}</a>{/if}
        {#if o.dispute}
          <div class="say">
            <span class="headline">{o.dispute.end === null ? t('争议中') : o.dispute.end === 'refused' ? t('卖家拒绝了争议') : t('争议已撤销')}</span>
            <span class="subhead">{t('原因：')}<span class="copy">{o.dispute.reason}</span></span>
            {#if o.dispute.reply}<span class="subhead">{t('卖家：')}<span class="copy">{o.dispute.reply}</span></span>{/if}
            {#if o.dispute.end === null}<span class="footnote">{o.mine ? t('卖家 {0} 前没处理，就自动退给你。', day(o.dispute.due)) : t('{0} 前没处理，会自动退给买家。', day(o.dispute.due))}</span>{/if}
          </div>
          {#if o.mine && o.dispute.end === null}<button class="btn btn-plain" disabled={busy} onclick={() => dispute(false)}>{t('解决了，撤销争议')}</button>{/if}
        {/if}
        {#if o.canDispute}
          {#if asking}
            <textarea bind:value={reason} maxlength="200" rows="3" placeholder={t('哪里有问题？卖家会看到')} aria-label={t('争议原因')}></textarea>
            <button class="btn btn-red" disabled={busy || !reason.trim()} onclick={() => dispute(true)}>{t('发起争议')}</button>
          {:else}<button class="link" onclick={() => (asking = true)}>{t('东西没给或不对？发起争议')}</button>{/if}
        {/if}
      {:else if o.status === 'refunded'}<p class="done">{t('已退款')}</p>
      {:else if o.expired}<p class="footnote">{t('这笔订单过期了，回原来的站重新下单。')}</p>
      {:else if !session.me?.user}
        {#if !session.loading}<a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录后付款')}</a>{/if}
      {:else}
        {#if short}<p class="footnote">{t('你有 {0}，不够付', session.me.balance)}</p><a class="btn btn-dark" href="/wallet">{t('去转入')}</a>
        {:else}<button class="btn btn-dark" bind:this={button} disabled={busy} onclick={pay}>{busy ? t('在付…') : t('确认付款')}</button>{/if}
        <p class="footnote">{o.own ? t('这是你自己的应用，付了余额不变，适合试一下。') : t('雨额直接付给收款人。有问题，7 天内可以在这个页面发起争议。')}</p>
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
  .say { display: flex; flex-direction: column; gap: 4px; width: 100%; margin-top: 16px; padding: 14px 16px; border-radius: 16px; background: var(--fill); text-align: left; overflow-wrap: anywhere; }
  .link { min-height: 44px; margin-top: 4px; color: var(--blue); font-size: 15px; }
  textarea { width: 100%; margin-top: 12px; padding: 12px 14px; border: 0; border-radius: 16px; background: var(--fill); font: inherit; resize: vertical; }
  .bad { color: var(--red); }
</style>
