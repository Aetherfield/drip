<script lang="ts">
  // Which checks senders may pick from. Each is tried here first, on the spot: with a wrong key nobody could open such a
  // 红包, so it only goes on after it has let the 站长 through.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import Tile from './Tile.svelte';
  import { api, ApiError } from './api';
  import { answer, NAMES, type Human, type State } from './human';
  import { unfold } from './motion';

  type Kind = Human['kind'];
  type One = { key: string | null; hasSecret: boolean };
  type Outside = Exclude<Kind, 'cap'>;
  type View = { kinds: Kind[]; keys: Record<Outside, One> };
  let v = $state<View | null>(null);
  let open = $state<Outside | null>(null);
  let key = $state(''), secret = $state('');
  let busy = $state<string | null>(null);
  let msg = $state(''), bad = $state(false);
  let box = $state<HTMLElement>();
  let how = $state<State | null>(null);
  const say = (m: string, b = false) => { msg = m; bad = b; };
  api<View>('/admin/human').then((r) => (v = r), () => say(t('没连上，刷新再试'), true));

  const ALL = [
    ['cap', 'gauge', '#30b0c7', t('让浏览器算一道题，没有图，不用密钥，也不找别人')],
    ['turnstile', 'globe', '#f6821f', t('Cloudflare 的，免费，偶尔要点一下'), 'https://dash.cloudflare.com/?to=/:account/turnstile'],
    ['hcaptcha', 'grid', '#0074bf', t('免费版会出选图题，Pro 的静默模式基本不出'), 'https://dashboard.hcaptcha.com/sites'],
    ['recaptcha', 'swap', '#4285f4', t('Google 的，每次都要打勾。每月 1 万次免费，超了就不真验了'), 'https://console.cloud.google.com/security/recaptcha'],
    ['geetest', 'sliders', '#5e5ce6', t('国内的，拖滑块。密钥就是它的 captcha_id 和 captcha_key'), 'https://www.geetest.com/'],
    ['prosopo', 'people', '#1d9a6c', t('要打勾，可能选图。每月 1 万次免费'), 'https://portal.prosopo.io/'],
  ] as const;

  function show(k: Outside) { open = open === k ? null : k; key = v?.keys[k].key ?? ''; secret = ''; msg = ''; }
  async function save() {
    if (!open || busy) return;
    busy = 'save'; say('');
    try { v = await api<View>('/admin/human/keys', { body: { kind: open, key, secret } }); secret = ''; say(t('存好了，打开它就会先试一次')); }
    catch (e) { say(e instanceof ApiError && e.code === 'need_secret' ? t('换了 Site Key，密钥也要填') : t('有格子没填对'), true); }
    finally { busy = null; }
  }
  async function use(k: Kind) {
    if (!v || busy) return;
    const off = v.kinds.includes(k);
    if (!off && k !== 'cap' && !(v.keys[k].key && v.keys[k].hasSecret)) { if (open !== k) show(k); say(t('先填好 Site Key 和密钥')); v = { ...v }; return; }
    busy = k; say(off ? '' : t('先拿你试一次…')); how = null;
    try {
      const token = off ? null : await answer({ kind: k, key: k === 'cap' ? null : v.keys[k].key }, 'test', box!, (s) => { how = s; s.open?.(); });
      v = await api<View>('/admin/human', { body: { kind: k, on: !off, token } });
      say(off ? t('{0} 关了，选了它的红包也不再要它', NAMES[k]) : t('你通过了，发红包时能选 {0} 了', NAMES[k]));
    } catch (e) {
      const why = e instanceof ApiError ? (e.data as { why?: string } | undefined)?.why ?? e.code : e instanceof Error ? e.message : String(e);
      say(/^not captcha$/.test(why) ? t('极验说没有这个 ID，看看 captcha_id 和 captcha_key 是不是填反了') : t('没通过，所以没打开：{0}', why), true); v = { ...v };
    } finally { busy = null; how = null; }
  }
</script>

{#if !v}
  {#if !msg}<div class="bone" style="height: 220px" aria-busy="true"></div>{/if}
{:else}
  <h2 class="section-head">{t('发红包时能选的验证')}</h2>
  <div class="group">
    {#each ALL as [k, icon, tint, about, where] (k)}
      <div class="row"><Tile {icon} {tint} /><span class="grow"><span>{NAMES[k]}</span><span class="footnote">{about}</span></span>
        {#if k !== 'cap'}<button type="button" class="small" aria-expanded={open === k} onclick={() => show(k)}>{v.keys[k].hasSecret ? t('密钥') : t('填密钥')}</button>{/if}
        <input type="checkbox" class="switch" aria-label={NAMES[k]} checked={v.kinds.includes(k)} disabled={!!busy} onclick={(e) => { e.preventDefault(); use(k); }} /></div>
      {#if open === k}
        <form transition:slide={unfold()} onsubmit={(e) => { e.preventDefault(); save(); }}>
          <label class="row"><span class="k">{k === 'geetest' ? 'captcha_id' : 'Site Key'}</span><input bind:value={key} autocomplete="off" spellcheck="false" autocapitalize="off" /></label>
          <label class="row"><span class="k">{k === 'geetest' ? 'captcha_key' : t('密钥')}</span><input type="text" class="masked" data-1p-ignore data-lpignore="true" data-bwignore spellcheck="false" autocapitalize="off" autocomplete="off" bind:value={secret} placeholder={v.keys[k as Outside].hasSecret ? t('已存好，要换才填') : k === 'geetest' ? 'captcha_key' : 'Secret Key'} /></label>
          <div class="row"><a class="footnote go grow" target="_blank" rel="noopener" href={where}>{t('去拿密钥')}</a><button class="small" disabled={!!busy || !key.trim()}>{t('保存')}</button></div>
        </form>
      {/if}
    {/each}
  </div>
  <div class="try" data-frames bind:this={box}></div>
  {#if msg}<p class={['footnote under', { bad }]} role="status">{msg}{#if how?.at === 'run' && how.p !== undefined}<span class="num"> {Math.round(how.p * 100)}%</span>{:else if how?.at === 'tap'} {t('要你点一下')}{/if}</p>{/if}
  <p class="footnote under">{t('发红包的人自己选，可以不选，也可以选几个，选了的都要过。一进红包页就在后台验，点「拆」时不用等。用令牌的程序不验证，不想要就关掉「允许令牌领」。')} <a class="go" href="/check">{t('试试人机验证')}</a></p>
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
  .try { margin: 12px 0 0; max-width: 360px; }
  .num { font-variant-numeric: tabular-nums; }
  .try:empty { display: none; }
</style>
