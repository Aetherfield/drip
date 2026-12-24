<script lang="ts">
  // The 站长 picks who checks for programs. One that needs keys is tried here first, on the spot: with a wrong key
  // nobody could open anything any more, so it only goes on after it has let the 站长 through.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import Tile from './Tile.svelte';
  import { api, ApiError } from './api';
  import { answer, type Human } from './human';
  import { unfold } from './motion';

  type Kind = Human['kind'];
  type One = { key: string | null; hasSecret: boolean };
  type View = { kind: Kind | null; turnstile: One; hcaptcha: One };
  let v = $state<View | null>(null);
  let open = $state<'turnstile' | 'hcaptcha' | null>(null);
  let key = $state(''), secret = $state('');
  let busy = $state<string | null>(null);
  let msg = $state(''), bad = $state(false);
  let box = $state<HTMLElement>();
  const say = (m: string, b = false) => { msg = m; bad = b; };
  api<View>('/admin/human').then((r) => (v = r), () => say(t('没连上，刷新再试'), true));

  const NAMES = { cap: 'Cap', turnstile: 'Turnstile', hcaptcha: 'hCaptcha' };
  const ALL = [['cap', 'gauge', '#30b0c7', t('让浏览器算一道题，没有图，不用密钥，也不找别人')], ['turnstile', 'globe', '#f6821f', t('Cloudflare 的，免费，偶尔要点一下')], ['hcaptcha', 'grid', '#0074bf', t('免费版会出选图题，Pro 的静默模式基本不出')]] as const;

  function show(k: 'turnstile' | 'hcaptcha') { open = open === k ? null : k; key = v?.[k].key ?? ''; secret = ''; msg = ''; }
  async function save() {
    if (!open || busy) return;
    busy = 'save'; say('');
    try { v = await api<View>('/admin/human/keys', { body: { kind: open, key, secret } }); secret = ''; say(t('存好了，打开它就会先试一次')); }
    catch (e) { say(e instanceof ApiError && e.code === 'need_secret' ? t('换了 Site Key，密钥也要填') : t('有格子没填对'), true); }
    finally { busy = null; }
  }
  async function use(k: Kind) {
    if (!v || busy) return;
    if (v.kind !== k && k !== 'cap' && !(v[k].key && v[k].hasSecret)) { if (open !== k) show(k); say(t('先填好 Site Key 和密钥')); v = { ...v }; return; }
    busy = k; say(v.kind === k ? '' : t('先拿你试一次…'));
    try {
      const off = v.kind === k;
      const token = off ? null : await answer({ kind: k, key: k === 'cap' ? null : v[k].key }, 'test', box!);
      v = await api<View>('/admin/human', { body: { kind: off ? null : k, token } });
      say(off ? t('关了，抢红包不再验证') : t('你通过了，{0} 已经开着', NAMES[k]));
    } catch (e) {
      const why = e instanceof ApiError ? (e.data as { why?: string } | undefined)?.why ?? e.code : e instanceof Error ? e.message : String(e);
      say(t('没通过，所以没打开：{0}', why), true); v = { ...v };
    } finally { busy = null; }
  }
</script>

{#if !v}
  {#if !msg}<div class="bone" style="height: 220px" aria-busy="true"></div>{/if}
{:else}
  <h2 class="section-head">{t('抢红包前验证')}</h2>
  <div class="group">
    {#each ALL as [k, icon, tint, about] (k)}
      <div class="row"><Tile {icon} {tint} /><span class="grow"><span>{NAMES[k]}</span><span class="footnote">{about}</span></span>
        {#if k !== 'cap'}<button type="button" class="small" aria-expanded={open === k} onclick={() => show(k)}>{v[k].hasSecret ? t('密钥') : t('填密钥')}</button>{/if}
        <input type="checkbox" class="switch" aria-label={NAMES[k]} checked={v.kind === k} disabled={!!busy} onclick={(e) => { e.preventDefault(); use(k); }} /></div>
      {#if open === k}
        <form transition:slide={unfold()} onsubmit={(e) => { e.preventDefault(); save(); }}>
          <label class="row"><span class="k">Site Key</span><input bind:value={key} autocomplete="off" spellcheck="false" autocapitalize="off" /></label>
          <label class="row"><span class="k">{t('密钥')}</span><input type="text" class="masked" data-1p-ignore data-lpignore="true" data-bwignore spellcheck="false" autocapitalize="off" autocomplete="off" bind:value={secret} placeholder={v[k as 'turnstile'].hasSecret ? t('已存好，要换才填') : 'Secret Key'} /></label>
          <div class="row"><a class="footnote go grow" target="_blank" rel="noopener" href={k === 'turnstile' ? 'https://dash.cloudflare.com/?to=/:account/turnstile' : 'https://dashboard.hcaptcha.com/sites'}>{t('去拿密钥')}</a><button class="small" disabled={!!busy || !key.trim()}>{t('保存')}</button></div>
        </form>
      {/if}
    {/each}
  </div>
  <div class="try" bind:this={box}></div>
  {#if msg}<p class={['footnote under', { bad }]} role="status">{msg}</p>{/if}
  <p class="footnote under">{t('同时只能开一个。Cap 和 Turnstile 在点「拆」之前就在后台做完，hCaptcha 是点的时候才做。用令牌的程序不验证，发红包的人可以自己关掉「允许令牌领」。')}</p>
{/if}

<style>
  .section-head:first-of-type { margin-top: 12px; }
  .group, .under { max-width: 560px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .k { flex: none; min-width: 80px; }
  .row input:not(.switch) { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; }
  .go { color: var(--blue); }
  .under { margin: 8px 16px 0; }
  .bad { color: var(--red); }
  .try { margin: 12px 0 0; }
  .try:empty { display: none; }
</style>
