<script lang="ts">
  // The browser's own slider lies on top, unseen: fingers, keys and screen readers get the real thing. What shows is
  // drawn: a knob on a spring that turns to glass while held and gives a little at the ends.
  import { onMount, untrack } from 'svelte';
  import { lens } from './lens';
  import { reduced } from './motion';
  import { Spring, loop, PRESS, RELEASE, FOLLOW, SETTLE } from './spring';
  let { value = $bindable(), min = 0, max = 100, label }: { value: number; min?: number; max?: number; label: string } = $props();
  const KNOB = 38, W = 58, H = 38;
  const full = $derived((value - min) / (max - min));
  let box = $state<HTMLElement>(), fill = $state<HTMLElement>(), knob = $state<HTMLElement>(), solid = $state<HTMLElement>(), glass = $state<HTMLElement>();
  let held = false, width = 0, stretch = 0;
  const at = new Spring(untrack(() => full)), lift = new Spring(0);

  function draw(dt: number) {
    if (!knob || !width) return false;
    at.step(dt); lift.step(dt);
    const run = width - KNOB, up = Math.max(0, lift.x);
    stretch += (Math.min(0.25, Math.abs(at.v) * run * 5e-4) * Math.min(1, up) - stretch) * Math.min(1, dt * 18);
    const sx = (KNOB / W + (1 - KNOB / W) * up) * (1 + stretch), sy = (24 / H + (1 - 24 / H) * up) / Math.sqrt(1 + stretch);
    knob.style.transform = `translate(${(KNOB / 2 + at.x * run - W / 2).toFixed(2)}px, -50%) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;
    // From nothing to the whole track, so that through the glass none is left at the start and none missing at the end.
    fill!.style.transform = `scaleX(${Math.max(0, Math.min(1, at.x)).toFixed(4)})`;
    solid!.style.opacity = Math.max(0, 1 - up * 1.7).toFixed(3);
    glass!.style.opacity = Math.min(1, up * 4).toFixed(3);
    return held || !at.still || !lift.still || stretch > 0.002;
  }
  const run = loop(draw);
  $effect(() => { at.aim(full, held ? FOLLOW : SETTLE); if (reduced()) at.jump(full); run.wake(); });
  onMount(() => {
    const ro = new ResizeObserver(() => { width = box!.clientWidth; draw(0); });
    ro.observe(box!);
    return () => { ro.disconnect(); run.stop(); up(); };
  });

  function down(e: PointerEvent) {
    if (e.button) return;
    held = true;
    glass!.style.setProperty('--lens', lens(W, H, 6, 10, 1.12));
    if (!reduced()) lift.aim(1, PRESS);
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    run.wake();
  }
  function move(e: PointerEvent) {
    const run = width - KNOB, p = (e.clientX - box!.getBoundingClientRect().left - KNOB / 2) / run, give = 4 / run; // more would leave the card
    at.aim(p < 0 && full === 0 ? Math.max(-give, p * 0.15) : p > 1 && full === 1 ? Math.min(1 + give, 1 + (p - 1) * 0.15) : full, FOLLOW);
  }
  function up() {
    held = false; lift.aim(0, RELEASE); at.aim(full, SETTLE);
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    if (knob) run.wake();
  }
</script>

<span class="range" bind:this={box}>
  <span class="track"><span class="fill" bind:this={fill}></span></span>
  <span class="knob" bind:this={knob}><span class="solid" bind:this={solid}></span><span class="lens" bind:this={glass}></span></span>
  <input type="range" {min} {max} bind:value aria-label={label} onpointerdown={down} />
</span>

<style>
  .range { position: relative; display: block; flex: 1; min-width: 0; width: 100%; height: 36px; border-radius: 18px; }
  .range:has(input:focus-visible) { outline: 3px solid var(--blue); outline-offset: 2px; }
  .track { position: absolute; inset: 15px 0; border-radius: 3px; overflow: hidden; background: var(--fill); }
  .fill { position: absolute; inset: 0; border-radius: 3px; background: var(--red); transform-origin: 0 50%; }
  .knob { position: absolute; left: 0; top: 50%; width: 58px; height: 38px; pointer-events: none; }
  .knob > * { position: absolute; inset: 0; border-radius: 19px; }
  .solid { background: #fff; box-shadow: 0 3px 8px rgba(0, 0, 0, 0.18), 0 0 0 0.75px rgba(0, 0, 0, 0.05); }
  input { appearance: none; position: absolute; inset: 0; width: 100%; height: 36px; min-height: 36px; margin: 0; opacity: 0; cursor: pointer; touch-action: pan-y; }
  input::-webkit-slider-runnable-track { height: 36px; }
  input::-webkit-slider-thumb { appearance: none; width: 38px; height: 36px; }
  input::-moz-range-thumb { width: 38px; height: 36px; border: 0; }
</style>
