<script lang="ts">
  // Rain on the lake: a drop falls now and then, and wherever you tap.
  import { onMount } from 'svelte';
  import { reduced } from './motion';
  import { page } from './visible.svelte';
  /** More drops, sooner. */
  let { fast = false }: { fast?: boolean } = $props();
  type R = { id: number; x: number; y: number; s: number; fall: boolean };
  let list = $state<R[]>([]);
  let id = 0;
  function add(x: number, y: number, fall: boolean) {
    const r = { id: id++, x, y, s: 0.7 + (y - 50) / 70, fall };
    list = [...list.slice(-9), r];
    setTimeout(() => (list = list.filter((v) => v.id !== r.id)), 3400);
  }
  onMount(() => {
    if (reduced()) return;
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      if (page.visible) add(6 + Math.random() * 88, 62 + Math.random() * 34, true);
      t = setTimeout(next, (900 + Math.random() * 1500) / (fast ? 5 : 1));
    };
    t = setTimeout(next, 700);
    const tap = (e: PointerEvent) => {
      if ((e.target as Element).closest('a, button, input, label, header')) return;
      const y = (e.clientY / innerHeight) * 100;
      if (y > 52) add((e.clientX / innerWidth) * 100, y, false);
    };
    addEventListener('pointerdown', tap);
    return () => { clearTimeout(t); removeEventListener('pointerdown', tap); };
  });
</script>

<div class="lake" aria-hidden="true">
  {#each list as r (r.id)}
    <span class={['r', { fall: r.fall }]} style="left:{r.x}%; top:{r.y}%; --s:{r.s}"><i></i><i></i><i></i>{#if r.fall}<b></b>{/if}</span>
  {/each}
</div>

<style>
  .lake { position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; }
  .r { position: absolute; --wait: 0s; transform: scale(var(--s)); }
  .r.fall { --wait: 0.42s; }
  i { position: absolute; left: -70px; top: -22px; width: 140px; height: 44px; border-radius: 50%; border: 1.5px solid rgba(255, 255, 255, 0.75); opacity: 0; animation: ring 2.2s cubic-bezier(0.15, 0.6, 0.3, 1) var(--wait); }
  i:nth-child(2) { animation-delay: calc(var(--wait) + 0.22s); }
  i:nth-child(3) { animation-delay: calc(var(--wait) + 0.46s); }
  b { position: absolute; left: -4px; top: -11px; width: 8px; height: 11px; background: url(/drop.svg) center / contain no-repeat; opacity: 0; animation: fall 0.44s cubic-bezier(0.5, 0, 0.9, 0.6); }
  @keyframes ring { 0% { transform: scale(0.04); opacity: 0.9; } 100% { transform: scale(1); opacity: 0; } }
  @keyframes fall { 0% { transform: translateY(-46vh); opacity: 0; } 25% { opacity: 1; } 100% { transform: none; opacity: 1; } }
</style>
