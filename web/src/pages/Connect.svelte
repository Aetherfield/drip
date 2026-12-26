<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import Amount from '../lib/Amount.svelte';
  import { mark } from '../lib/mark';
  import Icon from '../lib/Icon.svelte';
  import Intro from '../lib/Intro.svelte';
  import Tile from '../lib/Tile.svelte';
  import Seg from '../lib/Seg.svelte';
  import Secret from '../lib/Secret.svelte';
  import { api, ApiError, loginUrl } from '../lib/api';
  import { shake, unfold } from '../lib/motion';
  import { session, refreshMe } from '../lib/state.svelte';

  type Key = { id: string; name: string; tail: string; limit: string | null; at: string; usedAt: string | null };
  type Token = Omit<Key, 'at'>;
  type App = { pid: string; name: string; homeUrl: string; notifyUrl: string; returnUrl: string; paid: number; sum: string; ldc: boolean; sumLdc: string | null };
  type Order = { id: string; no: string; name: string; amount: string; via: 'drip' | 'ldc'; status: 'paid' | 'refunded'; disputed: boolean; payer: string | null; at: string; notified: boolean; note: string | null; retrying: boolean };
  const TABS = ['keys', 'apps', 'tokens'] as const;
  let tab = $state<(typeof TABS)[number]>(TABS.find((x) => x === new URLSearchParams(location.search).get('tab')) ?? 'keys');
  let d = $state<{ keys: Key[]; apps: App[]; tokens: Token[]; /** Has a Credit app of their own saved. */ merchant: boolean } | null>(null);
  let made = $state<[string, string][] | null>(null);
  let busy = $state(false);
  let msg = $state('');
  let button = $state<HTMLButtonElement>();
  let sure = $state('');

  let keyName = $state(t('lafish 红包站'));
  let limit = $state('100');
  let tokenName = $state('hb');
  let maySend = $state(false);
  let tokenLimit = $state('20');
  let changing = $state('');
  let newLimit = $state('');
  const BLANK = { name: '', homeUrl: '', notifyUrl: '', returnUrl: '', ldc: false };
  let form = $state({ ...BLANK });
  let editing = $state<string | null>(null);
  let shown = $state<string | null>(null);
  let orders = $state<Order[] | null>(null);
  let told = $state('');

  const load = async () => { d = await api('/connect'); };
  onMount(async () => { if (session.loading) await refreshMe(); if (session.me?.user) { load(); mark(); } });
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ERR: Record<string, string> = { bad_input: t('有格子没填对'), too_many: t('数量到上限了，先删掉不用的'), missing: t('已经不在了，刷新看看') };

  async function run(f: () => Promise<void>) {
    if (busy) return;
    busy = true; msg = '';
    try { await f(); await load(); }
    catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || t('没成功，再试一次'); shake(button); }
    finally { busy = false; }
  }
  const makeKey = (e: SubmitEvent) => { e.preventDefault(); run(async () => {
    const r = await api<{ key: string }>('/keys', { body: { name: keyName, limit: limit.trim() || null } });
    made = [[t('密钥'), r.key]];
  }); };
  const makeToken = (e: SubmitEvent) => { e.preventDefault(); run(async () => {
    const r = await api<{ token: string }>('/tokens', { body: { name: tokenName, limit: maySend ? tokenLimit.trim() : null } });
    made = [[t('令牌'), r.token]]; maySend = false;
  }); };
  const saveLimit = (kind: 'keys' | 'tokens', id: string) => run(async () => { await api(`/${kind}/${id}`, { body: { limit: newLimit.trim() || null } }); changing = ''; });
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
    told = t('在通知…');
    const r = await api<{ ok: boolean; note: string | null }>(`/apps/${a.pid}/notify/${o.id}`, { body: {} }).catch(() => ({ ok: false, note: t('没连上') }));
    told = r.ok ? t('对方收到了') : t('没成功：{0}', r.note);
    orders = (await api<{ items: Order[] }>(`/apps/${a.pid}/orders`)).items;
  }
</script>

