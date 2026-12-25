<script lang="ts">
  // Which checks senders may pick from. Each is tried here first, on the spot: with a wrong key nobody could open such a
  // 红包, so it only goes on after it has let the 站长 through.
  import { tick } from 'svelte';
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import Tile from './Tile.svelte';
  import { api, ApiError } from './api';
  import { answer, LOOK, nameOf, OURS, type Human, type State } from './human';
  import { unfold } from './motion';

  type Kind = Human['kind'];
  type One = { key: string | null; hasSecret: boolean };
  type Outside = Exclude<Kind, (typeof OURS)[number]>;
  type View = { kinds: Kind[]; keys: Record<Outside, One> };
  let v = $state<View | null>(null);
  let open = $state<Outside | null>(null);
  let key = $state(''), secret = $state('');
  let busy = $state<string | null>(null);
  let msg = $state(''), bad = $state(false);
  let box = $state<HTMLElement>();
  let how = $state<State | null>(null);
  /** The row the message is about. */
  let about = $state<Kind | null>(null);
  const say = (m: string, b = false, k = about) => { msg = m; bad = b; about = k; };
  api<View>('/admin/human').then((r) => (v = r), () => say(t('没连上，刷新再试'), true));

  const ALL: readonly [Kind, string, string?][] = [
    ['cap', t('让浏览器算一道题，没有图，不用密钥，也不找别人')],
    ['altcha', t('也是算题，跟 Cap 差不多，不用密钥')],
    ['drip', t('自己做的：把水滴拖进红包。好玩，但挡不住专门写的脚本')],
    ['turnstile', t('Cloudflare 的，免费，偶尔要点一下'), 'https://dash.cloudflare.com/?to=/:account/turnstile'],
    ['hcaptcha', t('免费版会出选图题，Pro 的静默模式基本不出'), 'https://dashboard.hcaptcha.com/sites'],
    ['recaptcha', t('Google 的，每次都要打勾。每月 1 万次免费，超了就不真验了'), 'https://console.cloud.google.com/security/recaptcha'],
    ['geetest', t('国内的，拖滑块。密钥就是它的 captcha_id 和 captcha_key'), 'https://www.geetest.com/'],
    ['prosopo', t('要打勾，可能选图。每月 1 万次免费'), 'https://portal.prosopo.io/'],
    ['friendly', t('德国的，自己算题。非商业免费，每月 1000 次'), 'https://friendlycaptcha.com/signup/'],
    ['yandex', t('俄国的，要打勾，可能出题，没有中文'), 'https://console.yandex.cloud/'],
    ['mtcaptcha', t('要认字。每月 1 万次免费'), 'https://www.mtcaptcha.com/'],
    ['tencent', t('国内的，弹窗出题。要实名，还要一对云 API 密钥'), 'https://console.cloud.tencent.com/captcha'],
  ];
  /** What each calls its own two. */
  const WORDS: Partial<Record<Kind, [string, string]>> = { geetest: ['captcha_id', 'captcha_key'], friendly: ['Sitekey', 'API Key'], yandex: ['Client key', 'Server key'], mtcaptcha: ['Site Key', 'Private Key'], tencent: ['CaptchaAppId', 'AppSecretKey'] };
  const needs = (k: Kind): k is Outside => !(OURS as readonly Kind[]).includes(k);
  // Tencent alone wants a cloud key as well, to be asked at all.
  let cloudId = $state(''), cloudKey = $state('');

  function show(k: Outside) { open = open === k ? null : k; key = v?.keys[k].key ?? ''; secret = cloudId = cloudKey = ''; msg = ''; about = k; }
  async function save() {
    if (!open || busy) return;
    const parts = [secret, cloudId, cloudKey].map((x) => x.trim());
    if (open === 'tencent' && parts.some(Boolean) && !parts.every(Boolean)) { say(t('三个密钥要一起填'), true); return; }
    busy = 'save'; say('');
    try { v = await api<View>('/admin/human/keys', { body: { kind: open, key, secret: open === 'tencent' ? parts.join(' ').trim() : secret } }); secret = cloudId = cloudKey = ''; say(t('存好了，打开它就会先试一次')); }
    catch (e) { say(e instanceof ApiError && e.code === 'need_secret' ? t('换了 Site Key，密钥也要填') : t('有格子没填对'), true); }
    finally { busy = null; }
  }
  async function use(k: Kind) {
    if (!v || busy) return;
    const off = v.kinds.includes(k);
    about = k;
    if (!off && needs(k) && !(v.keys[k].key && v.keys[k].hasSecret)) { if (open !== k) show(k); say(t('先填好 Site Key 和密钥')); v = { ...v }; return; }
    busy = k; say(off ? '' : t('先拿你试一次…')); how = null;
    await tick(); // its box comes with it
    try {
      const token = off ? null : await answer({ kind: k, key: needs(k) ? v.keys[k].key : null }, 'test', box!, (s) => { how = s; s.open?.(); });
      v = await api<View>('/admin/human', { body: { kind: k, on: !off, token } });
      say(off ? t('{0} 关了，选了它的红包也不再要它', nameOf(k)) : t('你通过了，发红包时能选 {0} 了', nameOf(k)));
    } catch (e) {
      const why = e instanceof ApiError ? (e.data as { why?: string } | undefined)?.why ?? e.code : e instanceof Error ? e.message : String(e);
      say(/^not captcha$/.test(why) ? t('极验还不认识这个 ID。刚建的要等十来分钟，不是刚建的就看看是不是填错了') : t('没通过，所以没打开：{0}', why), true); v = { ...v };
    } finally { busy = null; how = null; }
  }
