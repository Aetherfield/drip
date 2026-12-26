<script lang="ts">
  // What any 红包 may have besides: its 封面, and a link that ends as the sender likes.
  import { t } from './i18n.svelte';
  import Tile from './Tile.svelte';
  import Swatches from './Swatches.svelte';
  import { COVERS, upTo, type Cover } from './cover';
  import { session } from './state.svelte';
  let { cover = $bindable(), link = $bindable(), problem = $bindable('') }: { cover: Cover; link: string; problem?: string } = $props();
  const has = (f: string) => !!session.me?.features?.includes(f);
  const mine = $derived(upTo(COVERS, session.me?.card?.tier ?? 'drip'));
  $effect(() => { problem = link && !/^[a-z0-9]{4,16}$/.test(link) ? t('链接要 4 到 16 个小写字母或数字') : ''; });
</script>

{#if has('cover')}<div class="row"><Tile icon="mail" tint="#e5473b" /><span class="k">{t('封面')}</span><Swatches label={t('封面')} options={mine} bind:value={cover} /></div>{/if}
{#if has('link')}<label class="row"><Tile icon="link" tint="#0a84ff" /><span class="k">{t('链接')}</span><span class="to"><span class="footnote">/r/</span><input value={link} oninput={(e) => (link = e.currentTarget.value.trim().toLowerCase())} maxlength="16" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder={t('随机')} style="width:{Math.max(4, link.length) + 1}ch" /></span></label>{/if}

<style>
  .k { flex: none; }
  .to { flex: 1; min-width: 0; display: flex; justify-content: flex-end; align-items: baseline; gap: 2px; }
  input { max-width: 100%; min-width: 0; height: 40px; padding: 0; border: 0; outline: none; background: transparent; font-size: 17px; }
</style>
