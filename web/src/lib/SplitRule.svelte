<script lang="ts">
  // Pick how a 拼手气 红包 is cut, and see one example made by the very code the server runs.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import Icon from './Icon.svelte';
  import Seg from './Seg.svelte';
  import { unfold } from './motion';
  import { split, bandRange, MAX_TOTAL } from '../../../worker/money';

  let { rule = $bindable(), spread = $bindable(), cents, count }:
    { rule: 'double' | 'band' | 'cut'; spread: number; cents: number; count: number } = $props();
  const f = (c: number) => (c / 100).toFixed(2);
  const ok = $derived(cents >= count && cents <= MAX_TOTAL && count >= 1 && count <= 1000);
  let roll = $state(0);
  const shares = $derived.by(() => {
    void roll;
    return ok ? split(cents, count, 'lucky', rule === 'band' ? { name: rule, spread } : { name: rule }) : [];
  });
  const top = $derived(Math.max(1, ...shares));
  const bars = $derived(shares.slice(0, 40));
  const range = $derived(ok ? bandRange(cents, count, spread) : null);
</script>

<div class="rule">
  <Seg label={t('拼手气算法')} bind:value={rule} options={[['double', t('二倍均值')], ['band', t('均值 ±%')], ['cut', t('随机切')]]} small />
  {#if rule === 'band'}
    <label class="spread" transition:slide={unfold()}>
      <span class="num">±{spread}%</span>
      <input type="range" min="1" max="100" bind:value={spread} aria-label={t('上下浮动百分比')} />
    </label>
  {/if}
  <p class="footnote">
    {#if rule === 'double'}{t('每份在 0.01 到剩余均值的两倍之间随机，微信那种')}
    {:else if rule === 'band'}{range ? t('每份都在 {0} 到 {1} 之间', f(range[0]), f(range[1])) : t('每份都离均值不远')}
    {:else}{t('随机下刀，差距最大：可能有人拿走一大半，也可能只有 0.01')}{/if}
  </p>
  {#if bars.length > 1}
    <button type="button" class="demo" onclick={() => roll++} aria-label={t('再随机一个例子')}>
      <span class="bars" aria-hidden="true">{#each bars as x, i (i)}<i class={{ top: x === top }} style="height:{Math.max(4, (x / top) * 100)}%"></i>{/each}</span>
      <span class="footnote cap"><Icon icon="dice" size={12} /> {t('举个例子：最大 {0}，最小 {1}。点一下换一组，发出时会重新随机', f(top), f(Math.min(...shares)))}</span>
    </button>
  {/if}
</div>

<style>
  .rule { display: flex; flex-direction: column; gap: 10px; }
  p { margin: 0 16px; }
  .spread { display: flex; align-items: center; gap: 14px; margin: 0 16px; }
  .spread .num { min-width: 56px; font-size: 17px; font-weight: 600; }
  .spread input { flex: 1; min-width: 0; min-height: 32px; accent-color: var(--blue); }
  .demo { display: flex; flex-direction: column; gap: 10px; width: 100%; padding: 14px 16px 12px; border-radius: var(--r-card); background: var(--card); text-align: left; }
  .bars { display: flex; align-items: flex-end; justify-content: center; gap: 3px; height: 64px; }
  .bars i { flex: 1; max-width: 28px; border-radius: 4px; background: color-mix(in srgb, var(--blue) 35%, transparent); transition: height 0.45s cubic-bezier(0.3, 1.4, 0.4, 1); }
  .bars i.top { background: var(--blue); }
  .cap { line-height: 1.45; }
  @media (prefers-reduced-motion: reduce) { .bars i { transition: none; } }
</style>