</script>

{#if !v}
  {#if !msg}<div class="bone" style="height: 220px" aria-busy="true"></div>{/if}
{:else}
  <h2 class="section-head">{t('发红包时能选的验证')}</h2>
  <div class="group">
    {#each ALL as [k, what, where] (k)}
      <div class="row"><Tile icon={LOOK[k][1]} tint={LOOK[k][2]} /><span class="grow"><span>{nameOf(k)}</span><span class="footnote">{what}</span></span>
        {#if needs(k)}<button type="button" class="small" aria-expanded={open === k} onclick={() => show(k)}>{v.keys[k].hasSecret ? t('密钥') : t('填密钥')}</button>{/if}
        <input type="checkbox" class="switch" aria-label={nameOf(k)} checked={v.kinds.includes(k)} disabled={!!busy} onclick={(e) => { e.preventDefault(); use(k); }} /></div>
      {#if busy === k}<div class="try" data-frames bind:this={box}></div>{/if}
      {#if msg && about === k}<p class={['footnote told', { bad }]} role="status">{msg}{#if how?.at === 'run' && how.p !== undefined}<span class="num"> {Math.round(how.p * 100)}%</span>{:else if how?.at === 'tap'} {t('要你点一下')}{/if}</p>{/if}
      {#if open === k}
        <form transition:slide={unfold()} onsubmit={(e) => { e.preventDefault(); save(); }}>
          <label class="row"><span class="k">{WORDS[k]?.[0] ?? 'Site Key'}</span><input bind:value={key} autocomplete="off" spellcheck="false" autocapitalize="off" /></label>
          <label class="row"><span class="k">{WORDS[k]?.[1] ?? t('密钥')}</span><input type="text" class="masked" data-1p-ignore data-lpignore="true" data-bwignore spellcheck="false" autocapitalize="off" autocomplete="off" bind:value={secret} placeholder={v.keys[k as Outside].hasSecret ? t('已存好，要换才填') : WORDS[k]?.[1] ?? 'Secret Key'} /></label>
          {#if k === 'tencent'}
            <label class="row"><span class="k">SecretId</span><input type="text" class="masked" data-1p-ignore data-lpignore="true" data-bwignore spellcheck="false" autocapitalize="off" autocomplete="off" bind:value={cloudId} placeholder={v.keys[k].hasSecret ? t('已存好，要换才填') : 'SecretId'} /></label>
            <label class="row"><span class="k">SecretKey</span><input type="text" class="masked" data-1p-ignore data-lpignore="true" data-bwignore spellcheck="false" autocapitalize="off" autocomplete="off" bind:value={cloudKey} placeholder={v.keys[k].hasSecret ? t('已存好，要换才填') : 'SecretKey'} /></label>
            <p class="footnote told">{t('SecretId 和 SecretKey 能动你的腾讯云，去建一个只有验证码权限的子账号，用它的。')}</p>
          {/if}
          <div class="row"><a class="footnote go grow" target="_blank" rel="noopener" href={where}>{t('去拿密钥')}</a><button class="small" disabled={!!busy || !key.trim()}>{t('保存')}</button></div>
        </form>
      {/if}
    {/each}
  </div>
  {#if msg && !about}<p class={['footnote under', { bad }]} role="status">{msg}</p>{/if}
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
  .try { margin: 0 16px; max-width: 360px; }
  .told { margin: 0 16px; padding: 4px 0 12px; }
  .num { font-variant-numeric: tabular-nums; }
  .try:empty { display: none; }
</style>
