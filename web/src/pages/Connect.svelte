<script lang="ts">
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import Amount from '../lib/Amount.svelte';
  import Seg from '../lib/Seg.svelte';
  import Secret from '../lib/Secret.svelte';
  import { api, ApiError, loginUrl } from '../lib/api';
  import { shake, unfold } from '../lib/motion';
  import { session, refreshMe } from '../lib/state.svelte';

  type Key = { id: string; name: string; tail: string; limit: string | null; at: string; usedAt: string | null };
  type App = { pid: string; name: string; homeUrl: string; notifyUrl: string; returnUrl: string; paid: number; sum: string };
  type Order = { id: string; no: string; name: string; amount: string; status: 'paid' | 'refunded'; disputed: boolean; payer: string; at: string; notified: boolean; note: string | null; retrying: boolean };
  let tab = $state<'keys' | 'apps'>('keys');
  let d = $state<{ keys: Key[]; apps: App[] } | null>(null);
  let made = $state<[string, string][] | null>(null);
  let busy = $state(false);
  let msg = $state('');
  let button = $state<HTMLButtonElement>();
  let sure = $state('');

  let keyName = $state('lafish 红包站');
  let limit = $state('100');
  const BLANK = { name: '', homeUrl: '', notifyUrl: '', returnUrl: '' };
  let form = $state({ ...BLANK });
  let editing = $state<string | null>(null);
  let shown = $state<string | null>(null);
  let orders = $state<Order[] | null>(null);
  let told = $state('');

  const load = async () => { d = await api('/connect'); };
  onMount(async () => { if (session.loading) await refreshMe(); if (session.me?.user) load(); });
  const when = (s: string) => new Date(s).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ERR: Record<string, string> = { bad_input: '有格子没填对', too_many: '数量到上限了，先删掉不用的', missing: '已经不在了，刷新看看' };

  async function run(f: () => Promise<void>) {
    if (busy) return;
    busy = true; msg = '';
    try { await f(); await load(); }
    catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || '没成功，再试一次'; shake(button); }
    finally { busy = false; }
  }
  const makeKey = (e: SubmitEvent) => { e.preventDefault(); run(async () => {
    const r = await api<{ key: string }>('/keys', { body: { name: keyName, limit: limit.trim() || null } });
    made = [['密钥', r.key]];
  }); };
  const saveApp = (e: SubmitEvent) => { e.preventDefault(); run(async () => {
    if (editing) { await api(`/apps/${editing}`, { body: form }); editing = null; }
    else { const r = await api<{ pid: string; secret: string }>('/apps', { body: form }); made = [['pid', r.pid], ['key', r.secret]]; }
    form = { ...BLANK };
  }); };
  /** Things that cannot be undone take a second tap. */
  function twice(id: string, f: () => Promise<void>) {
    if (sure !== id) { sure = id; setTimeout(() => { if (sure === id) sure = ''; }, 4000); return; }
    sure = ''; run(f);
  }
  const reset = (a: App) => twice('r' + a.pid, async () => { const r = await api<{ secret: string }>(`/apps/${a.pid}/secret`, { body: {} }); made = [['pid', a.pid], ['key', r.secret]]; });
  async function showOrders(a: App) {
    if (shown === a.pid) { shown = null; return; }
    shown = a.pid; orders = null; told = '';
    orders = (await api<{ items: Order[] }>(`/apps/${a.pid}/orders`)).items;
  }
  async function tell(a: App, o: Order) {
    told = '在通知…';
    const r = await api<{ ok: boolean; note: string | null }>(`/apps/${a.pid}/notify/${o.id}`, { body: {} }).catch(() => ({ ok: false, note: '没连上' }));
    told = r.ok ? '对方收到了' : `没成功：${r.note}`;
    orders = (await api<{ items: Order[] }>(`/apps/${a.pid}/orders`)).items;
  }
</script>

