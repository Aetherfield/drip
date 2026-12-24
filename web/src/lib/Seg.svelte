<script lang="ts" generics="T extends string">
  // iOS segmented control. The thumb is a thing you can hold: tap a label, or take the thumb and drag it over.
  let { value = $bindable(), options, label, small = false, onpick }: { value: T; options: readonly (readonly [T, string])[]; label: string; small?: boolean; onpick?: (v: T) => void } = $props();
  const at = $derived(Math.max(0, options.findIndex(([v]) => v === value)));
  let box = $state<HTMLElement>();
  let hold = $state(false);
  let drag = $state<number | null>(null);
  let start = 0, dragged = false;

  const pick = (v: T) => { if (v === value) return; value = v; onpick?.(v); };
  function down(e: PointerEvent) {
    if (e.button) return;
    dragged = false;
    const r = box!.getBoundingClientRect();
    if (Math.floor(((e.clientX - r.left) / r.width) * options.length) !== at) return;
    hold = true; start = e.clientX;
  }
  function move(e: PointerEvent) {
    if (!hold) return;
    const w = (box!.clientWidth - 4) / options.length, by = e.clientX - start;
    if (drag === null && Math.abs(by) < 4) return;
    if (drag === null) { dragged = true; box!.setPointerCapture(e.pointerId); }
    drag = Math.max(0, Math.min(options.length - 1, at + by / w));
  }
  function up() {
    const to = drag; hold = false; drag = null;
    if (to !== null) pick(options[Math.round(to)][0]);
  }
  function key(e: KeyboardEvent) {
    const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const i = (at + by + options.length) % options.length;
    pick(options[i][0]);
    box!.querySelectorAll<HTMLElement>('[role=radio]')[i].focus();
  }
</script>

<div class={['seg', { small, hold, drag: drag !== null }]} role="radiogroup" aria-label={label} tabindex="-1" bind:this={box} style="--n:{options.length}; --at:{drag ?? at}"
  onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={key}>
  <span class="thumb" aria-hidden="true"></span>
  {#each options as [v, text] (v)}
    <button type="button" role="radio" aria-checked={value === v} tabindex={value === v ? 0 : -1} onclick={(e) => { if (dragged && e.detail) { dragged = false; return; } pick(v); }}>{text}</button>
  {/each}
</div>

<style>
  .seg { position: relative; display: grid; grid-template-columns: repeat(var(--n), 1fr); padding: 2px; border-radius: 99px; background: var(--fill); touch-action: pan-y; outline: none; }
  .thumb { position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc((100% - 4px) / var(--n)); transform: translateX(calc(var(--at) * 100%)); transition: transform 0.5s cubic-bezier(0.3, 1.35, 0.4, 1); }
  .thumb::before { content: ''; position: absolute; inset: 0; border-radius: 99px; background: var(--thumb); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12); transition: transform 0.35s cubic-bezier(0.3, 1.6, 0.4, 1), background 0.2s ease, box-shadow 0.2s ease; }
  .drag .thumb { transition: none; }
  /* Held, it swells past the track and turns to glass. */
  .hold .thumb::before { transform: scale(1.07, 1.18); background: color-mix(in srgb, var(--thumb) 62%, transparent); box-shadow: 0 5px 16px rgba(0, 0, 0, 0.18), inset 0 0 0 0.5px var(--shine), inset 0 1px 1px var(--shine); }
  button { position: relative; min-height: 36px; padding: 0 14px; border-radius: 99px; font-size: 15px; font-weight: 500; white-space: nowrap; }
  button[aria-checked='true'] { font-weight: 600; }
  .small button { min-height: 28px; padding: 0 10px; font-size: 13px; }
</style>
