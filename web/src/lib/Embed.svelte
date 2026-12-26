<script lang="ts">
  // 内嵌图: the 红包 as a picture for a post (worker/picture.ts), and the Markdown that puts it there.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import { unfold } from './motion';
  import { demo } from './api';
  import Icon from './Icon.svelte';
  import Tile from './Tile.svelte';
  let { code, title }: { code: string; title: string } = $props();
  let open = $state(false), copied = $state(false);
  const url = $derived(`${location.origin}/r/${code}`), text = $derived(`[![${title.replace(/[[\]\\\n]/g, ' ').trim()}](${url}.svg)](${url})`);
  async function copy() { try { await navigator.clipboard.writeText(text); copied = true; setTimeout(() => (copied = false), 1600); } catch {} }
</script>

<button class="row" aria-expanded={open} onclick={() => (open = !open)}><Tile icon="mail" tint="#e5473b" /><span class="grow">{t('贴到帖子里')}</span><Icon icon={open ? 'up' : 'down'} size={13} /></button>
{#if open}<div class="more" transition:slide={unfold()}>
  {#if !demo.on}<img src="{url}.svg" alt="" width="640" height="260" />{/if}
  <code class="code copy whole">{text}</code>
  <button class="btn btn-dark" onclick={copy}>{copied ? t('复制好了') : t('复制')}</button>
  <span class="footnote">{t('点图就到这个红包。图上的份数过一会儿才更新。')}</span>
</div>{/if}

<style>
  .grow { flex: 1; min-width: 0; text-align: left; } .more { display: flex; flex-direction: column; gap: 10px; padding: 4px 16px 16px; }
  img { width: 100%; height: auto; } code { font-size: 13px; overflow-wrap: anywhere; color: var(--label2); } .btn { margin: 0; }
</style>
