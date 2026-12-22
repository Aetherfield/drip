<script lang="ts">
  import { onMount } from 'svelte';
  import { faMagnifyingGlass } from '@fortawesome/free-solid-svg-icons';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, ApiError, avatar } from '../lib/api';
  import { session, refreshMe } from '../lib/state.svelte';

  type Overview = { users: number; usersToday: number; packets: number; packetsLive: number; grabsToday: number; inWallets: string; inPackets: string; issued: string };
  type U = { id: number; username: string; name: string | null; avatar: string | null; trust: number; seenAt: string; balance: string };
  type L = { id: number; user: string; delta: string; after: string; kind: string; ref: string | null; at: string };

  let tab = $state<'overview' | 'users' | 'ledger'>('overview');
  let ov = $state<Overview | null>(null);
  let users = $state<U[]>([]);
  let ledger = $state<L[]>([]);
  let q = $state('');
  let picked = $state<U | null>(null);
  let amount = $state('');
  let reason = $state('');
  let msg = $state('');
  let denied = $state(false);

  const KIND: Record<string, string> = { send: '发红包', grab: '抢到', refund: '退回', mint: '测试发放', adjust: '站长调整', transfer_in: '收到转账', transfer_out: '转账', deposit: '转入', withdraw: '转出' };
  const when = (s: string) => new Date(s).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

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
      msg = `好了，${picked.username} 现在有 ${r.balance}`;
      picked.balance = r.balance;
      amount = ''; reason = '';
      loadOverview(); if (picked.id === session.me?.user?.id) refreshMe();
    } catch (e) {
      msg = e instanceof ApiError ? ({ balance: '扣完会变成负数，不行', bad_input: '金额或理由不对' } as Record<string, string>)[e.code] ?? e.code : '失败了';
    }
  }
  const valid = $derived(/^\d{1,9}(\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0 && reason.trim().length > 0);
</script>

<main class="page wide">
  <h1 class="large-title">管理后台</h1>
  {#if denied}
    <p class="subhead">这里只有站长能进。</p>
  {:else}
    <div class="seg" role="tablist">
      {#each [['overview', '总览'], ['users', '用户'], ['ledger', '流水']] as [v, label]}
        <button role="tab" aria-selected={tab === v} class={{ on: tab === v }} onclick={() => (tab = v as typeof tab)}>{label}</button>
      {/each}
    </div>

    {#if tab === 'overview' && ov}
      <div class="tiles">
        <div class="tile rise" style="--i:0"><span class="footnote">用户</span><span class="big num">{ov.users}</span><span class="footnote">今天来过 {ov.usersToday}</span></div>
        <div class="tile rise" style="--i:1"><span class="footnote">红包</span><span class="big num">{ov.packets}</span><span class="footnote">进行中 {ov.packetsLive}</span></div>
        <div class="tile rise" style="--i:2"><span class="footnote">今天被抢</span><span class="big num">{ov.grabsToday}</span><span class="footnote">份</span></div>
        <div class="tile rise" style="--i:3"><span class="footnote">钱包里</span><span class="big"><Amount value={ov.inWallets} tween /></span><span class="footnote">所有人余额合计</span></div>
        <div class="tile rise" style="--i:4"><span class="footnote">红包里</span><span class="big"><Amount value={ov.inPackets} tween /></span><span class="footnote">还没被抢的</span></div>
        <div class="tile rise" style="--i:5"><span class="footnote">凭空发出</span><span class="big"><Amount value={ov.issued} tween /></span><span class="footnote">测试发放 + 站长调整</span></div>
      </div>
      <p class="footnote">钱包里 + 红包里，应该等于凭空发出（接上 Credit 之后再加上转入减转出）。对不上就是有 bug。</p>
    {/if}

    {#if tab === 'users'}
      <label class="search group"><Icon icon={faMagnifyingGlass} size={14} /><input bind:value={q} placeholder="用户名或 ID" /></label>
      <div class="group">
        {#each users as u, i (u.id)}
          <button class={["row rise", { sel: picked?.id === u.id }]} style="--i:{Math.min(i, 12)}" onclick={() => { picked = u; msg = ''; }}>
            {#if avatar(u.avatar, 64)}<img class="av" src={avatar(u.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}
            <span class="grow"><span>{u.username} <span class="footnote">L{u.trust} · #{u.id}</span></span><span class="footnote">最近 {when(u.seenAt)}</span></span>
            <Amount value={u.balance} />
          </button>
        {/each}
      </div>
      {#if picked}
        <h2 class="section-head">给 {picked.username} 调雨额</h2>
        <div class="group">
          <label class="row"><span class="k">金额</span><input class="num" inputmode="decimal" bind:value={amount} placeholder="0.00" /><span class="drop"></span></label>
          <label class="row"><span class="k">理由</span><input bind:value={reason} maxlength="100" placeholder="会写进流水，对方看得到" /></label>
        </div>
        <div class="acts">
          <button class="btn btn-dark" disabled={!valid} onclick={() => apply(1)}>加</button>
          <button class="btn btn-plain danger" disabled={!valid} onclick={() => apply(-1)}>扣</button>
        </div>
        {#if msg}<p class="footnote">{msg}</p>{/if}
      {/if}
    {/if}

    {#if tab === 'ledger'}
      <div class="group">
        {#each ledger as l, i (l.id)}
          <div class="row rise" style="--i:{Math.min(i, 12)}">
            <span class="grow"><span>{l.user} · {KIND[l.kind] ?? l.kind}{l.ref && l.kind === 'adjust' ? `：${l.ref}` : ''}</span><span class="footnote">{when(l.at)} · 余额 {l.after}</span></span>
            <span class={{ plus: !l.delta.startsWith('-') }}><Amount value={l.delta.startsWith('-') ? l.delta : `+${l.delta}`} /></span>
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</main>

<style>
  .wide { max-width: 860px; }
  .seg { display: inline-grid; grid-auto-flow: column; padding: 2px; border-radius: 10px; background: var(--fill); margin: 16px 0 20px; }
  .seg button { height: 32px; padding: 0 18px; border-radius: 8px; font-size: 15px; }
  .seg .on { background: var(--card); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12); font-weight: 600; }
  .tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(160px, 1fr)); gap: 12px; }
  .tile { display: flex; flex-direction: column; gap: 4px; padding: 16px; border-radius: var(--r-card); background: var(--card); }
  .big { font-family: var(--mono); font-weight: 600; font-size: 28px; }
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
