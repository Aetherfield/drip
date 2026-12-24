<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import Seg from '../lib/Seg.svelte';
  import Disputes from '../lib/Disputes.svelte';
  import Merchant from '../lib/Merchant.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, ApiError, avatar } from '../lib/api';
  import { session, refreshMe } from '../lib/state.svelte';

  type Overview = { users: number; usersToday: number; packets: number; packetsLive: number; grabsToday: number; inWallets: string; inPackets: string; issued: string; keep: Record<'total' | 'available' | 'wallets' | 'packets' | 'sending' | 'disputed' | 'owed', string> };
  type U = { id: number; username: string; name: string | null; avatar: string | null; trust: number; seenAt: string; balance: string; owed: string | null };
  type L = { id: number; user: string; delta: string; after: string; kind: string; ref: string | null; at: string };

  let tab = $state<'overview' | 'users' | 'ledger' | 'disputes' | 'merchant'>('overview');
  let ov = $state<Overview | null>(null);
  let users = $state<U[]>([]);
  let ledger = $state<L[]>([]);
  let q = $state('');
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
  const loadUsers = () => guard(async () => (users = (await api<{ items: U[] }>(`/admin/users?q=${encodeURIComponent(q)}`)).items));
  const loadLedger = () => guard(async () => (ledger = (await api<{ items: L[] }>('/admin/ledger')).items));

  onMount(() => { loadOverview().catch(() => {}); loadUsers().catch(() => {}); });
  $effect(() => { if (tab === 'ledger') loadLedger().catch(() => {}); });
  $effect(() => { const t = q; const h = setTimeout(() => loadUsers().catch(() => {}), 250); return () => clearTimeout(h); });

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
  const valid = $derived(/^\d{1,9}(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0 && reason.trim().length > 0);
</script>

<main class="page broad">
  <h1 class="large-title">{t('管理后台')}</h1>
  {#if denied}
    <p class="subhead">{t('这里只有站长能进。')}</p>
  {:else}
    <div class="tabs"><Seg label={t('栏目')} bind:value={tab} options={[['overview', t('总览')], ['users', t('用户')], ['ledger', t('流水')], ['disputes', live ? t('争议 {0}', live) : t('争议##tab')], ['merchant', t('商户')]]} /></div>
    {#if tab === 'merchant'}<Merchant />{/if}
    {#if tab === 'disputes'}<Disputes />{/if}

    {#if tab === 'overview' && ov}
      <section class="keep rise">
        <span class="subhead">{t('你的 Credit 号里至少留')}</span>
        <span class="huge"><span class="num">{ov.keep.total}</span> <span class="title2">LDC</span></span>
        <span class="subhead">{t('可用加未来的 LDC 合计。其中')}<b>{t('可用')}</b>{t('要有')} <span class="num">{ov.keep.available}</span>{t('，够今天转出。')}</span>
        <dl>
          <div><dt>{t('大家钱包里')}</dt><dd class="num">{ov.keep.wallets}</dd></div>
          <div><dt>{t('红包里没抢的')}</dt><dd class="num">{ov.keep.packets}</dd></div>
          <div><dt>{t('正在转出')}</dt><dd class="num">{ov.keep.sending}</dd></div>
          <div><dt>{t('争议里，会被退走')}</dt><dd class="num">{ov.keep.disputed}</dd></div>
        </dl>
        {#if ov.keep.owed !== '0.00'}<span class="footnote">{t('另外有人因为争议还欠着 {0}，这部分已经是你垫的。', ov.keep.owed)}</span>{/if}
      </section>
      <div class="tiles">
        <div class="tile rise" style="--i:0"><span class="footnote">{t('用户')}</span><span class="big num">{ov.users}</span><span class="footnote">{t('今天来过 {0}', ov.usersToday)}</span></div>
        <div class="tile rise" style="--i:1"><span class="footnote">{t('红包')}</span><span class="big num">{ov.packets}</span><span class="footnote">{t('进行中 {0}', ov.packetsLive)}</span></div>
        <div class="tile rise" style="--i:2"><span class="footnote">{t('今天被抢')}</span><span class="big num">{ov.grabsToday}</span><span class="footnote">{t('份')}</span></div>
        <div class="tile rise" style="--i:3"><span class="footnote">{t('钱包里')}</span><span class="big"><Amount value={ov.inWallets} tween /></span><span class="footnote">{t('所有人余额合计')}</span></div>
        <div class="tile rise" style="--i:4"><span class="footnote">{t('红包里')}</span><span class="big"><Amount value={ov.inPackets} tween /></span><span class="footnote">{t('还没被抢的')}</span></div>
        <div class="tile rise" style="--i:5"><span class="footnote">{t('应有总量')}</span><span class="big"><Amount value={ov.issued} tween /></span><span class="footnote">{t('发放 + 调整 + 转入 − 转出')}</span></div>
      </div>
      <p class="footnote">{t('钱包里 + 红包里，应该正好等于应有总量。对不上就是有 bug。')}</p>
    {/if}

    {#if tab === 'users'}
      <label class="search group"><Icon icon="search" size={14} /><input bind:value={q} placeholder={t('用户名或 ID')} /></label>
      <div class="group">
        {#each users as u, i (u.id)}
          <button class={["row rise", { sel: picked?.id === u.id }]} style="--i:{Math.min(i, 12)}" onclick={() => { picked = u; msg = ''; }}>
            {#if avatar(u.avatar, 64)}<img class="av" src={avatar(u.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}
            <span class="grow"><span>{u.username} <span class="footnote">L{u.trust} · #<span class="copy whole">{u.id}</span>{u.owed ? t(' · 欠 {0}', u.owed) : ''}</span></span><span class="footnote">{t('最近 {0}', when(u.seenAt))}</span></span>
            <Amount value={u.balance} />
          </button>
        {/each}
      </div>
      {#if picked}
        <h2 class="section-head">{t('给 {0} 调雨额', picked.username)}</h2>
        <div class="group">
          <label class="row"><span class="k">{t('金额')}</span><input class="num" inputmode="decimal" bind:value={amount} placeholder="0.00" /><span class="drop"></span></label>
          <label class="row"><span class="k">{t('理由')}</span><input bind:value={reason} maxlength="100" placeholder={t('会写进流水，对方看得到')} /></label>
        </div>
        <div class="acts">
          <button class="btn btn-dark" disabled={!valid} onclick={() => apply(1)}>{t('加')}</button>
          <button class="btn btn-plain danger" disabled={!valid} onclick={() => apply(-1)}>{t('扣')}</button>
        </div>
        {#if msg}<p class="footnote">{msg}</p>{/if}
      {/if}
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
  {/if}
</main>

<style>
  /* As wide as its longest label asks, times five; phones scroll it. */
  .tabs { margin: 16px 0; max-width: 100%; overflow-x: auto; scrollbar-width: none; }
  .tabs > :global(.seg) { width: max-content; min-width: min(100%, 420px); }
  .keep { display: flex; flex-direction: column; gap: 6px; padding: 20px; margin-bottom: 12px; border-radius: var(--r-card); background: var(--card); }
  .huge { font-size: 44px; line-height: 1.15; }
  dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px; margin: 10px 0 0; padding-top: 14px; border-top: 0.5px solid var(--sep); }
  dt { font-size: 13px; color: var(--label2); }
  dd { margin: 0; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; }
  @media (min-width: 880px) { .tiles { grid-template-columns: repeat(3, 1fr); } }
  .tile { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-radius: var(--r-card); background: var(--card); }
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
  .plus { color: #1f8a3b; }
</style>
