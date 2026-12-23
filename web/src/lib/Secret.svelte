<script lang="ts">
  // Shown once, right after it is made.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import { unfold } from './motion';
  let { items, ondone }: { items: [string, string][]; ondone: () => void } = $props();
  let copied = $state('');
  async function copy(k: string, v: string) {
    try { await navigator.clipboard.writeText(v); copied = k; setTimeout(() => (copied = ''), 1600); } catch { copied = ''; }
  }
</script>

<section transition:slide={unfold()}>
  <span class="headline">{t('现在就存好，关掉后不再显示')}</span>
  {#each items as [k, v] (k)}
    <div class="one"><span class="footnote">{k}</span><span class="code v copy whole">{v}</span>
      <button type="button" class="btn btn-dark" onclick={() => copy(k, v)}>{copied === k ? t('复制好了') : t('复制{0}', k)}</button></div>
  {/each}
  <button type="button" class="btn btn-plain" onclick={ondone}>{t('存好了')}</button>
</section>

<style>
  section { display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: var(--r-card); background: color-mix(in srgb, var(--blue) 12%, var(--card)); }
  .one { display: flex; flex-direction: column; gap: 6px; }
  .v { font-size: 14px; overflow-wrap: anywhere; }
</style>
