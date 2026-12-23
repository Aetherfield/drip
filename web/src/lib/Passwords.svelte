<script lang="ts">
  // The list of 口令: any of them opens the same 红包. Pasting several lines makes several rows.
  import { t } from './i18n.svelte';
  import { flip } from 'svelte/animate';
  import { slide } from 'svelte/transition';
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { dur, unfold } from './motion';

  const MAX = 32;
  let { values = $bindable(), problem = $bindable('') }: { values: string[]; problem?: string } = $props();
  let id = 0;
  let rows = $state<{ id: number; v: string }[]>([{ id: id++, v: '' }]);
  let left = $state(0);
  let box = $state<HTMLElement>();

  const size = (s: string) => [...s.trim().normalize('NFKC')].length;
  $effect(() => {
    const full = rows.map((r) => r.v.trim()).filter(Boolean);
    values = full;
    const bad = full.find((s) => size(s) < 6 || size(s) > 32);
    problem = !full.length ? t('至少填一个口令')
      : bad ? t('口令要 6–32 个字，「{0}」不行', bad.slice(0, 8))
      : new Set(full.map((s) => s.normalize('NFKC'))).size < full.length ? t('有两个口令一样') : '';
  });

  async function focus(i: number) { await tick(); box?.querySelectorAll<HTMLInputElement>('input')[i]?.focus(); }
  function add() { if (rows.length < MAX) { rows.push({ id: id++, v: '' }); focus(rows.length - 1); } }
  function paste(e: ClipboardEvent, i: number) {
    const lines = (e.clipboardData?.getData('text') ?? '').split(/\r\n|\r|\n/).map((s) => s.trim()).filter(Boolean);
    if (lines.length < 2) return;
    e.preventDefault();
    const own = rows[i].v.trim() === '' ? 1 : 0;
    const take = lines.slice(0, MAX - rows.length + own);
    left = lines.length - take.length;
    rows.splice(i + 1 - own, own, ...take.map((v) => ({ id: id++, v })));
    focus(i - own + take.length);
  }
  function key(e: KeyboardEvent, i: number) {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); if (i === rows.length - 1 && rows[i].v.trim()) add(); else focus(i + 1); }
    if (e.key === 'Backspace' && !rows[i].v && rows.length > 1) { e.preventDefault(); rows.splice(i, 1); focus(Math.max(0, i - 1)); }
  }
</script>

<div class="list" bind:this={box}>
  {#each rows as r, i (r.id)}
    <div class="line" animate:flip={{ duration: dur(260) }} transition:slide={unfold()}>
      <span class="n num">{i + 1}</span>
      <input bind:value={r.v} maxlength="64" autocomplete="off" spellcheck="false" aria-label={t('口令 {0}', i + 1)} placeholder={i ? t('再加一个口令') : t('例如 周末口令2026')} onpaste={(e) => paste(e, i)} onkeydown={(e) => key(e, i)} oninput={() => (left = 0)} />
      {#if r.v}<span class={['footnote num', { bad: size(r.v) < 6 || size(r.v) > 32 }]}>{size(r.v)}/32</span>{/if}
      {#if rows.length > 1}<button type="button" class="del" aria-label={t('删除口令 {0}', i + 1)} onclick={() => rows.splice(i, 1)}><Icon icon="xmark" size={13} /></button>{/if}
    </div>
  {/each}
</div>
{#if rows.length < MAX}<button type="button" class="more" onclick={add}><Icon icon="plus" size={13} />{t('再加一个')}</button>{/if}
{#if left}<p class="footnote bad pad" transition:slide={unfold()}>{t('最多 {0} 个，后面 {1} 行没加进来', MAX, left)}</p>{/if}

<style>
  .line { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 0 8px 0 16px; box-shadow: inset 0 0.5px 0 var(--sep); }
  .n { width: 20px; font-size: 13px; color: var(--label2); }
  input { flex: 1; min-width: 0; min-height: 44px; border: 0; outline: none; background: transparent; font-size: 17px; }
  .del { width: 44px; height: 44px; display: inline-flex; align-items: center; justify-content: center; color: var(--label2); flex: none; }
  .more { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 48px; padding: 0 16px; color: var(--blue); box-shadow: inset 0 0.5px 0 var(--sep); }
  .bad { color: var(--red); }
  .pad { margin: 0; padding: 0 16px 12px; }
</style>
