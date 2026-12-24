<script lang="ts">
  // What anyone may choose, logged in or not. Kept in this browser.
  import { lang, setLang, t, type Pick } from './i18n.svelte';
  import Seg from './Seg.svelte';
  import { theme, setTheme, type Theme } from './state.svelte';
  import { pointer, setPointer } from './snap.svelte';
</script>

<div class="line"><span class="subhead">{t('外观')}</span><Seg small label={t('外观')} value={theme.value as Theme} options={[['system', t('跟随系统')], ['light', t('浅色')], ['dark', t('深色')]] as [Theme, string][]} onpick={setTheme} /></div>
<div class="line"><span class="subhead">{t('语言')}</span><Seg small label={t('语言')} value={lang.pick} options={[['system', t('跟随系统')], ['zh', '中文'], ['en', 'English']] as [Pick, string][]} onpick={setLang} /></div>
{#if pointer.possible}<div class="line"><span class="subhead">{t('鼠标')}</span><Seg small label={t('鼠标')} value={pointer.on ? 'ipad' : 'system'} options={[['ipad', t('吸附')], ['system', t('系统')]]} onpick={(v) => setPointer(v === 'ipad')} /></div>{/if}

<style>
  .line { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; }
</style>