{#snippet held(k: Token, kind: 'keys' | 'tokens')}
  <div transition:slide={unfold()}>
    <button class="row" aria-expanded={changing === k.id} onclick={() => { changing = changing === k.id ? '' : k.id; newLimit = k.limit ?? ''; sure = ''; }}>
      <Tile icon={kind === 'keys' ? 'key' : 'terminal'} tint={kind === 'keys' ? '#ff9500' : '#8e8e93'} />
      <span class="grow"><span>{k.name} <span class="footnote code">…{k.tail}</span></span><span class="footnote">{kind === 'keys' ? (k.limit ? t('每天最多 {0}', k.limit) : t('不限额')) : k.limit ? t('每天最多发 {0}', k.limit) : t('只能看和领')} · {k.usedAt ? t('{0} 用过', when(k.usedAt)) : t('还没用过')}</span></span>
      <span class="updown"><Icon icon="updown" size={13} /></span>
    </button>
    {#if changing === k.id}<div transition:slide={unfold()}>
      <form class="row change" onsubmit={(e) => { e.preventDefault(); saveLimit(kind, k.id); }}>
        <span class="k">{t('每天最多')}</span><input class="num" inputmode="decimal" bind:value={newLimit} placeholder={kind === 'keys' ? t('不限') : t('不能发')} /><span class="drop" aria-hidden="true"></span>
        <button class="small" disabled={busy}>{t('保存')}</button>
      </form>
      <button class="row del" disabled={busy} onclick={() => twice(k.id, async () => { await api(`/${kind}/${k.id}`, { method: 'DELETE', body: {} }); })}>{sure === k.id ? t('确认删除，用它的地方马上失效') : t('删除')}</button>
    </div>{/if}
  </div>
{/snippet}

<main class="page split">
  <h1 class="large-title">{t('接入别的站')}</h1>
  {#if !session.me?.user}
    {#if !session.loading}<p class="subhead">{t('登录后才能用。')}</p><a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>{/if}
  {:else if !d}
    <div class="bone" style="height: 200px; margin-top: 20px" aria-busy="true"></div>
  {:else}
    <div class="stack">
      <Seg label={t('接入方式')} bind:value={tab} options={[['keys', t('密钥##tab')], ['apps', t('收款应用')], ['tokens', t('令牌##tab')]]} onpick={() => (msg = '')} />
      {#if made}<Secret items={made} ondone={() => (made = null)} />{/if}

      <div class="cols"><div class="col">
      {#if tab === 'keys'}
        <Intro icon="key" tint="#ff9500" title={t('密钥##tab')} text={t('在 lafish 红包站用你的雨额发红包：建一把密钥，贴过去就行。抢到的人在 Drip 登录过才收得到。')} />
        <form onsubmit={makeKey}>
          <div class="group">
            <label class="row"><span class="k">{t('名字')}</span><input bind:value={keyName} maxlength="30" /></label>
            <label class="row"><span class="k">{t('每天最多转出')}</span><input class="num" inputmode="decimal" bind:value={limit} placeholder={t('不限')} /><span class="drop" aria-hidden="true"></span></label>
          </div>
          <p class="footnote warn">{t('拿到密钥的人能把你的雨额转走，最多到这个上限；留空就是全部余额。上限要比你想发的红包大。只贴给信得过的站，不用了就删。')}</p>
          <button class="btn btn-dark" bind:this={button} disabled={busy || !keyName.trim()}>{t('建一把密钥')}</button>
        </form>
      {:else if tab === 'tokens'}
        <Intro icon="terminal" tint="#636366" title={t('令牌##tab')} text={t('给你自己的程序用，比如 hb：看广场、看红包、领红包、查余额。它碰不到转出和设置。')} />
        <form onsubmit={makeToken}>
          <div class="group">
            <label class="row"><span class="k">{t('名字')}</span><input bind:value={tokenName} maxlength="30" /></label>
            <label class="row"><span class="grow"><span>{t('也能发红包')}</span><span class="footnote">{t('只能发雨额，不能发 LDC')}</span></span><input type="checkbox" class="switch" bind:checked={maySend} /></label>
            {#if maySend}<label class="row" transition:slide={unfold()}><span class="k">{t('每天最多发')}</span><input class="num" inputmode="decimal" bind:value={tokenLimit} /><span class="drop" aria-hidden="true"></span></label>{/if}
          </div>
          <p class="footnote warn">{t('令牌等于你本人，别贴到别人的站。漏了就在这里删，马上失效。')}</p>
          <button class="btn btn-dark" bind:this={button} disabled={busy || !tokenName.trim() || (maySend && !tokenLimit.trim())}>{t('建一个令牌')}</button>
        </form>
      {:else}
        <Intro icon="store" tint="#34c759" title={t('收款应用')} text={t('让你的站能收雨额，用的是易支付接口，跟 LINUX DO Credit 一个样子。买家在收银台自己选付雨额还是 LDC，Drip 不收手续费。')} />
        <form onsubmit={saveApp}>
          <div class="group">
            <label class="row"><span class="k">{t('名字')}</span><input bind:value={form.name} maxlength="30" placeholder={t('付款的人会看到')} /></label>
            <label class="row"><span class="k">{t('主页')}</span><input bind:value={form.homeUrl} inputmode="url" placeholder="https://" /></label>
            <label class="row"><span class="k">{t('通知地址')}</span><input bind:value={form.notifyUrl} inputmode="url" placeholder="https://" /></label>
            <label class="row"><span class="k">{t('付完回到')}</span><input bind:value={form.returnUrl} inputmode="url" placeholder="https://" /></label>
            <label class="row"><span class="grow"><span>{t('也收 LDC')}</span><span class="footnote">{#if d.merchant}{t('直接进你自己的 Credit，不经过 Drip')}{:else}{t('要先')}<a href="/merchant" class="go">{t('填好自己的 Credit 应用')}</a>{/if}</span></span><input type="checkbox" class="switch" disabled={!d.merchant} bind:checked={form.ldc} /></label>
          </div>
          {#if form.ldc && d.merchant}<p class="footnote warn" transition:slide={unfold()}>{t('LDC 按 Credit 的费率扣手续费，跟你自己接一样。同一笔要是既付了雨额又付了 LDC，多出来的 LDC 会自动退给买家，那一笔的手续费算你的。')}</p>{/if}
          <button class="btn btn-dark" bind:this={button} disabled={busy || !form.name.trim() || !form.homeUrl || !form.notifyUrl || !form.returnUrl}>{editing ? t('保存改动') : t('建一个应用')}</button>
          {#if editing}<button type="button" class="btn btn-plain" onclick={() => { editing = null; form = { ...BLANK }; }}>{t('不改了')}</button>{/if}
        </form>
      {/if}
      </div><div class="col">
      {#if tab === 'keys'}
        {#if d.keys.length}<h2 class="section-head">{t('在用的')}</h2><div class="group">{#each d.keys as k (k.id)}{@render held(k, 'keys')}{/each}</div>{:else}<p class="footnote warn">{t('还没有密钥。')}</p>{/if}
      {:else if tab === 'tokens'}
        {#if d.tokens.length}<h2 class="section-head">{t('在用的')}</h2><div class="group">{#each d.tokens as k (k.id)}{@render held(k, 'tokens')}{/each}</div>{:else}<p class="footnote warn">{t('还没有令牌。')}</p>{/if}
        <p class="footnote warn">{t('怎么调用：')}<a class="go" href="https://github.com/Aetherfield/drip/blob/main/docs/api.md" target="_blank" rel="noopener">docs/api.md</a></p>
      {:else}
        {#each d.apps as a (a.pid)}
          <section class="group" transition:slide={unfold()}>
            <div class="row"><Tile icon="store" tint="#34c759" /><span class="grow"><span>{a.name}</span><span class="footnote code v">pid <span class="copy whole">{a.pid}</span></span></span><span class="end"><Amount value={a.sum} />{#if a.sumLdc}<Amount value={a.sumLdc} unit="ldc" />{/if}<span class="footnote">{t('{0} 笔', a.paid)}</span></span></div>
            {#if a.ldc && !d.merchant}<p class="footnote bad under">{t('你的 Credit 应用删了，现在只收雨额。')}</p>{/if}
            <div class="four">
              <button onclick={() => showOrders(a)} aria-expanded={shown === a.pid}><Icon icon="history" size={19} />{t('订单')}</button>
              <button onclick={() => { editing = a.pid; form = { name: a.name, homeUrl: a.homeUrl, notifyUrl: a.notifyUrl, returnUrl: a.returnUrl, ldc: a.ldc }; scrollTo({ top: 0, behavior: 'smooth' }); }}><Icon icon="wrench" size={19} />{t('改')}</button>
              <button disabled={busy} onclick={() => reset(a)}><Icon icon="key" size={19} />{sure === 'r' + a.pid ? t('确认') : t('换 key')}</button>
              <button class="del" disabled={busy} onclick={() => twice(a.pid, async () => { await api(`/apps/${a.pid}`, { method: 'DELETE', body: {} }); })}><Icon icon="xmark" size={19} />{sure === a.pid ? t('确认') : t('删除')}</button>
            </div>
            {#if sure === 'r' + a.pid || sure === a.pid}<p class="footnote del under" transition:slide={unfold()}>{sure === a.pid ? t('删了就收不了款了，再点一次确认。') : t('旧 key 会马上失效，再点一次确认。')}</p>{/if}
            {#if shown === a.pid}<div transition:slide={unfold()}>
              {#if !orders}<div class="row footnote">{t('在读…')}</div>
              {:else}{#each orders as o (o.id)}
                <div class="row"><span class="grow"><span class="copy">{o.name}</span><span class="footnote">{o.payer ?? t('没登录的人')} · {when(o.at)} · {o.status === 'refunded' ? t('已退款') : o.disputed ? t('买家发起了争议，去雨额页处理') : o.notified ? t('已通知') : t('没通知到（{0}）{1}', o.note ?? t('在发'), o.retrying ? t('，会重试') : '')}</span></span>
                  {#if o.status === 'paid' && !o.notified}<button class="small" onclick={() => tell(a, o)}>{t('再通知')}</button>{/if}<Amount value={o.amount} unit={o.via} /></div>
              {:else}<div class="row footnote">{t('还没有人付过。')}</div>{/each}{/if}
              {#if told}<p class="footnote under" role="status">{told}</p>{/if}
            </div>{/if}
          </section>
        {/each}
        <h2 class="section-head">{t('怎么接')}</h2>
        <div class="group">
          {#each [[t('易支付地址'), 'https://drip.abnt.it/epay'], [t('下单'), 'https://drip.abnt.it/epay/pay/submit.php'], [t('查单（GET）、退款（POST）'), 'https://drip.abnt.it/epay/api.php']] as [k, v] (k)}
            <div class="row"><span class="grow"><span class="footnote">{k}</span><span class="code v copy whole">{v}</span></span></div>
          {/each}
          <div class="row"><span class="grow"><span class="footnote">{t('new-api 站长：在源码目录运行，跟原来的易支付并排，先看看脚本再跑')}</span><span class="code v copy whole">curl -fsSLO https://drip.abnt.it/new-api.sh</span></span></div>
          <div class="row small-text">{t('type 填 epay，签名用 MD5。付完会 GET 你的通知地址，要回 success，没回会再试 5 次。没付的订单 30 分钟过期。买家 7 天内可以发起争议，你 7 天没处理就自动退款；争议中查单的 status 是 0。付 LDC 的那些，争议和退款都在 Credit。')}</div>
        </div>
      {/if}
      </div></div>
      {#if msg}<p class="footnote bad under" role="status">{msg}</p>{/if}
    </div>
  {/if}
</main>

<style>
  .stack, form { display: flex; flex-direction: column; gap: 14px; }
  .stack { margin-top: 20px; }
  @media (min-width: 880px) { .col { display: flex !important; flex-direction: column; gap: 14px; } .stack > :global(.seg), .stack > :global(section) { width: calc(50% - 16px); } }
  .warn, .under { margin: 0 16px; }
  .k { flex: none; min-width: 72px; }
  .row input:not(.switch) { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .end { display: flex; flex-direction: column; align-items: flex-end; }
  .v { font-size: 13px; overflow-wrap: anywhere; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; }
  .group button.row { width: 100%; text-align: left; font-size: 17px; }
  .updown { color: var(--label3); display: inline-flex; }
  .section-head { margin-bottom: -6px; }
  .four { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; padding: 4px 12px 14px; }
  .four button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; min-height: 58px; border-radius: 16px; background: var(--fill); font-size: 13px; font-weight: 600; transition: background 0.3s ease, color 0.3s ease, transform 0.35s cubic-bezier(0.3, 1.6, 0.4, 1); }
  .four button:active { transform: scale(0.94); transition-duration: 0.08s; }
  .four [aria-expanded='true'] { background: var(--blue-fill); color: #fff; }
  .small-text { font-size: 15px; }
  .change { flex-direction: row; align-items: center; gap: 10px; }
  .go { color: var(--blue); }
  .del, .bad { color: var(--red); }
  .under { padding-bottom: 12px; }
</style>
