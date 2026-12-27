<script lang="ts">
  // What any 红包 may have besides: its 封面, and a link that ends as the sender likes.
  import { t } from './i18n.svelte';
  import Tile from './Tile.svelte';
  import Swatches from './Swatches.svelte';
  import { COVERS, upTo, type Cover } from './cover';
  import { session } from './state.svelte';
  import { slide } from 'svelte/transition';
  import { api } from './api';
  import { unfold } from './motion';
  let { cover = $bindable(), link = $bindable(), problem = $bindable(''), page = $bindable(''), pageAuto = $bindable(false), brings = false }: { cover: Cover; link: string; problem?: string; /** 附带网页. */ page?: string; pageAuto?: boolean; /** The 判定器 has one of its own, whose address is not a plain one. */ brings?: boolean } = $props();
  const address = (s: string) => { try { const u = new URL(s.trim()); return u.protocol === 'https:' && u.hostname.includes('.') && !u.port && !u.username && !/^[\d.]+$/.test(u.hostname) && !/(^|\.)linux\.do$/.test(u.hostname) && u.hostname !== location.hostname && u.href.length <= 500; } catch { return false; } };
  // A site can forbid being shown inside another one. Better to hear that now than from those who open the 红包.
  let shut = $state(''), asked = '';
  async function look() { const s = page.trim(); if (!address(s) || s === asked) return; asked = s; shut = ''; try { const r = await api<{ shows: string }>(`/page/check?url=${encodeURIComponent(s)}`); if (r.shows === 'no' && page.trim() === s) shut = s; } catch {} }
  const has = (f: string) => !!session.me?.features?.includes(f);
  const mine = $derived(upTo(COVERS, session.me?.card?.tier ?? 'drip'));
  $effect(() => { problem = link && !/^[a-z0-9]{4,16}$/.test(link) ? t('链接要 4 到 16 个小写字母或数字') : page.trim() && !address(page) ? t('附带网页要写 https:// 开头的完整网址，不能是 linux.do 和 Drip') : ''; });
</script>

{#if has('cover')}<div class="row"><Tile icon="mail" tint="#e5473b" /><span class="k">{t('封面')}</span><Swatches label={t('封面')} options={mine} bind:value={cover} /></div>{/if}
{#if has('link')}<label class="row"><Tile icon="link" tint="#0a84ff" /><span class="k">{t('链接')}</span><span class="to"><span class="footnote">/r/</span><input value={link} oninput={(e) => (link = e.currentTarget.value.trim().toLowerCase())} maxlength="16" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder={t('随机')} style="width:{Math.max(4, link.length) + 1}ch" /></span></label>{/if}
{#if has('page') || page || brings}<label class="row"><Tile icon="globe" tint="#e0453a" /><span class="k">{t('附带网页')}</span><input class="url" bind:value={page} onblur={look} inputmode="url" maxlength="500" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder={brings ? t('判定器自带的') : t('可选：https://…')} /></label>
  {#if shut && shut === page.trim()}<p class="footnote note" transition:slide={unfold()}>{t('这个网站不让别人嵌进来，红包页上会显示不出来，只能单独打开。')} <a href="https://github.com/Aetherfield/drip/blob/main/docs/page.md" target="_blank" rel="noopener">{t('怎么让它能嵌')}</a></p>{/if}
  {#if page.trim() || brings}<label class="row" transition:slide={unfold()}><span class="grow">{t('打开红包就打开它')}<span class="footnote">{t('电脑在旁边，手机拉起来。第一次打开某个网站还是会先问')}</span></span><input type="checkbox" class="switch" bind:checked={pageAuto} /></label>{/if}{/if}

<style>
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .url { flex: 1; text-align: right; } .note { margin: 0 16px 12px; color: light-dark(#a15c00, #ffb340); } .note a { color: var(--blue); }
  .k { flex: none; }
  .to { flex: 1; min-width: 0; display: flex; justify-content: flex-end; align-items: baseline; gap: 2px; }
  input:not(.switch) { max-width: 100%; min-width: 0; height: 40px; padding: 0; border: 0; outline: none; background: transparent; font-size: 17px; }
</style>
