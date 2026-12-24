<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { fly, slide } from 'svelte/transition';
  import { quintOut } from 'svelte/easing';
  import Icon from '../lib/Icon.svelte';
  import Blocks from '../lib/Blocks.svelte';
  import Splash from '../lib/Splash.svelte';
  import Amount from '../lib/Amount.svelte';
  import Notices from '../lib/Notices.svelte';
  import CreditPanel from '../lib/CreditPanel.svelte';
  import { dur, reduced, unfold } from '../lib/motion';
  import { api, loginUrl, type Credit } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';

  type Item = { id: number; delta: string; after: string; kind: string; at: string; title: string | null; code: string | null; order: string | null; note: string | null };
  let items = $state<Item[] | null>(null);
  let more = $state(false);
  let reading = $state(false);
  let credit = $state<Credit | null>(null);
  let panel = $state<'in' | 'out' | null>(null);
  let banner = $state('');
  let splash = $state<'in' | 'out' | null>(null);
  function show(dir: 'in' | 'out') { if (reduced()) return; splash = null; requestAnimationFrame(() => (splash = dir)); setTimeout(() => (splash = null), 1500); }
  const toggle = (d: 'in' | 'out') => (panel = panel === d ? null : d);
  const KIND: Record<string, string> = { send: t('发红包'), grab: t('抢到'), refund: t('退回'), mint: t('测试发放'), adjust: t('站长调整'), transfer_in: t('收到转账'), transfer_out: t('转账'), deposit: t('转入'), withdraw: t('转出'), dispute: t('争议') };

  async function load() {
    if (!session.me?.user) return;
    const [l, c] = await Promise.all([api<{ items: Item[]; more: boolean }>('/wallet/ledger'), api<Credit>('/credit')]);
    items = l.items; more = l.more; credit = c;
  }
  async function older() {
    if (!items?.length || reading) return;
    reading = true;
    try { const l = await api<{ items: Item[]; more: boolean }>(`/wallet/ledger?before=${items.at(-1)!.id}`); items = [...items, ...l.items]; more = l.more; } catch {} finally { reading = false; }
  }
  // Back from Credit's cashier: ask a few times until the 转入 is in.
  async function followUp() {
    const KEY = 'drip.deposit';
    let id: string | null = null;
    try { id = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); } catch {}
    if (!id || !session.me?.user) return;
    banner = t('在向 Credit 确认这笔转入…');
    for (let i = 0; i < 5; i++) {
      const r = await api<{ status: string }>(`/credit/check/${id}`, { body: {} }).catch(() => null);
      if (r?.status === 'done') { banner = t('转入到账了'); await refreshMe(); load(); show('in'); return; }
      await new Promise((ok) => setTimeout(ok, 2000));
    }
    banner = t('还没看到付款。付了的话，过几分钟会自动到账。');
  }
  onMount(async () => { if (session.loading) await refreshMe(); load(); followUp(); });

  async function mint() { await api('/dev/mint', { method: 'POST', body: {} }); await refreshMe(); load(); }
  async function letters(on: boolean) {
    try { await api('/letters', { body: { on } }); if (session.me) session.me.letters = on ? 'on' : 'off'; } catch { await refreshMe(); }
  }
  async function logout() { await api('/auth/logout', { method: 'POST', body: {} }); await refreshMe(); go('/'); }
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<main class="page split">
  {#if !session.me?.user}
    {#if !session.loading}
      <h1 class="large-title">{t('雨额')}</h1>
      <p class="subhead">{t('登录后才能看。')}</p>
      <a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>
    {/if}
  {:else}
    <div class="cols"><div class="col">
    <p class="footnote">{t('雨额 · 1')}<span class="drop"></span> = 1 LDC</p>
    <div class={['bal', { got: splash === 'in' }]}><Amount value={session.me.balance ?? '0.00'} size={48} tween />{#if splash}<Splash dir={splash} />{/if}</div>
    <div class="acts">
      <a class="btn btn-dark" href="/send">{t('发红包')}</a>
      {#if credit?.depositOn}<button class="btn btn-plain" aria-expanded={panel === 'in'} onclick={() => toggle('in')}><Icon icon="down" size={15} />{t('转入')}</button>{/if}
      {#if credit?.withdrawOn}<button class="btn btn-plain" aria-expanded={panel === 'out'} onclick={() => toggle('out')}><Icon icon="up" size={15} />{t('转出')}</button>{/if}
      {#if session.me.canMint}<button class="btn btn-plain" onclick={mint}>{t('领 100 测试雨额')}</button>{/if}
    </div>
    {#if session.me.banned}<p class="frozen">{t('你的号被站长封了，不能抢也不能发红包：{0}。雨额还是你的，可以转出。', session.me.banned.reason)}</p>{/if}
    {#if session.me.owed}<p class="frozen">{t('你有转入在 Credit 发起了争议，还差 {0} 雨额没扣回。还清之前不能发红包和转出，之后收到的雨额会先拿来还；撤销争议会自动退回。', session.me.owed)}</p>{/if}
    <Notices ondone={async () => { await refreshMe(); load(); }} />
    {#if banner}<p class="footnote" role="status" transition:slide={unfold()}>{banner}</p>{/if}
    {#if credit && !credit.depositOn && !credit.withdrawOn}<p class="footnote">{t('转入、转出 Credit 还没开放。')}</p>{/if}
    {#if credit && panel}<div class="sheet" transition:slide={unfold()}>{#key panel}<div in:fly={{ x: panel === 'out' ? 56 : -56, duration: dur(380), easing: quintOut }} out:fly={{ x: panel === 'out' ? -56 : 56, duration: dur(200) }}><CreditPanel dir={panel} {credit} balance={session.me.balance ?? '0.00'} ondone={async (said) => { if (said) { panel = null; banner = said; scrollTo({ top: 0, behavior: 'smooth' }); } await refreshMe(); load(); if (said) show('out'); }} /></div>{/key}</div>{/if}
    </div>
    <div class="col main">

    <h2 class="section-head">{t('记录')}</h2>
    {#if items && items.length}
      <div class="group">
        {#each items as it, i (it.id)}
          {#snippet body()}
            <span class="grow"><span>{KIND[it.kind] ?? it.kind}{it.title ? ` · ${it.title}` : it.note ? ` · ${it.note}` : ''}</span><span class="footnote">{when(it.at)}</span></span>
            <span class={{ plus: !it.delta.startsWith('-') }}><Amount value={it.delta.startsWith('-') ? it.delta : `+${it.delta}`} /></span>
          {/snippet}
          {#if it.code || it.order}<a class="row rise" style="--i:{Math.min(i, 12)}" href={it.code ? `/r/${it.code}` : `/pay/${it.order}`}>{@render body()}</a>{:else}<div class="row rise" style="--i:{Math.min(i, 12)}">{@render body()}</div>{/if}
        {/each}
      </div>
      {#if more}<button class="btn btn-plain older" disabled={reading} onclick={older}>{t('再往前')}</button>{/if}
    {:else if items}
      <p class="footnote under">{t('还没有记录。')}</p>
    {:else}
      <div class="bone" style="height: 208px" aria-busy="true"></div>
    {/if}
    </div>
    <div class="col tail">
    {#if session.me.letters}
      <h2 class="section-head">{t('私信提醒')}</h2>
      <div class="group">
        {#if session.me.letters === 'relogin'}
          <a class="row" href={loginUrl('/wallet')}><span class="grow"><span>{t('重新登录一次就能收到')}</span><span class="footnote">{t('争议、冻结、LDC 红包付不出去时，会在 LINUX DO 私信你')}</span></span></a>
        {:else}
          <label class="row"><span class="grow"><span>{t('有事时私信我')}</span><span class="footnote">{t('争议、冻结、LDC 红包付不出去时，在 LINUX DO 私信你')}</span></span>
            <input type="checkbox" class="switch" checked={session.me.letters === 'on'} onchange={(e) => letters(e.currentTarget.checked)} /></label>
        {/if}
      </div>
    {/if}
    <Blocks />
    <button class="btn btn-plain logout" onclick={logout}>{t('退出登录')}</button>
    </div></div>
  {/if}
</main>

<style>
  .bal { position: relative; width: fit-content; margin: 4px 0 20px; }
  .bal.got { animation: bump 0.5s cubic-bezier(0.3, 1.8, 0.4, 1) 0.7s; }
  @keyframes bump { 35% { transform: scale(1.06); } }
  /* The old and the new panel lie on each other while they trade places. */
  .sheet { display: grid; overflow: hidden; margin: 0 -4px; padding: 0 4px; }
  .sheet > div { grid-area: 1 / 1; min-width: 0; }
  .acts .btn { gap: 6px; transition: background 0.25s ease, color 0.25s ease, transform 0.35s cubic-bezier(0.3, 1.6, 0.4, 1); }
  .acts [aria-expanded='true'] { background: color-mix(in srgb, var(--blue) 16%, transparent); color: var(--blue); }
  .acts :global(svg) { transition: transform 0.45s cubic-bezier(0.3, 1.8, 0.4, 1); }
  .acts [aria-expanded='true']:first-of-type :global(svg) { transform: translateY(2px); }
  .acts [aria-expanded='true']:last-of-type :global(svg) { transform: translateY(-2px); }
  .older { width: 100%; margin-top: 12px; }
  .acts { display: flex; gap: 10px; flex-wrap: wrap; }
  .grow { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .frozen { margin: 16px 0 0; padding: 14px 16px; border-radius: var(--r-card); background: color-mix(in srgb, var(--red) 12%, var(--card)); font-size: 15px; }
  .under { margin: 0 16px; }
  .plus { color: light-dark(#1f8a3b, #30d158); }
  .logout { margin-top: 32px; width: 100%; color: var(--red); }
</style>
