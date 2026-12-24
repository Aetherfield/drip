<script lang="ts">
  // One example of who would get what, made by the very code the server runs. Tap for another.
  import { t } from './i18n.svelte';
  import { split, MAX_TOTAL } from '../../../worker/money';
  let { kind, rule, spread, cents, count }: { kind: 'lucky' | 'equal'; rule: 'double' | 'band' | 'cut'; spread: number; cents: number; count: number } = $props();
  const f = (c: number) => (c / 100).toFixed(2);
  let roll = $state(0);
  const shares = $derived.by(() => {
    void roll;
    return cents >= count && cents <= MAX_TOTAL && count <= 1000 ? split(cents, count, kind, rule === 'band' ? { name: rule, spread } : { name: rule }) : [];
  });
  const top = $derived(Math.max(1, ...shares));
</script>

{#if shares.length > 1}
  <button type="button" class="demo" onclick={() => roll++} aria-label={t('再随机一个例子')}>
    <span class="bars" aria-hidden="true">{#each shares.slice(0, 40) as x, i (i)}<i class={{ top: kind === 'lucky' && x === top }} style="height:{Math.max(9, (x / top) * 100)}%"></i>{/each}</span>
    <span class="footnote num">{kind === 'equal' ? t('每人 {0}', f(shares[0])) : t('比如这样：最多 {0}，最少 {1}', f(top), f(Math.min(...shares)))}</span>
  </button>
{/if}

<style>
  .demo { display: flex; flex-direction: column; align-items: center; gap: 10px; width: 100%; padding: 6px; border-radius: 18px; }
  .bars { display: flex; align-items: flex-end; justify-content: center; gap: 4px; height: 44px; width: 100%; }
  .bars i { flex: 1; max-width: 16px; min-width: 2px; border-radius: 5px; background: var(--fill); transition: height 0.5s cubic-bezier(0.3, 1.4, 0.4, 1), background 0.3s ease; }
  .bars i.top { background: linear-gradient(180deg, #ffd97a, #e9a93a); }
  .num { font-weight: 400; }
</style>
