<script lang="ts">
  // The iOS stepper: one capsule, two halves. Held down, it keeps counting, faster and faster.
  import { onDestroy } from 'svelte';
  import Icon from './Icon.svelte';
  let { less, more, onstep, atMin = false }: { less: string; more: string; onstep: (by: 1 | -1) => void; atMin?: boolean } = $props();
  let timer: ReturnType<typeof setTimeout>;
  let ran = false;
  function hold(by: 1 | -1) {
    ran = false;
    let wait = 130;
    const again = () => { ran = true; onstep(by); wait = Math.max(28, wait * 0.93); timer = setTimeout(again, wait); };
    clearTimeout(timer); timer = setTimeout(again, 480);
  }
  const stop = () => clearTimeout(timer);
  onDestroy(stop);
  // The click after a long hold is only the finger coming up.
  const click = (by: 1 | -1) => { stop(); if (ran) { ran = false; return; } onstep(by); };
</script>

<span class="stepper">
  <button type="button" aria-label={less} disabled={atMin} onpointerdown={() => hold(-1)} onpointerup={stop} onpointerleave={stop} onpointercancel={stop} onclick={() => click(-1)}><Icon icon="minus" size={15} /></button>
  <i aria-hidden="true"></i>
  <button type="button" aria-label={more} onpointerdown={() => hold(1)} onpointerup={stop} onpointerleave={stop} onpointercancel={stop} onclick={() => click(1)}><Icon icon="plus" size={15} /></button>
</span>

<style>
  .stepper { flex: none; display: inline-flex; align-items: center; height: 34px; border-radius: 17px; background: var(--fill); }
  button { width: 48px; height: 34px; border-radius: 17px; display: inline-flex; align-items: center; justify-content: center; touch-action: manipulation; transition: background 0.35s ease, opacity 0.2s ease; }
  button:active { background: var(--fill); transition-duration: 0s; }
  button:disabled { opacity: 0.3; cursor: default; }
  i { width: 1px; height: 18px; background: var(--label3); opacity: 0.6; }
</style>
