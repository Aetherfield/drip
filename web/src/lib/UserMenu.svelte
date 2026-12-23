<script lang="ts">
  import { lang, setLang, t, type Pick } from './i18n.svelte';
  import Icon from './Icon.svelte';
  import Seg from './Seg.svelte';
  import { api, avatar } from './api';
  import { session, refreshMe, go, theme, setTheme } from './state.svelte';
  import { pointer, setPointer } from './snap.svelte';

  let open = $state(false);
  let root = $state<HTMLDivElement>();
  const me = $derived(session.me?.user);

  $effect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root?.contains(e.target as Node)) open = false; };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') open = false; };
    addEventListener('pointerdown', away); addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', esc); };
  });

  function nav(to: string) { open = false; go(to); }
  async function logout() {
    open = false;
    await api('/auth/logout', { method: 'POST', body: {} });
    await refreshMe();
    go('/');
  }
  const THEMES = [['system', t('跟随系统')], ['light', t('浅色')], ['dark', t('深色')]] as const;
</script>

{#if me}
<div class="wrap" bind:this={root}>
  <button class="me" aria-label={t('我的')} aria-haspopup="menu" aria-expanded={open} onclick={() => (open = !open)}>
    {#if avatar(me.avatar)}<img src={avatar(me.avatar)} alt="" />{:else}{me.username[0]}{/if}
  </button>
  {#if open}
    <div class="panel" role="menu">
      <div class="head">
        {#if avatar(me.avatar, 96)}<img src={avatar(me.avatar, 96)} alt="" />{:else}<span class="ph">{me.username[0]}</span>{/if}
        <span class="who"><span class="headline">{me.name || me.username}</span><span class="footnote">@{me.username}</span></span>
      </div>
      <div class="items">
        <button role="menuitem" class="rise" style="--i:1" onclick={() => nav('/wallet')}><Icon icon="drop" size={16} /><span>{t('雨额和记录')}</span><span class="path num">/wallet</span></button>
        <button role="menuitem" class="rise" style="--i:1" onclick={() => nav('/mine')}><Icon icon="history" size={16} /><span>{t('我的红包')}</span><span class="path num">/mine</span></button>
        <button role="menuitem" class="rise" style="--i:2" onclick={() => nav('/send')}><Icon icon="plus" size={16} /><span>{t('发红包')}</span><span class="path num">/send</span></button>
        <button role="menuitem" class="rise" style="--i:3" onclick={() => nav('/square')}><Icon icon="grid" size={16} /><span>{t('红包广场')}</span><span class="path num">/square</span></button>
        <button role="menuitem" class="rise" style="--i:4" onclick={() => nav('/merchant')}><Icon icon="store" size={16} /><span>{t('LDC 商户')}</span><span class="path num">/merchant</span></button>
        <button role="menuitem" class="rise" style="--i:5" onclick={() => nav('/connect')}><Icon icon="plug" size={16} /><span>{t('接入别的站')}</span><span class="path num">/connect</span></button>
        {#if session.me?.isAdmin}
          <button role="menuitem" class="rise" style="--i:4" onclick={() => nav('/admin')}><Icon icon="gauge" size={16} /><span>{t('管理后台')}</span><span class="path num">/admin</span></button>
        {/if}
      </div>
      <div class="theme">
        <span class="subhead">{t('外观')}</span>
        <Seg small label={t('外观')} value={theme.value as 'system' | 'light' | 'dark'} options={THEMES} onpick={setTheme} />
      </div>
      <div class="theme">
        <span class="subhead">{t('语言')}</span>
        <Seg small label={t('语言')} value={lang.pick} options={[['system', t('跟随系统')], ['zh', '中文'], ['en', 'English']] as [Pick, string][]} onpick={setLang} />
      </div>
      {#if pointer.possible}<div class="theme">
        <span class="subhead">{t('鼠标')}</span>
        <Seg small label={t('鼠标')} value={pointer.on ? 'ipad' : 'system'} options={[['ipad', t('吸附')], ['system', t('系统')]]} onpick={(v) => setPointer(v === 'ipad')} />
      </div>{/if}
      <button class="logout" role="menuitem" onclick={logout}><Icon icon="exit" size={15} />{t('退出登录')}</button>
    </div>
  {/if}
</div>
{/if}

<style>
  .wrap { position: relative; display: flex; }
  .me { width: 40px; height: 40px; border-radius: 50%; overflow: hidden; background: var(--fill); display: inline-flex; align-items: center; justify-content: center; font-weight: 700; transition: transform 0.15s ease; }
  .me:active { transform: scale(0.92); }
  .me img { width: 100%; height: 100%; object-fit: cover; }
  .panel {
    position: absolute; right: -6px; top: 52px; width: min(320px, calc(100vw - 20px));
    padding: 8px; border-radius: 26px; background: var(--pop);
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.22), 0 0 0 0.5px var(--sep);
    transform-origin: top right; animation: pop 0.28s cubic-bezier(0.2, 1.2, 0.4, 1) both;
  }
  @keyframes pop { from { opacity: 0; transform: scale(0.9) translateY(-6px); } }
  .head { display: flex; align-items: center; gap: 12px; padding: 10px 10px 12px; }
  .head img, .ph { width: 44px; height: 44px; border-radius: 50%; object-fit: cover; background: var(--fill); display: inline-flex; align-items: center; justify-content: center; font-weight: 700; }
  .who { display: flex; flex-direction: column; min-width: 0; }
  .items { display: flex; flex-direction: column; padding: 4px 0; box-shadow: inset 0 0.5px 0 var(--sep), inset 0 -0.5px 0 var(--sep); }
  .items button, .logout { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0 12px; border-radius: 14px; text-align: left; font-size: 16px; }
  @media (hover: hover) { :global(html:not(.ipad-pointer)) .items button:hover, :global(html:not(.ipad-pointer)) .logout:hover { background: var(--fill); } }
  .items button span:nth-of-type(1) { flex: 1; }
  .items :global(svg) { color: var(--label2); }
  .path { font-size: 12px; font-weight: 500; color: var(--label2); }
  .theme { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; }
  .logout { color: var(--red); }
</style>
