<script lang="ts" generics="T extends string">
  // iOS segmented control. Press it anywhere and the thumb comes, lifted into a lens that lies over the words and
  // bends them; take it along, let go, and it sets down on the nearest one.
  import { onMount, untrack } from 'svelte';
  import { bends, lens } from './lens';
  import { reduced } from './motion';
  import { Spring, loop, PRESS, RELEASE, FOLLOW, SETTLE } from './spring';
  let { value = $bindable(), options, label, small = false, onpick }: { value: T; options: readonly (readonly [T, string])[]; label: string; small?: boolean; onpick?: (v: T) => void } = $props();
  const at = $derived(Math.max(0, options.findIndex(([v]) => v === value)));
  const OUT = 5; // how far the lens reaches past the thumb it came from, as in the styles
  let box = $state<HTMLElement>(), glass = $state<HTMLElement>();
  let hold: { id: number; x: number; grip: number; moved: boolean } | null = null;
  let dragged = false, stretch = 0, timer: ReturnType<typeof setTimeout>;
  const x = new Spring(untrack(() => at)), lift = new Spring(0);
  const cell = () => (box!.clientWidth - 4) / options.length;

  const run = loop((dt) => {
    if (!box) return false;
    x.step(dt); lift.step(dt);
    const up = Math.max(0, lift.x);
    stretch += (Math.min(0.2, Math.abs(x.v) * cell() * 3e-4) * Math.min(1, up) - stretch) * Math.min(1, dt * 16);
    const s = box.style;
    s.setProperty('--at', x.x.toFixed(4)); s.setProperty('--up', up.toFixed(3));
    s.setProperty('--sx', (1 + stretch).toFixed(4)); s.setProperty('--sy', (1 / Math.sqrt(1 + stretch)).toFixed(4));
    // Where the glass cannot magnify, the word under it does it by itself.
    if (!bends) box.querySelectorAll<HTMLElement>('button > span').forEach((el, i) => { el.style.scale = String(1 + 0.12 * Math.min(1, up) * Math.max(0, 1 - Math.abs(i - x.x))); });
    return !!hold || !x.still || !lift.still || stretch > 0.002;
  });
  $effect(() => { if (hold) return; if (reduced()) { x.jump(at); box?.style.setProperty('--at', String(at)); } else x.aim(at, SETTLE); run.wake(); });
  onMount(() => () => { clearTimeout(timer); run.stop(); off(); });

  const pick = (v: T) => { if (v === value) return; value = v; onpick?.(v); };
  const near = (to: number) => Math.max(0, Math.min(options.length - 1, to));
  function down(e: PointerEvent) {
    if (e.button) return;
    dragged = false; clearTimeout(timer);
    const r = box!.getBoundingClientRect(), p = (e.clientX - r.left - 2) / cell(), i = near(Math.floor(p));
    hold = { id: e.pointerId, x: e.clientX, grip: i === at ? at + 0.5 - p : 0, moved: false };
    glass!.style.setProperty('--lens', lens(cell() + OUT * 2, r.height - 4 + OUT * 2, 9, 11, 1.1));
    if (!reduced()) { lift.aim(1, PRESS); x.aim(i, SETTLE); }
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    run.wake();
  }
  function move(e: PointerEvent) {
    if (!hold || e.pointerId !== hold.id) return;
    if (!hold.moved && Math.abs(e.clientX - hold.x) < (e.pointerType === 'mouse' ? 4 : 8)) return;
    hold.moved = dragged = true;
    const p = (e.clientX - box!.getBoundingClientRect().left - 2) / cell() - 0.5 + hold.grip, last = options.length - 1;
    x.aim(p < 0 ? p * 0.12 : p > last ? last + (p - last) * 0.12 : p, FOLLOW);
  }
  function up(e: PointerEvent) {
    if (!hold || e.pointerId !== hold.id) return;
    const { moved } = hold, to = near(Math.round(x.to));
    hold = null; off();
    if (e.type === 'pointercancel') x.aim(at, SETTLE);
    else if (moved) { x.aim(to, SETTLE); pick(options[to][0]); }
    // After a tap the glass stays up until it has arrived.
    timer = setTimeout(() => { lift.aim(0, RELEASE); run.wake(); }, moved || e.type === 'pointercancel' ? 0 : 150);
    run.wake();
  }
  function off() { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); }
  function key(e: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const i = (at + by + options.length) % options.length;
    pick(options[i][0]);
    box!.querySelectorAll<HTMLElement>('[role=radio]')[i].focus();
  }
</script>

<div class={['seg', { small }]} role="radiogroup" aria-label={label} tabindex="-1" bind:this={box} style:--n={options.length} onpointerdown={down} onkeydown={key}>
  <span class="thumb" aria-hidden="true"></span>
  {#each options as [v, text] (v)}
    <button type="button" role="radio" aria-checked={value === v} tabindex={value === v ? 0 : -1} onclick={(e) => { if (dragged && e.detail) { dragged = false; return; } pick(v); }}><span>{text}</span></button>
  {/each}
  <span class="thumb over" aria-hidden="true"><span class="lens" bind:this={glass}></span></span>
</div>

<style>
  .seg { position: relative; display: grid; grid-template-columns: repeat(var(--n), 1fr); padding: 2px; border-radius: 99px; background: var(--fill); touch-action: pan-y; outline: none; }
  .thumb { position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc((100% - 4px) / var(--n)); pointer-events: none; transform: translateX(calc(var(--at, 0) * 100%)) scale(var(--sx, 1), var(--sy, 1)); }
  .thumb:not(.over) { border-radius: 99px; background: var(--thumb); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12); opacity: calc(1 - var(--up, 0) * 1.8); }
  .lens { position: absolute; inset: -5px; border-radius: 99px; opacity: calc(var(--up, 0) * 1.6); transform: scale(calc(0.92 + 0.08 * var(--up, 0)), calc(0.78 + 0.22 * var(--up, 0))); }
  /* One weight for all: on Windows the bold of a Chinese word is another width, and it jumped. */
  button { position: relative; min-height: 36px; padding: 0 14px; border-radius: 99px; font-size: 15px; font-weight: 500; white-space: nowrap; }
  button > span { display: inline-block; }
  .small button { min-height: 28px; padding: 0 10px; font-size: 13px; }
</style>
