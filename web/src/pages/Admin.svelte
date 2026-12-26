<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { unfold } from '../lib/motion';
  import Oops from '../lib/Oops.svelte';
  import Icon from '../lib/Icon.svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import Seg from '../lib/Seg.svelte';
  import Disputes from '../lib/Disputes.svelte';
  import JudgePanel from '../lib/JudgePanel.svelte';
  import PromoPanel from '../lib/PromoPanel.svelte';
  import HumanPanel from '../lib/HumanPanel.svelte';
  import Flags from '../lib/Flags.svelte';
  import Staff from '../lib/Staff.svelte';
  import PointsPanel from '../lib/PointsPanel.svelte';
  import PurseKey from '../lib/PurseKey.svelte';
  import SpareKey from '../lib/SpareKey.svelte';
  import Merchant from '../lib/Merchant.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, ApiError, avatar } from '../lib/api';
  import { session, refreshMe } from '../lib/state.svelte';

  type Purse = { trouble: 'login' | 'shield' | 'other' | 'down' | 'silent' | null; heardAt: string | null; readAt: string | null; available: string | null; soon: string | null; free: string | null; short: boolean };
  const TROUBLE = $derived({ login: t('Credit 登录过期了，去容器里重新登录'), shield: t('Credit 弹了人机验证，去容器里过一下'), other: t('容器里登录的不是你的号'), down: t('Credit 打不开，恢复后会自己接着读'), silent: t('容器没有消息了，去看看它还在不在跑') });
  type Overview = { users: number; usersToday: number; packets: number; packetsLive: number; grabsToday: number; inWallets: string; inPackets: string; issued: string; keep: Record<'total' | 'available' | 'wallets' | 'packets' | 'sending' | 'disputed' | 'owed', string>; purse?: Purse | null };
  type U = { id: number; username: string; name: string | null; avatar: string | null; trust: number; seenAt: string; balance: string; owed: string | null; banned: { reason: string } | null };
  type L = { id: number; user: string; delta: string; after: string; kind: string; ref: string | null; at: string };

  let tab = $state<'overview' | 'users' | 'ledger' | 'disputes' | 'merchant' | 'human' | 'promo' | 'judge' | 'staff' | 'flags' | 'points'>('overview');
  let ov = $state<Overview | null>(null);
  let users = $state<U[]>([]);
  let ledger = $state<L[]>([]);
  let q = $state('');
  let which = $state<'all' | 'banned'>('all');
  let why = $state('');
  const live = $derived(session.me?.disputes ?? 0);
  let picked = $state<U | null>(null);
  let amount = $state('');
  let reason = $state('');
  let msg = $state('');
  let denied = $state(false);

  const KIND: Record<string, string> = { send: t('发红包'), grab: t('抢到'), refund: t('退回'), mint: t('测试发放'), adjust: t('站长调整'), transfer_in: t('收到转账'), transfer_out: t('转账'), deposit: t('转入'), withdraw: t('转出'), dispute: t('争议') };
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  async function guard<T>(f: () => Promise<T>) {
    try { return await f(); } catch (e) { if (e instanceof ApiError && (e.code === 'admin' || e.code === 'login')) denied = true; throw e; }
  }
  const loadOverview = () => guard(async () => (ov = await api<Overview>('/admin/overview')));
  const loadUsers = () => guard(async () => (users = (await api<{ items: U[] }>(`/admin/users?q=${encodeURIComponent(q)}${which === 'banned' ? '&banned=1' : ''}`)).items));
  const loadLedger = () => guard(async () => (ledger = (await api<{ items: L[] }>('/admin/ledger')).items));

  onMount(() => { loadOverview().catch(() => {}); loadUsers().catch(() => {}); });
  $effect(() => { if (tab === 'ledger') loadLedger().catch(() => {}); });
  $effect(() => { void which; void q; const h = setTimeout(() => loadUsers().catch(() => {}), 250); return () => clearTimeout(h); });

  async function apply(sign: 1 | -1) {
    if (!picked) return;
    msg = '';
    try {
      const r = await api<{ balance: string }>('/admin/adjust', { body: { userId: picked.id, amount: (sign < 0 ? '-' : '') + amount.trim(), reason } });
      msg = t('好了，{0} 现在有 {1}', picked.username, r.balance);
      picked.balance = r.balance;
      amount = ''; reason = '';
      loadOverview(); if (picked.id === session.me?.user?.id) refreshMe();
    } catch (e) {
      msg = e instanceof ApiError ? ({ balance: t('扣完会变成负数，不行'), bad_input: t('金额或理由不对') } as Record<string, string>)[e.code] ?? e.code : t('失败了');
    }
  }
  async function ban(reason: string | null) {
    if (!picked) return;
    msg = '';
    try {
      await api('/admin/ban', { body: { userId: picked.id, reason } });
      picked.banned = reason === null ? null : { reason };
      msg = reason === null ? t('解封了 {0}', picked.username) : t('封了 {0}', picked.username);
      why = ''; loadUsers().catch(() => {});
    } catch (e) { msg = e instanceof ApiError && e.code === 'bad_input' ? t('不能封站长，理由也要写') : t('失败了'); }
  }
  const valid = $derived(/^\d{1,9}(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0 && reason.trim().length > 0);
  const TABS = $derived([['overview', t('总览')], ['users', t('用户')], ['ledger', t('流水')], ['disputes', live ? t('争议 {0}', live) : t('争议##tab')], ['merchant', t('商户')], ['human', t('验证##tab')], ['promo', t('立减')], ['judge', t('判题')], ['staff', t('管理员')], ['flags', t('功能')], ['points', t('三方积分')]] as const);
  // Eleven in a row do not fit a phone, and a slider cannot be scrolled: dragging it moves the thumb. There they stand in rows.
  const roomy = new MediaQuery('min-width: 1060px');
</script>

{#if denied}
  <Oops oops={{ kind: 'admin' }} />
{:else}
<main class="page broad">
  <h1 class="large-title">{t('管理后台')}</h1>
    {#if roomy.current}<div class="tabs"><Seg label={t('栏目')} bind:value={tab} options={TABS} /></div>
    {:else}<div class="tabs cells" role="radiogroup" aria-label={t('栏目')}>{#each TABS as [v, text] (v)}<button role="radio" aria-checked={tab === v} onclick={() => (tab = v)}>{text}</button>{/each}</div>{/if}
    {#if tab === 'merchant'}<Merchant />{#if session.me?.isOwner}<SpareKey /><PurseKey />{/if}{/if}
    {#if tab === 'staff'}<Staff />{/if}
    {#if tab === 'flags'}<Flags />{/if}
    {#if tab === 'points'}<PointsPanel />{/if}
    {#if tab === 'human'}<HumanPanel />{/if}
    {#if tab === 'promo'}<PromoPanel />{/if}
    {#if tab === 'judge'}<JudgePanel />{/if}
    {#if tab === 'disputes'}<Disputes />{/if}

    {#if tab === 'overview' && ov}
      <section class="keep pane rise">
        <span class="subhead">{t('你的 Credit 号里至少留')}</span>
        <span class="huge"><span class="num">{ov.keep.total}</span> <span class="title2">LDC</span></span>
        <span class="subhead">{t('可用加未来的 LDC 合计。其中')}<b>{t('可用')}</b>{t('要有')} <span class="num">{ov.keep.available}</span>{t('，够今天转出。')}</span>
        <dl>
          <div><dt>{t('大家钱包里')}</dt><dd class="num">{ov.keep.wallets}</dd></div>
          <div><dt>{t('红包里没抢的')}</dt><dd class="num">{ov.keep.packets}</dd></div>
          <div><dt>{t('正在转出')}</dt><dd class="num">{ov.keep.sending}</dd></div>
          <div><dt>{t('争议里，会被退走')}</dt><dd class="num">{ov.keep.disputed}</dd></div>
        </dl>
        {#if ov.purse}
          <div class="purse">
            {#if ov.purse.free !== null}
              <span class="line"><span class="headline">{ov.purse.short ? t('还差') : t('你能花')}</span><b class={["big", "num", { short: ov.purse.short, old: ov.purse.trouble }]}>{ov.purse.free}</b></span>
              <span class="footnote">{t('可用 {0}，未来 {1}，{2} 读到的', ov.purse.available ?? '', ov.purse.soon ?? '', new Date(ov.purse.readAt!).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }))}</span>
            {:else if !ov.purse.trouble}<span class="footnote">{t('等容器第一次读到余额')}</span>{/if}
            {#if ov.purse.trouble}<span class="footnote warn" role="status">{TROUBLE[ov.purse.trouble]}</span>{/if}
          </div>
        {/if}
        {#if ov.keep.owed !== '0.00'}<span class="footnote">{t('另外有人因为争议还欠着 {0}，这部分已经是你垫的。', ov.keep.owed)}</span>{/if}
      </section>
      <div class="tiles">
        <div class="tile pane rise" style="--i:0"><span class="footnote">{t('用户')}</span><span class="big num">{ov.users}</span><span class="footnote">{t('今天来过 {0}', ov.usersToday)}</span></div>
        <div class="tile pane rise" style="--i:1"><span class="footnote">{t('红包')}</span><span class="big num">{ov.packets}</span><span class="footnote">{t('进行中 {0}', ov.packetsLive)}</span></div>
        <div class="tile pane rise" style="--i:2"><span class="footnote">{t('今天被抢')}</span><span class="big num">{ov.grabsToday}</span><span class="footnote">{t('份')}</span></div>
        <div class="tile pane rise" style="--i:3"><span class="footnote">{t('钱包里')}</span><span class="big"><Amount value={ov.inWallets} tween /></span><span class="footnote">{t('所有人余额合计')}</span></div>
        <div class="tile pane rise" style="--i:4"><span class="footnote">{t('红包里')}</span><span class="big"><Amount value={ov.inPackets} tween /></span><span class="footnote">{t('还没被抢的')}</span></div>
        <div class="tile pane rise" style="--i:5"><span class="footnote">{t('应有总量')}</span><span class="big"><Amount value={ov.issued} tween /></span><span class="footnote">{t('发放 + 调整 + 转入 − 转出')}</span></div>
      </div>
      <p class="footnote">{t('钱包里 + 红包里，应该正好等于应有总量。对不上就是有 bug。')}</p>
    {/if}

    {#if tab === 'users'}
      <label class="search group"><Icon icon="search" size={14} /><input bind:value={q} placeholder={t('用户名或 ID')} /></label>
      <div class="which"><Seg small label={t('用户')} bind:value={which} options={[['all', t('全部')], ['banned', t('封了的')]]} /></div>
      <div class="group">
        {#each users as u, i (u.id)}
          <button class={["row rise", { sel: picked?.id === u.id }]} style="--i:{Math.min(i, 12)}" aria-expanded={picked?.id === u.id} onclick={() => { picked = picked?.id === u.id ? null : u; msg = ''; why = ''; amount = ''; reason = ''; }}>
            {#if avatar(u.avatar, 64)}<img class="av" src={avatar(u.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}
            <span class="grow"><span>{u.username} <span class="footnote">L{u.trust} · #<span class="copy whole">{u.id}</span>{u.owed ? t(' · 欠 {0}', u.owed) : ''}</span>{#if u.banned}<span class="ban">{t('已封')}</span>{/if}</span><span class="footnote">{u.banned ? `${u.banned.reason} · ` : ''}{t('最近 {0}', when(u.seenAt))}</span></span>
            <Amount value={u.balance} />
          </button>
          {#if picked?.id === u.id}<div class="tools" transition:slide={unfold()}>
        <h3 class="sub">{t('给 {0} 调雨额', picked.username)}</h3>
        <div class="inner">
          <label class="row"><span class="k">{t('金额')}</span><input class="num" inputmode="decimal" bind:value={amount} placeholder="0.00" /><span class="drop"></span></label>
          <label class="row"><span class="k">{t('理由')}</span><input bind:value={reason} maxlength="100" placeholder={t('会写进流水，对方看得到')} /></label>
        </div>
        <div class="acts">
          <button class="btn btn-dark" disabled={!valid} onclick={() => apply(1)}>{t('加')}</button>
          <button class="btn btn-plain danger" disabled={!valid} onclick={() => apply(-1)}>{t('扣')}</button>
        </div>
        <h3 class="sub">{picked.banned ? t('{0} 被封了', picked.username) : t('封 {0}', picked.username)}</h3>
        {#if picked.banned}
          <button class="btn btn-plain lift" onclick={() => ban(null)}>{t('解封')}</button>
        {:else}
          <div class="inner"><label class="row"><span class="k">{t('理由')}</span><input bind:value={why} maxlength="100" placeholder={t('对方看得到')} /></label></div>
          <button class="btn btn-plain danger lift" disabled={!why.trim()} onclick={() => ban(why.trim())}>{t('封禁')}</button>
          <p class="footnote">{t('不能抢、不能发，密钥也转不出去。余额还在，能转出到 Credit。')}</p>
        {/if}
        {#if msg}<p class="footnote" role="status">{msg}</p>{/if}
          </div>{/if}
        {/each}
      </div>
    {/if}

    {#if tab === 'ledger'}
      <div class="group">
        {#each ledger as l, i (l.id)}
          <div class="row rise" style="--i:{Math.min(i, 12)}">
            <span class="grow"><span>{l.user} · {KIND[l.kind] ?? l.kind}{l.ref && l.kind === 'adjust' ? t('：{0}', l.ref) : ''}</span><span class="footnote">{t('{0} · 余额 {1}', when(l.at), l.after)}</span></span>
            <span class={{ plus: !l.delta.startsWith('-') }}><Amount value={l.delta.startsWith('-') ? l.delta : `+${l.delta}`} /></span>
          </div>
        {/each}
      </div>
    {/if}
</main>
{/if}

<style>
  /* As wide as its longest label asks, times five; phones scroll it. */
  .tabs { margin: 16px 0; }
  .cells { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 6px; }
  .cells button { min-height: 44px; padding: 0 4px; border-radius: 14px; background: var(--fill); font-size: 15px; font-weight: 500; line-height: 1.2; transition: background 0.2s ease; }
  .cells [aria-checked='true'] { background: var(--blue-fill); color: #fff; }
  .tabs > :global(.seg) { width: max-content; min-width: min(100%, 420px); }
  .purse { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; padding-top: 14px; border-top: 1px solid var(--sep); }
  .purse .line { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; } .purse .short { color: var(--red); } .purse .old { opacity: .5; } .purse .warn { color: var(--red); }
  .keep { display: flex; flex-direction: column; gap: 6px; padding: 20px; margin-bottom: 12px; border-radius: var(--r-card); }
  .huge { font-size: 44px; line-height: 1.15; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin: 10px 0 0; padding-top: 14px; border-top: 0.5px solid var(--sep); }
  dt { font-size: 13px; color: var(--label2); }
  dd { margin: 0; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; }
  @media (min-width: 880px) { .tiles { grid-template-columns: repeat(3, 1fr); } }
  .tools { padding: 4px 16px 16px; background: color-mix(in srgb, var(--fill) 45%, transparent); }
  .sub { margin: 14px 0 8px; font-size: 13px; font-weight: 600; color: var(--label2); }
  .inner { border-radius: 16px; background: var(--card); overflow: hidden; }
  .which { width: fit-content; margin: 12px 0; }
  .ban { margin-left: 6px; padding: 1px 7px; border-radius: 8px; font-size: 12px; font-weight: 600; color: var(--red); background: color-mix(in srgb, var(--red) 14%, transparent); }
  .lift { width: 100%; margin-top: 12px; }
  .tile { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-radius: var(--r-card); }
  .big { font-weight: 600; font-size: 28px; }
  .search { display: flex; align-items: center; gap: 10px; padding: 0 16px; height: 44px; margin-bottom: 12px; color: var(--label2); }
  .search input { flex: 1; border: 0; outline: none; background: transparent; color: var(--label); font-size: 16px; }
  button.row { width: 100%; text-align: left; }
  .row.sel { background: var(--fill); }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  .grow { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .k { min-width: 48px; }
  .row input { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; }
  .acts { display: flex; gap: 10px; margin-top: 12px; }
  .acts .btn { flex: 1; }
  .danger { color: var(--red); }
  .plus { color: light-dark(#1f8a3b, #30d158); }
</style>
