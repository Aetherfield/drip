<script lang="ts">
  // Shown once, right after it is made.
  import { slide } from 'svelte/transition';
  import { unfold } from './motion';
  let { items, ondone }: { items: [string, string][]; ondone: () => void } = $props();
  let copied = $state('');
  async function copy(k: string, v: string) {
    try { await navigator.clipboard.writeText(v); copied = k; setTimeout(() => (copied = ''), 1600); } catch { copied = ''; }
  }
</script>

<section transition:slide={unfold()}>
  <span class="headline">现在就存好，关掉后不再显示</span>
  {#each items as [k, v] (k)}
    <div class="one"><span class="footnote">{k}</span><span class="num v">{v}</span>
      <button type="button" class="btn btn-dark" onclick={() => copy(k, v)}>{copied === k ? '复制好了' : `复制${k}`}</button></div>
  {/each}
  <button type="button" class="btn btn-plain" onclick={ondone}>存好了</button>
</section>

<style>
  section { display: flex; flex-direction: column; gap: 12px; padding: 16px; border-radius: var(--r-card); background: color-mix(in srgb, var(--blue) 12%, var(--card)); }
  .one { display: flex; flex-direction: column; gap: 6px; }
  .v { font-size: 14px; overflow-wrap: anywhere; user-select: all; }
</style>
