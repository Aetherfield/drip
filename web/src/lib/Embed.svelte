<script lang="ts">
  // 内嵌图: the 红包 as a picture for a post (worker/picture.ts), and what puts it there. Discourse keeps its own copy of what an
  // <img src> or ![]() points to: that would say the same for ever, and lose the face. It leaves the source of a <picture> alone
  // (learned from lafish). The link stands below, because the forum puts an arrow before a picture that is one.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import { unfold } from './motion';
  import { demo } from './api';
  import Icon from './Icon.svelte';
  import Tile from './Tile.svelte';
  let { code, title }: { code: string; title: string } = $props();
  let open = $state(false), copied = $state(false);
  const url = $derived(`${location.origin}/r/${code}`), name = $derived(title.replace(/[[\]\\<>&"`*_\s]+/g, ' ').trim() || 'Drip'), text = $derived(`<picture><source srcset="${url}.svg"><img width="640" height="260" alt="${name}"></picture>\n\n[${name}](${url})`);
  async function copy() { try { await navigator.clipboard.writeText(text); copied = true; setTimeout(() => (copied = false), 1600); } catch {} }
</script>

<button class="row" aria-expanded={open} onclick={() => (open = !open)}><Tile icon="mail" tint="#e5473b" /><span class="grow">{t('贴到帖子里')}</span><Icon icon={open ? 'up' : 'down'} size={13} /></button>
{#if open}<div class="more" transition:slide={unfold()}>
  {#if !demo.on}<img src="{url}.svg" alt="" width="640" height="260" />{/if}
  <code class="code copy whole">{text}</code>
  <button class="btn btn-dark" onclick={copy}>{copied ? t('复制好了') : t('复制')}</button>
  <span class="footnote">{t('刷新帖子，图上的数就会更新。')}</span>
</div>{/if}

<style>
  .grow { flex: 1; min-width: 0; text-align: left; } .more { display: flex; flex-direction: column; gap: 10px; padding: 4px 16px 16px; }
  img { width: 100%; height: auto; } code { font-size: 13px; overflow-wrap: anywhere; white-space: pre-wrap; color: var(--label2); } .btn { margin: 0; }
</style>
