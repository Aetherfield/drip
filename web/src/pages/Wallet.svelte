<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { fly, slide } from 'svelte/transition';
  import { quintOut } from 'svelte/easing';
  import Icon from '../lib/Icon.svelte';
  import Blocks from '../lib/Blocks.svelte';
  import { byDay } from '../lib/days';
  import Tile from '../lib/Tile.svelte';
  import type { IconName } from '../lib/icons';
  import Splash from '../lib/Splash.svelte';
  import Bell from '../lib/Bell.svelte';
  import Amount from '../lib/Amount.svelte';
  import Notices from '../lib/Notices.svelte';
  import Card from '../lib/Card.svelte';
  import SignPad from '../lib/SignPad.svelte';
  import CardIssue from '../lib/CardIssue.svelte';
  import InvitePanel from '../lib/InvitePanel.svelte';
  import SendTo from '../lib/SendTo.svelte';
  import { TIER, type Tier } from '../lib/card';
  import Swatches from '../lib/Swatches.svelte';
  import { FACES, upTo, type Face } from '../lib/cover';
  import CreditPanel from '../lib/CreditPanel.svelte';
  import { dur, reduced, unfold } from '../lib/motion';
  import { api, loginUrl, type Credit } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';

  type Item = { id: number; delta: string; after: string; kind: string; at: string; title: string | null; code: string | null; order: string | null; note: string | null };
  let items = $state<Item[] | null>(null);
  let more = $state(false);
  let reading = $state(false);
  let credit = $state<Credit | null>(null);
  let panel = $state<'in' | 'out' | 'to' | null>(null);
  let banner = $state('');
  let splash = $state<'in' | 'out' | null>(null);
  function show(dir: 'in' | 'out') { if (reduced()) return; splash = null; requestAnimationFrame(() => (splash = dir)); setTimeout(() => (splash = null), 1500); }
  const toggle = (d: 'in' | 'out' | 'to') => (panel = panel === d ? null : d);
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

  const mine = $derived(session.me?.card ?? null);
  let el = $state<HTMLElement>(), turned = $state(false), sure = $state('');
  // The card is handed over once, on the first visit here.
  let play = $state<'first' | 'again' | null>(null), seen = false;
  $effect(() => { if (mine && !mine.greeted && !seen) { seen = true; play = 'first'; api('/card/greeted', { body: {} }).catch(() => {}); } });
  const played = () => { play = null; if (session.me?.card) session.me.card.greeted = true; };
  function replay() { turned = false; play = 'again'; }
  async function cvv(fresh: boolean) {
    const r = await api<{ cvv: string }>('/card/cvv', { body: { fresh } });
    if (session.me?.card) { session.me.card.cvv = true; if (fresh) session.me.card.locked = null; }
    return r.cvv;
  }
  /** As it is stamped on a card, the same in every language. */
  const stamp = (x: string) => { const d = new Date(x), two = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}.${two(d.getMonth() + 1)}.${two(d.getDate())}`; };
  /** `wrote`: signed just now, so the card shows it being written. */
  let signing = $state(false), wrote = $state(false);
  async function saveSign(png: string | null) { const { sign } = await api<{ sign: string | null }>('/card/sign', { body: { png } }); wrote = !!sign; if (session.me?.card) session.me.card.sign = sign; }
  const twice = (what: string) => { if (sure === what) { sure = ''; return true; } sure = what; setTimeout(() => (sure = ''), 4000); return false; };
  async function setTier(tier: Tier) { if (tier === 'drip' && !twice('tier')) return; await api('/card/tier', { body: { tier } }).catch(() => {}); await refreshMe(); tiers++; }
  const plain = (tier: Tier): Face => (tier === 'max' ? 'rain' : 'steel');
  async function wear(face: Face) { if (!mine || !session.me?.card) return; const f = face === plain(mine.tier) ? null : face, was = session.me.card.face; session.me.card.face = f; try { await api('/card/face', { body: { face: f } }); } catch { if (session.me?.card) session.me.card.face = was; } }
  async function resign() { if (!twice('staff')) return; await api('/admin/staff/end', { body: { id: session.me!.user!.id } }).catch(() => {}); await refreshMe(); }
  /** Which invitations there are depends on the card. */
  let tiers = $state(0);
  async function mint() { await api('/dev/mint', { method: 'POST', body: {} }); await refreshMe(); load(); }
  async function letters(on: boolean) {
    try { await api('/letters', { body: { on } }); if (session.me) session.me.letters = on ? 'on' : 'off'; } catch { await refreshMe(); }
  }
  async function logout() { await api('/auth/logout', { method: 'POST', body: {} }); await refreshMe(); go('/'); }
  const at = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const LOOK: Record<string, [IconName, string]> = { send: ['mail', '#ff3b30'], grab: ['gift', '#ff9500'], refund: ['back', '#8e8e93'], deposit: ['down', '#0a84ff'], withdraw: ['up', '#5e5ce6'], transfer_in: ['swap', '#30b0c7'], transfer_out: ['swap', '#30b0c7'], dispute: ['warn', '#ff453a'], adjust: ['wrench', '#8e8e93'], mint: ['plus', '#34c759'] };
  const days = $derived(byDay(items ?? []));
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
    <div class={['slot', { got: splash === 'in', hid: play !== null }]}>
      {#if mine}<Card tier={mine.tier} face={mine.face} name={session.me.user.username} number={mine.number} since={stamp(mine.since)} inviter={mine.tier === 'drip' ? null : mine.inviter} {cvv} sign={mine.sign ?? null} {wrote} onsign={() => (signing = true)} onreplay={replay} bind:turned bind:el />{/if}
      {#if splash}<span class="splash"><Splash dir={splash} /></span>{/if}
    </div>
    {#if mine?.locked}<p class="frozen">{t('有人输错了 5 次 CVV，用卡付停到 {0}。登录付款不受影响。在卡背面换一个 CVV，马上就能恢复。', at(mine.locked))}</p>{/if}
    <div class="have"><span class="subhead">{t('余额')}</span><Amount value={session.me.balance ?? '0.00'} size={40} tween /></div>
    <div class="acts">
      <a href="/send"><Icon icon="mail" size={22} />{t('发红包')}</a>
      <button aria-expanded={panel === 'to'} onclick={() => toggle('to')}><Icon icon="swap" size={22} />{t('转账')}</button>
      {#if credit?.depositOn}<button aria-expanded={panel === 'in'} onclick={() => toggle('in')}><Icon icon="down" size={22} />{t('转入')}</button>{/if}
      {#if credit?.withdrawOn}<button aria-expanded={panel === 'out'} onclick={() => toggle('out')}><Icon icon="up" size={22} />{t('转出')}</button>{/if}
      {#if session.me.canMint}<button onclick={mint}><Icon icon="plus" size={22} />{t('领 100 测试雨额')}</button>{/if}
    </div>
    {#if session.me.banned}<p class="frozen">{t('你的号被站长封了，不能抢也不能发红包：{0}。雨额还是你的，可以转出。', session.me.banned.reason)}</p>{/if}
    {#if session.me.owed}<p class="frozen">{t('你有转入在 Credit 发起了争议，还差 {0} 雨额没扣回。还清之前不能发红包和转出，之后收到的雨额会先拿来还；撤销争议会自动退回。', session.me.owed)}</p>{/if}
    <Notices ondone={async () => { await refreshMe(); load(); }} />
    {#if banner}<p class="footnote" role="status" transition:slide={unfold()}>{banner}</p>{/if}
    {#if credit && !credit.depositOn && !credit.withdrawOn}<p class="footnote">{t('转入、转出 Credit 还没开放。')}</p>{/if}
    {#if panel === 'to'}<div class="sheet" transition:slide={unfold()}><div class="to"><SendTo ondone={() => { panel = null; show('out'); load(); }} /></div></div>{/if}
    {#if credit && (panel === 'in' || panel === 'out')}<div class="sheet" transition:slide={unfold()}>{#key panel}<div in:fly={{ x: panel === 'out' ? 56 : -56, duration: dur(380), easing: quintOut }} out:fly={{ x: panel === 'out' ? -56 : 56, duration: dur(200) }}><CreditPanel dir={panel} {credit} balance={session.me.balance ?? '0.00'} ondone={async (said) => { if (said) { panel = null; banner = said; scrollTo({ top: 0, behavior: 'smooth' }); } await refreshMe(); load(); if (said) show('out'); }} /></div>{/key}</div>{/if}
    </div>
    <div class="col main">

    {#if items && items.length}
      {#each days as d (d.name)}
        <h2 class="section-head">{d.name}</h2>
        <div class="group">
          {#each d.items as it (it.id)}
            {#snippet body()}
              <Tile round icon={LOOK[it.kind]?.[0] ?? 'drop'} tint={LOOK[it.kind]?.[1] ?? '#8e8e93'} />
              <span class="grow"><span class="one">{it.title || KIND[it.kind] || it.kind}</span><span class="footnote one">{it.title ? `${KIND[it.kind]} · ` : it.note ? `${it.note} · ` : ''}{at(it.at)}</span></span>
              <span class={{ plus: !it.delta.startsWith('-') }}><Amount value={it.delta.startsWith('-') ? it.delta : `+${it.delta}`} /></span>
            {/snippet}
            {#if it.code || it.order}<a class="row" href={it.code ? `/r/${it.code}` : `/pay/${it.order}`}>{@render body()}</a>{:else}<div class="row">{@render body()}</div>{/if}
          {/each}
        </div>
      {/each}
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
          <Bell />
        {/if}
      </div>
    {/if}
    {#if mine && (mine.given !== 'drip' || (session.me.isAdmin && !session.me.isOwner))}
      <h2 class="section-head">{t('身份')}</h2>
      <div class="group">
        {#if mine.given !== 'drip'}<div class="row"><span class="grow">{mine.tier === 'drip' ? t('普通版') : t('在用 {0}', TIER[mine.tier])}</span>
          {#if mine.tier === 'drip'}<button class="small" onclick={() => setTier(mine.given)}>{t('重新用 {0}', TIER[mine.given])}</button>
          {:else}<button class={['small', { red: sure === 'tier' }]} onclick={() => setTier('drip')}>{sure === 'tier' ? t('再点一次') : t('退回普通版')}</button>{/if}</div>{/if}
        {#if mine.tier !== 'drip' && session.me.features?.includes('face')}<div class="row"><span class="k">{t('卡面')}</span><Swatches label={t('卡面')} options={upTo(FACES, mine.tier)} value={mine.face ?? plain(mine.tier)} onpick={wear} /></div>{/if}
        {#if session.me.isAdmin && !session.me.isOwner}<div class="row"><span class="grow">{t('你是管理员')}</span><button class={['small', { red: sure === 'staff' }]} onclick={resign}>{sure === 'staff' ? t('再点一次') : t('不当了')}</button></div>{/if}
      </div>
    {/if}
    {#if !session.me.isAdmin}{#key tiers}<InvitePanel head={t('邀请')} />{/key}{/if}
    <Blocks />
    <button class="btn btn-plain logout" onclick={logout}>{t('退出登录')}</button>
    </div></div>
  {/if}
</main>
{#if signing}<SignPad signed={!!mine?.sign} onsave={saveSign} onclose={() => (signing = false)} />{/if}
{#if play && mine && session.me?.user}<CardIssue look={play === 'first' ? 'drip' : mine.tier} face={play === 'first' ? null : mine.face} inviter={play === 'again' && mine.tier !== 'drip' ? mine.inviter ?? '' : ''} again={play === 'again'} name={session.me.user.username} number={mine.number} to={el} ondone={played} />{/if}

<style>
  .slot { position: relative; max-width: 420px; aspect-ratio: 1.586; } .slot.hid { visibility: hidden; }
  .have { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; max-width: 420px; margin: 18px 4px 0; }
  .splash { position: absolute; inset: 0; overflow: hidden; border-radius: var(--r-bank); pointer-events: none; }
  .small { flex: none; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; } .small.red { color: #fff; background: #d8352a; }
  .to { padding-top: 10px; }
  .slot.got { animation: bump 0.5s cubic-bezier(0.3, 1.8, 0.4, 1) 0.7s; }
  @keyframes bump { 35% { transform: scale(1.03); } }
  .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  /* The old and the new panel lie on each other while they trade places. */
  .sheet { display: grid; overflow: hidden; margin: 0 -4px; padding: 0 4px; }
  .sheet > div { grid-area: 1 / 1; min-width: 0; }
  /* One tile for each thing to do, as under a contact. */
  .acts { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 10px; margin: 14px 0 4px; }
  .acts > * { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; min-height: 68px; border-radius: 20px; background: var(--card); color: var(--blue); font-size: 13px; font-weight: 600; transition: background 0.3s ease, color 0.3s ease, transform 0.35s cubic-bezier(0.3, 1.6, 0.4, 1); }
  .acts > :active { transform: scale(0.95); transition-duration: 0.08s; }
  .acts [aria-expanded='true'] { background: var(--blue-fill); color: #fff; }
  .older { width: 100%; margin-top: 12px; }
  .grow { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .frozen { margin: 16px 0 0; padding: 14px 16px; border-radius: var(--r-card); background: color-mix(in srgb, var(--red) 12%, var(--card)); font-size: 15px; }
  .under { margin: 0 16px; }
  .plus { color: light-dark(#1f8a3b, #30d158); }
  .logout { margin-top: 32px; width: 100%; color: var(--red); }
</style>