<main class="page">
  <h1 class="large-title">接入别的站</h1>
  {#if !session.me?.user}
    {#if !session.loading}<p class="subhead">登录后才能用。</p><a class="btn btn-dark" href={loginUrl()}>用 LINUX DO 登录</a>{/if}
  {:else if !d}
    <div class="bone" style="height: 200px; margin-top: 20px" aria-busy="true"></div>
  {:else}
    <div class="stack">
      <Seg label="接入方式" bind:value={tab} options={[['keys', '密钥'], ['apps', '收款应用']]} onpick={() => (msg = '')} />
      {#if made}<Secret items={made} ondone={() => (made = null)} />{/if}

      {#if tab === 'keys'}
        <p class="subhead lead">在 lafish 红包站用你的雨额发红包：建一把密钥，贴过去就行。抢到的人在 Drip 登录过才收得到。</p>
        <form onsubmit={makeKey}>
          <div class="group">
            <label class="row"><span class="k">名字</span><input bind:value={keyName} maxlength="30" /></label>
            <label class="row"><span class="k">每天最多转出</span><input class="num" inputmode="decimal" bind:value={limit} placeholder="不限" /><span class="drop" aria-hidden="true"></span></label>
          </div>
          <p class="footnote warn">拿到密钥的人能把你的雨额转走，最多到这个上限；留空就是全部余额。上限要比你想发的红包大。只贴给信得过的站，不用了就删。</p>
          <button class="btn btn-dark" bind:this={button} disabled={busy || !keyName.trim()}>建一把密钥</button>
        </form>
        {#if d.keys.length}
          <div class="group">
            {#each d.keys as k (k.id)}
              <div class="row" transition:slide={unfold()}>
                <span class="grow"><span>{k.name} <span class="footnote code">…{k.tail}</span></span><span class="footnote">{k.limit ? `每天最多 ${k.limit}` : '不限额'} · {k.usedAt ? `${when(k.usedAt)} 用过` : '还没用过'}</span></span>
                <button class="small del" disabled={busy} onclick={() => twice(k.id, async () => { await api(`/keys/${k.id}`, { method: 'DELETE', body: {} }); })}>{sure === k.id ? '确认删除' : '删除'}</button>
              </div>
            {/each}
          </div>
        {/if}
      {:else}
        <p class="subhead lead">让你的站能收雨额，用的是易支付接口，跟 LINUX DO Credit 一个样子。付的雨额直接进你的余额，不收手续费。</p>
        <form onsubmit={saveApp}>
          <div class="group">
            <label class="row"><span class="k">名字</span><input bind:value={form.name} maxlength="30" placeholder="付款的人会看到" /></label>
            <label class="row"><span class="k">主页</span><input bind:value={form.homeUrl} inputmode="url" placeholder="https://" /></label>
            <label class="row"><span class="k">通知地址</span><input bind:value={form.notifyUrl} inputmode="url" placeholder="https://" /></label>
            <label class="row"><span class="k">付完回到</span><input bind:value={form.returnUrl} inputmode="url" placeholder="https://" /></label>
          </div>
          <button class="btn btn-dark" bind:this={button} disabled={busy || !form.name.trim() || !form.homeUrl || !form.notifyUrl || !form.returnUrl}>{editing ? '保存改动' : '建一个应用'}</button>
          {#if editing}<button type="button" class="btn btn-plain" onclick={() => { editing = null; form = { ...BLANK }; }}>不改了</button>{/if}
        </form>
        {#each d.apps as a (a.pid)}
          <section class="group" transition:slide={unfold()}>
            <div class="row"><span class="grow"><span class="headline">{a.name}</span><span class="footnote code v">pid <span class="copy whole">{a.pid}</span></span></span><span class="end"><Amount value={a.sum} /><span class="footnote">{a.paid} 笔</span></span></div>
            <div class="row acts">
              <button class="small" onclick={() => showOrders(a)} aria-expanded={shown === a.pid}>订单</button>
              <button class="small" onclick={() => { editing = a.pid; form = { name: a.name, homeUrl: a.homeUrl, notifyUrl: a.notifyUrl, returnUrl: a.returnUrl }; scrollTo({ top: 0, behavior: 'smooth' }); }}>改</button>
              <button class="small" disabled={busy} onclick={() => reset(a)}>{sure === 'r' + a.pid ? '旧 key 会失效，确认' : '换 key'}</button>
              <button class="small del" disabled={busy} onclick={() => twice(a.pid, async () => { await api(`/apps/${a.pid}`, { method: 'DELETE', body: {} }); })}>{sure === a.pid ? '确认删除' : '删除'}</button>
            </div>
            {#if shown === a.pid}<div transition:slide={unfold()}>
              {#if !orders}<div class="row footnote">在读…</div>
              {:else}{#each orders as o (o.id)}
                <div class="row line"><span class="grow"><span class="copy">{o.name}</span><span class="footnote">{o.payer} · {when(o.at)} · {o.status === 'refunded' ? '已退款' : o.disputed ? '买家发起了争议，去雨额页处理' : o.notified ? '已通知' : `没通知到（${o.note ?? '在发'}）${o.retrying ? '，会重试' : ''}`}</span></span>
                  {#if o.status === 'paid' && !o.notified}<button class="small" onclick={() => tell(a, o)}>再通知</button>{/if}<Amount value={o.amount} /></div>
              {:else}<div class="row line footnote">还没有人付过。</div>{/each}{/if}
              {#if told}<p class="footnote under" role="status">{told}</p>{/if}
            </div>{/if}
          </section>
        {/each}
        <h2 class="section-head">怎么接</h2>
        <div class="group">
          {#each [['易支付地址', 'https://drip.abnt.it/epay'], ['下单', 'https://drip.abnt.it/epay/pay/submit.php'], ['查单（GET）、退款（POST）', 'https://drip.abnt.it/epay/api.php']] as [k, v] (k)}
            <div class="row"><span class="grow"><span class="footnote">{k}</span><span class="code v copy whole">{v}</span></span></div>
          {/each}
          <div class="row small-text">type 填 epay，签名用 MD5。付完会 GET 你的通知地址，要回 success，没回会再试 5 次。没付的订单 30 分钟过期。买家 7 天内可以发起争议，你 7 天没处理就自动退款；争议中查单的 status 是 0。</div>
        </div>
      {/if}
      {#if msg}<p class="footnote bad under" role="status">{msg}</p>{/if}
    </div>
  {/if}
</main>

<style>
  .stack, form { display: flex; flex-direction: column; gap: 14px; }
  .stack { margin-top: 20px; }
  .lead, .warn, .under { margin: 0 16px; }
  .lead { color: var(--label2); }
  .k { flex: none; min-width: 72px; }
  .row input { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .end { display: flex; flex-direction: column; align-items: flex-end; }
  .v { font-size: 13px; overflow-wrap: anywhere; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; }
  .acts { flex-wrap: wrap; gap: 8px; }
  .line { box-shadow: inset 0 0.5px 0 var(--sep); }
  .small-text { font-size: 15px; }
  .del, .bad { color: var(--red); }
  .under { padding-bottom: 12px; }
</style>
