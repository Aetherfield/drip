<script lang="ts">
  // 拖水滴: carry the drop into the envelope. The way it went is what the server looks at (worker/human.ts).
  import { onMount } from 'svelte';
  import { t } from './i18n.svelte';
  type At = { x: number; y: number; from: number };
  let { at, done }: { at: At; done: (trail: number[][]) => void } = $props();
  const PAD = 34, TOP = 62, LOW = 44, START = 0.08; // TOP leaves room for the flap to open
  let field: HTMLElement, w = $state(300), h = $state(170);
  let x = $state(START), y = $state(0);
  let held = $state(false), inside = $state(false);
  let trail: number[][] = [];
  onMount(() => { y = at.from; });

  const px = (v: number, size: number) => PAD + v * (size - 2 * PAD), py = (v: number) => TOP + v * (h - TOP - LOW);
  const near = $derived(Math.hypot(px(x, w) - px(at.x, w), py(y) - py(at.y)) < 40);
  const note = () => { if (trail.length < 390) trail.push([x, y, performance.now()].map((v) => Math.round(v * 1000) / 1000)); };
  let off = { x: 0, y: 0 };
  function down(e: PointerEvent) {
    if (inside || e.button) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const r = field.getBoundingClientRect();
    off = { x: e.clientX - r.left - px(x, w), y: e.clientY - r.top - py(y) };
    held = true; trail = []; note();
  }
  function move(e: PointerEvent) {
    if (!held) return;
    const r = field.getBoundingClientRect(), to = (v: number, from: number, len: number) => Math.max(-0.1, Math.min(1.1, (v - from) / len));
    x = to(e.clientX - r.left - off.x, PAD, w - 2 * PAD); y = to(e.clientY - r.top - off.y, TOP, h - TOP - LOW); note();
  }
  function up() {
    if (!held) return;
    held = false; note();
    // Dropped short of it, or thrown in too fast to have been carried: back to the start.
    if (near && trail.length >= 5 && trail.at(-1)![2] - trail[0][2] >= 150) drop(); else { x = START; y = at.from; trail = []; }
  }
  function drop() { inside = true; const way = trail; setTimeout(() => done(way), 520); }
  function key(e: KeyboardEvent) {
    const by = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.12], ArrowDown: [0, 0.12] }[e.key];
    if (inside) return;
    if (by) { e.preventDefault(); if (!trail.length) note(); x = Math.max(0, Math.min(1, x + by[0])); y = Math.max(0, Math.min(1, y + by[1])); note(); }
    else if ((e.key === 'Enter' || e.key === ' ') && near && trail.length >= 5) { e.preventDefault(); drop(); }
  }
</script>

<div class="field" bind:this={field} bind:clientWidth={w} bind:clientHeight={h} data-ours>
  <p class={['hint', { gone: held || inside }]}>{t('把水滴拖进红包')}</p>
  <div class={['env', { near: near || inside, inside }]} style:left="{px(at.x, w)}px" style:top="{py(at.y)}px" aria-hidden="true"><span class="flap"></span><span class="front"><i></i></span></div>
  <button type="button" class={['drop', { held, inside }]} style:transform="translate({px(x, w) - 24}px, {py(y) - 24}px)" aria-label={t('把水滴拖进红包，也可以用方向键，到了按回车')}
    onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onkeydown={key}>
    <svg viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="dg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fd3ff" /><stop offset="1" stop-color="#0a7cff" /></linearGradient></defs>
      <path d="M24 4 C24 4 9 20 9 30 A15 15 0 0 0 39 30 C39 20 24 4 24 4 Z" fill="url(#dg)" /><path d="M16 30 A8 8 0 0 0 23 38" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" stroke-linecap="round" /></svg>
  </button>
</div>

<style>
  .field { position: relative; width: 100%; height: 170px; border-radius: 26px; background: var(--card); box-shadow: inset 0 0 0 0.5px var(--sep); overflow: hidden; }
  .hint { position: absolute; inset: auto 0 10px; margin: 0; text-align: center; font-size: 13px; color: var(--label2); pointer-events: none; transition: opacity 0.2s; }
  .gone { opacity: 0; }
  .drop { position: absolute; left: 0; top: 0; width: 48px; height: 48px; touch-action: none; cursor: grab; transition: transform 0.45s cubic-bezier(0.3, 1.4, 0.5, 1); }
  .drop svg { width: 48px; height: 48px; filter: drop-shadow(0 4px 8px rgba(10, 124, 255, 0.35)); transition: scale 0.25s cubic-bezier(0.3, 1.6, 0.5, 1); }
  .held { transition: none; cursor: grabbing; }
  .held svg { scale: 1.18; }
  .inside svg { scale: 0; transition: scale 0.32s ease-in; }
  .env { position: absolute; width: 54px; height: 66px; margin: -33px 0 0 -27px; perspective: 200px; transition: scale 0.3s cubic-bezier(0.3, 1.6, 0.5, 1); }
  .front { position: absolute; inset: 0; border-radius: 10px; background: linear-gradient(180deg, #ff5b45, #e5352b); box-shadow: 0 6px 16px rgba(229, 53, 43, 0.35); }
  .front i { position: absolute; left: 50%; top: 21px; width: 16px; height: 16px; margin-left: -8px; border-radius: 50%; background: #ffd37a; transition: scale 0.2s; }
  .flap { position: absolute; inset: 0 0 auto; z-index: 1; height: 27px; border-radius: 10px 10px 50% 50%; background: #f04a3a; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.18); transform-origin: top; transition: transform 0.3s cubic-bezier(0.3, 1.3, 0.5, 1); }
  .near { scale: 1.12; }
  .near .flap { transform: rotateX(150deg); }
  .near .front i { scale: 0; }
  .env.inside { animation: gulp 0.5s ease-out 0.2s; }
  .env.inside .flap { transform: none; transition-delay: 0.24s; }
  @keyframes gulp { 40% { scale: 1.3 1.02; } 70% { scale: 1.05 1.2; } }
</style>
