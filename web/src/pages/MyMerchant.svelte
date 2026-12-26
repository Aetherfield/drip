<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { api, ApiError, loginUrl } from '../lib/api';
  import { session, refreshMe } from '../lib/state.svelte';
  import { shake } from '../lib/motion';

  type M = { pid: string | null; unpaid: number };
  let m = $state<M | null>(null);
  let pid = $state('');
  let secret = $state('');
  let busy = $state(false);
  let msg = $state('');
  let bad = $state(false);
  let sure = $state(false);
  let button = $state<HTMLButtonElement>();

  async function load() { m = await api<M>('/merchant'); pid = m.pid ?? ''; }
  onMount(async () => { if (session.loading) await refreshMe(); if (session.me?.user) load(); });

  async function save(e: SubmitEvent) {
    e.preventDefault();
    if (busy) return;
    busy = true; msg = ''; bad = false;
    try {
      await api('/merchant', { body: { pid, secret } });
      secret = ''; await load(); msg = t('Credit 认得这组密钥，存好了，可以发 LDC 红包了');
    } catch (e) {
      bad = true; shake(button);
      msg = e instanceof ApiError && e.code === 'bad_key' ? t('没存：Credit 不认这组 Client ID 和密钥，或者它现在连不上。核对一下再试')
        : e instanceof ApiError && e.code === 'bad_input' ? t('Client ID 和密钥都要填') : t('没存上，再试一次');
    } finally { busy = false; }
  }
  async function remove() {
    if (!sure) { sure = true; setTimeout(() => (sure = false), 4000); return; }
    busy = true; msg = ''; bad = false; sure = false;
    try { await api('/merchant', { method: 'DELETE', body: {} }); pid = ''; await load(); msg = t('删掉了，密钥也清了'); }
    catch (e) { bad = true; msg = e instanceof ApiError && e.code === 'busy' ? t('还有 LDC 红包没抢完或没付清，或者有人正在付你店里的订单，等它们结束再删') : t('没删掉，再试一次'); }
    finally { busy = false; }
  }
  const FIELDS = [[t('应用主页 URL'), 'https://drip.abnt.it'], [t('通知 URL'), 'https://drip.abnt.it/api/credit/notify']] as const;
</script>

<main class="page split">
  <h1 class="large-title">{t('LDC 商户')}</h1>
  {#if !session.me?.user}
    {#if !session.loading}<p class="subhead">{t('登录后才能配置。')}</p><a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>{/if}
  {:else if !m}
    <div class="bone" style="height: 200px; margin-top: 20px" aria-busy="true"></div>
  {:else}
    <div class="cols"><div class="col">
    <p class="subhead lead">{t('填自己的 Credit 应用，发红包时就能选 LDC，你的店也能在收银台收 LDC。都是从你的号直接进出，不经过本站。')}</p>
    <form onsubmit={save}>
      <!-- An app key, not a login: with a real password box, password managers cover the fields with their icons. -->
      <div class="group">
        <label class="row"><span class="k">Client ID</span><input bind:value={pid} autocomplete="off" spellcheck="false" placeholder={t('还没填')} /></label>
        <label class="row"><span class="k">{t('密钥')}</span><input type="text" class="masked" data-1p-ignore data-lpignore="true" data-bwignore spellcheck="false" autocapitalize="off" bind:value={secret} autocomplete="off" placeholder={m.pid ? t('已存好，要换才填') : 'Client Secret'} /></label>
      </div>
      <button class="btn btn-dark" bind:this={button} disabled={busy || !pid.trim() || !secret.trim()}>{busy ? t('稍等…') : t('检查并保存')}</button>
      {#if msg}<p class={['footnote', { bad }]} role="status">{msg}</p>{/if}
    </form>
    </div><div class="col main">

    <h2 class="section-head">{t('怎么拿到')}</h2>
    <div class="group">
      <div class="row"><span>{t('先在')} <a class="go" href="https://credit.linux.do/merchant" target="_blank" rel="noopener">{t('credit.linux.do 的集市')}</a>{t('创建一个应用，名字随便起')}</span></div>
      {#each FIELDS as [k, v]}<div class="row"><span class="fl"><span class="footnote">{k}</span><span class="code v copy whole">{v}</span></span></div>{/each}
      <div class="row"><span>{t('创建后把 Client ID 和密钥填到上面，别的都不用填')}</span></div>
    </div>

    <h2 class="section-head">{t('先知道这些')}</h2>
    <div class="group notes">
      <div class="row">{t('拿着这个密钥能从你的号往外发 LDC，最多到你的每日限额。单独给 Drip 建一个应用，不想用了就在这里删掉，再去 Credit 那边重置密钥。')}</div>
      <div class="row">{t('密钥加密后存库，存进去就不再显示。')}</div>
      <div class="row">{t('Credit 按你的分发费率从到账里扣手续费，对方收到的会比抢到的少一点。')}</div>
      <div class="row">{t('你的余额或当天额度不够时，红包会先暂停；已经抢到的份会留着，补上后自动补发。')}</div>
    </div>
    </div><div class="col tail">
    {#if m.pid}<button class="btn btn-plain del" disabled={busy} onclick={remove}>{sure ? t('再点一次，确认删除') : t('删除商户')}</button>{/if}
    </div></div>
  {/if}
</main>

<style>
  .lead { margin: 8px 0 20px; color: var(--label2); }
  form { display: flex; flex-direction: column; gap: 12px; }
  form p { margin: 0 16px; }
  .k { flex: none; min-width: 84px; }
  .row input { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  .go { color: var(--blue); }
  .fl { display: flex; flex-direction: column; min-width: 0; }
  .v { font-size: 14px; overflow-wrap: anywhere; }
  .notes .row { font-size: 15px; }
  .del { width: 100%; margin-top: 28px; color: var(--red); }
  .bad { color: var(--red); }
</style>
