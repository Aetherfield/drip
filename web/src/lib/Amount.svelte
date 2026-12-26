<script lang="ts">
  // A number followed by our 💧 mark. With `tween`, each digit is a wheel that rolls to its new place.
  import { t } from './i18n.svelte';
  let { value, size, tween = false, from, unit = 'drip' }: { /** 'drip', 'ldc', or the word for it. */ unit?: string; value: string; size?: number; tween?: boolean; from?: string } = $props();
  // `from`: start there on first paint, then roll to the value.
  let started = $state(false);
  $effect(() => {
    if (from === undefined) return;
    const t = setTimeout(() => (started = true), 60);
    return () => clearTimeout(t);
  });
  const shown = $derived(from !== undefined && !started ? from.padStart(value.length, '0') : value);
  // Wheels stop on fractions of a pixel, a different one for each digit, so at rest the plain text shows instead.
  let rolling = $state(false);
  let last: string | null = null;
  $effect.pre(() => {
    const now = shown, first = last === null;
    if (now === last) return;
    last = now;
    if (first || !tween) return;
    rolling = true;
    const t = setTimeout(() => (rolling = false), 1100);
    return () => clearTimeout(t);
  });
  // Keyed from the right, so 9.00 → 10.00 keeps the cents in place.
  const chars = $derived([...shown].map((ch, i, a) => ({ ch, k: a.length - i })));
</script>

<span class="amt" style:font-size={size ? `${size}px` : null}>{#if tween}<span class={['num', { rolling }]} aria-label={value} role="img">{#each chars as c (c.k)}{#if /\d/.test(c.ch)}<span class="w"><span class="still">{c.ch}</span><span class="strip" style="--d:{c.ch}; --k:{c.k}">{#each '0123456789' as d}<span>{d}</span>{/each}</span></span>{:else}<span>{c.ch}</span>{/if}{/each}</span>{:else}<span class="num">{value}</span>{/if}{#if unit !== 'drip'}<span class="ldc">{unit === 'ldc' ? 'LDC' : unit}</span>{:else}<span class="drop" role="img" aria-label={t('雨额')}></span>{/if}</span>

<style>
  .amt { white-space: nowrap; }
  .ldc { margin-left: 0.3em; font-size: 0.62em; font-weight: 600; opacity: 0.6; }
  .w { position: relative; display: inline-block; clip-path: inset(-0.06em 0); }
  .rolling .still { visibility: hidden; }
  .num:not(.rolling) .strip { visibility: hidden; }
  .strip { position: absolute; left: 0; top: 0; transform: translateY(calc(var(--d) * -10%)); transition: transform 0.75s cubic-bezier(0.16, 1, 0.3, 1); transition-delay: calc(var(--k) * 25ms); }
  .strip > span { display: block; }
</style>
