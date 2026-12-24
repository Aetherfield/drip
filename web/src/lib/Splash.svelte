<script lang="ts">
  // 💧 arriving in the balance, or leaving it.
  let { dir }: { dir: 'in' | 'out' } = $props();
  const drops = Array.from({ length: 14 }, (_, i) => ({ x: (i * 41 + 7) % 100, d: ((i * 5) % 9) * 0.05, s: 10 + ((i * 3) % 5) * 3, r: ((i * 29) % 50) - 25 }));
</script>

<span class={dir} aria-hidden="true">{#each drops as d}<i style="left:{d.x}%; width:{d.s}px; height:{d.s * 1.3}px; animation-delay:{d.d}s; --r:{d.r}px"></i>{/each}</span>

<style>
  span { position: absolute; inset: 0; pointer-events: none; }
  i { position: absolute; top: 50%; background: url(/drop.svg) center / contain no-repeat; opacity: 0; }
  .in i { animation: land 0.75s cubic-bezier(0.5, 0, 0.8, 0.5) both; }
  .out i { animation: leave 0.9s cubic-bezier(0.3, 0.2, 0.3, 1) both; }
  @keyframes land { from { transform: translate(var(--r), -130px); opacity: 0; } 30% { opacity: 1; } 90% { opacity: 1; } to { transform: scale(0.3); opacity: 0; } }
  @keyframes leave { from { transform: scale(0.4); opacity: 0; } 25% { opacity: 1; } to { transform: translate(calc(var(--r) * 2 + 60px), -120px); opacity: 0; } }
</style>
