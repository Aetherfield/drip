<script lang="ts">
  // A number followed by our 💧 mark. With `tween`, changes roll to the new value.
  import { Tween } from 'svelte/motion';
  import { cubicOut } from 'svelte/easing';

  let { value, size, tween = false }: { value: string; size?: number; tween?: boolean } = $props();
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const n = new Tween(0, { duration: reduce ? 0 : 600, easing: cubicOut });
  let first = true;
  $effect(() => { const v = Number(value) || 0; n.set(v, first ? { duration: 0 } : undefined); first = false; });
  const shown = $derived(tween ? n.current.toFixed(2) : value);
</script>

<span class="amt" style:font-size={size ? `${size}px` : null}><span class="num">{shown}</span><span class="drop" role="img" aria-label="雨额"></span></span>

<style>
  .amt { white-space: nowrap; }
</style>
