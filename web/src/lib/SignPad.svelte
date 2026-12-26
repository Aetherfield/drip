<script lang="ts">
  // Where one signs the card, with a finger or the mouse.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { line, MAX_SIGN, pack, SHEET, type Stroke } from './sign';
  let { signed, onsave, onclose }: { /** There is one already. */ signed: boolean; onsave: (sign: string | null) => Promise<void>; onclose: () => void } = $props();
  let box = $state<HTMLDialogElement>(), sheet = $state<SVGSVGElement>();
  let strokes = $state<Stroke[]>([]), pen: number | null = null, busy = $state(false), msg = $state('');
  const size = $derived(pack(strokes).length), full = $derived(size > MAX_SIGN - 20);
  const at = (e: PointerEvent): [number, number] => {
    const b = sheet!.getBoundingClientRect(), to = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)));
    return [to(((e.clientX - b.left) / b.width) * SHEET.w, SHEET.w), to(((e.clientY - b.top) / b.height) * SHEET.h, SHEET.h)];
  };
  function start(e: PointerEvent) {
    // One pen only: a second finger or the palm draws nothing.
    if (pen !== null || busy || full || e.button) return;
    e.preventDefault(); pen = e.pointerId; sheet!.setPointerCapture(pen); msg = ''; strokes.push([at(e)]);
  }
  function draw(e: PointerEvent) {
    if (e.pointerId !== pen || full) return;
    const k = strokes[strokes.length - 1], all = e.getCoalescedEvents?.() ?? [];
    for (const x of all.length ? all : [e]) { const p = at(x), l = k[k.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) >= 5) k.push(p); }
  }
  const lift = (e: PointerEvent) => { if (e.pointerId === pen) pen = null; };
  async function save(sign: string | null) {
    if (busy) return;
    busy = true; msg = '';
    try { await onsave(sign); box?.close(); } catch { msg = t('没存上，再试一次'); } finally { busy = false; }
  }
  onMount(() => box?.showModal());
</script>

<dialog bind:this={box} aria-labelledby="sign-head" onclose={onclose} onclick={(e) => { if (e.target === box && !strokes.length) box?.close(); }}>
  <div class="all">
    <h2 id="sign-head" class="headline">{t('在卡背面签名')}</h2>
    <svg bind:this={sheet} viewBox="0 0 {SHEET.w} {SHEET.h}" role="img" aria-label={t('签名的地方')} onpointerdown={start} onpointermove={draw} onpointerup={lift} onpointercancel={lift}>
      <path class="base" d="M40 196H560" />
      {#each strokes as k, i (i)}<path d={line(k)} />{/each}
      {#if !strokes.length}<text x="300" y="140" text-anchor="middle">{t('用手指或鼠标写')}</text>{/if}
    </svg>
    <p class={['footnote', { bad: !!msg }]} role="status">{msg || (full ? t('写满了，存下来或者重写') : t('只有你自己看得到，付款不认它。'))}</p>
    <div class="two">
      {#if strokes.length}<button class="btn soft" disabled={busy} onclick={() => { strokes = []; pen = null; }}>{t('重写')}</button>
      {:else if signed}<button class="btn soft red" disabled={busy} onclick={() => save(null)}>{t('擦掉签名')}</button>
      {:else}<button class="btn soft" onclick={() => box?.close()}>{t('先不签')}</button>{/if}
      <button class="btn btn-dark" disabled={busy || !strokes.length} onclick={() => save(pack(strokes))}>{t('签好了')}</button>
    </div>
  </div>
</dialog>

<style>
  dialog { width: min(440px, calc(100vw - 24px)); padding: 0; border: 0; border-radius: 28px; background: light-dark(#fff, #1b2d47); color: inherit; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.4); }
  dialog::backdrop { background: rgba(4, 10, 20, 0.55); }
  dialog[open] { animation: up 0.35s cubic-bezier(0.3, 1.2, 0.4, 1); }
  @keyframes up { from { opacity: 0; transform: translateY(20px); } }
  .all { padding: 20px 16px 16px; }
  h2 { margin: 0 4px 12px; }
  svg { display: block; width: 100%; aspect-ratio: 600 / 260; border-radius: 13px; color: #16213a; background: repeating-linear-gradient(135deg, #eef1f5 0 2px, #e4e9ef 2px 4px); touch-action: none; user-select: none; -webkit-user-select: none; cursor: crosshair; }
  path { fill: none; stroke: currentColor; stroke-width: 6.500; stroke-linecap: round; stroke-linejoin: round; }
  .base { stroke: #a9b4c1; stroke-width: 1.500; }
  text { fill: #6b7787; font-size: 24px; }
  p { margin: 10px 4px 0; } .bad { color: var(--red); }
  .two { display: flex; gap: 10px; margin-top: 14px; } .two .btn { flex: 1; margin: 0; } .soft { background: var(--fill); } .red { color: var(--red); }
  @media (prefers-reduced-motion: reduce) { dialog[open] { animation: none; } }
</style>
