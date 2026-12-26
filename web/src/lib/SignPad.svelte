<script lang="ts">
  // Where one signs the card: by hand, with a pen that feels pressure, or typed in the fonts of this device.
  // On a phone held upright the sheet lies on its side, so that there is room to write; the whole screen is the sheet's,
  // and nothing behind it can scroll.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { allFonts, base64, canAsk, fontsHere, paint, PEN, SHEET, toPng, type Dot, type Font, type Step } from './sign';
  let { signed, onsave, onclose }: { /** There is one already. */ signed: boolean; onsave: (png: string | null) => Promise<void>; onclose: () => void } = $props();
  let box = $state<HTMLDialogElement>(), can = $state<HTMLCanvasElement>();
  let mode = $state<'pen' | 'type'>('pen'), busy = $state(false), msg = $state('');
  let steps = $state.raw<Step[]>([]), text = $state(''), font = $state('cursive');
  let fonts = $state<Font[]>([{ font: 'cursive', name: t('手写体') }]), every = $state(false), find = $state('');
  const upright = new MediaQuery('(orientation: portrait) and (max-width: 700px) and (pointer: coarse)');
  const side = $derived(upright.current && mode === 'pen');
  const all = $derived<Step[]>(text.trim() ? [...steps, { text, font }] : steps);
  const shown = $derived(find.trim() ? fonts.filter((f) => `${f.name} ${f.font}`.toLowerCase().includes(find.trim().toLowerCase())) : fonts);

  // ---------- drawing ----------
  let now: Dot[] | null = null, id = -1, last = { x: 0, y: 0, at: 0, w: PEN }, frame = 0, kept: HTMLCanvasElement | null = null;
  const dpr = () => Math.min(3, devicePixelRatio || 1);
  function scene(c: HTMLCanvasElement, list: Step[], over?: HTMLCanvasElement | null) {
    const g = c.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    if (over) g.drawImage(over, 0, 0);
    g.setTransform(c.width / SHEET.w, 0, 0, c.height / SHEET.h, 0, 0); paint(g, list);
  }
  /** What is done already is drawn once; the stroke under the pen anew each time. */
  function redraw() {
    if (!can) return;
    const w = Math.round(can.clientWidth * dpr()), h = Math.round(can.clientHeight * dpr());
    if (!w || !h) return;
    if (can.width !== w || can.height !== h) { can.width = w; can.height = h; }
    kept ??= document.createElement('canvas'); kept.width = w; kept.height = h;
    scene(kept, all); scene(can, now ? [{ dots: now }] : [], kept);
  }
  const live = () => { frame = 0; if (can && now) scene(can, [{ dots: now }], kept); };
  $effect(() => { void all; void side; void mode; redraw(); });

  /** From the screen to the sheet, which may lie on its side. */
  function at(e: PointerEvent): [number, number] {
    const b = can!.getBoundingClientRect(), [x, y] = side ? [(e.clientY - b.top) / b.height, (b.right - e.clientX) / b.width] : [(e.clientX - b.left) / b.width, (e.clientY - b.top) / b.height];
    return [Math.min(1, Math.max(0, x)) * SHEET.w, Math.min(1, Math.max(0, y)) * SHEET.h];
  }
  /** A pen says how hard it is pressed. A finger or a mouse does not: there the quick parts come out thinner. */
  function width(e: PointerEvent, x: number, y: number): number {
    const to = e.pointerType === 'pen' && e.pressure > 0 ? PEN * (0.25 + 1.6 * e.pressure ** 1.2) : PEN * Math.max(0.5, 1.25 - (Math.hypot(x - last.x, y - last.y) / Math.max(1, e.timeStamp - last.at)) * 0.16);
    return last.w + (to - last.w) * 0.35;
  }
  function start(e: PointerEvent) {
    // One pen only. A real pen wins over the palm that lies on the glass.
    if (busy || mode !== 'pen' || e.button || (now && !(e.pointerType === 'pen' && touch))) return;
    e.preventDefault(); msg = ''; id = e.pointerId; touch = e.pointerType !== 'pen'; can!.setPointerCapture(id);
    const [x, y] = at(e);
    last = { x, y, at: e.timeStamp, w: e.pointerType === 'pen' && e.pressure > 0 ? PEN * (0.25 + 1.6 * e.pressure ** 1.2) : PEN };
    now = [[x, y, last.w]]; frame ||= requestAnimationFrame(live);
  }
  let touch = false;
  function draw(e: PointerEvent) {
    if (!now || e.pointerId !== id) return;
    const more = e.getCoalescedEvents?.() ?? [];
    for (const p of more.length ? more : [e]) {
      const [x, y] = at(p);
      if (Math.hypot(x - last.x, y - last.y) < 2.5) continue;
      const w = width(p, x, y);
      last = { x, y, at: p.timeStamp, w }; now.push([x, y, w]);
    }
    frame ||= requestAnimationFrame(live);
  }
  function lift(e: PointerEvent) {
    if (!now || e.pointerId !== id) return;
    const dots = now;
    now = null; id = -1; steps = [...steps, { dots }];
  }

  // ---------- what one can do ----------
  /** The piece being typed becomes one of the steps, and the next begins after it. */
  function join() { if (text.trim()) { steps = [...steps, { text, font }]; text = ''; } }
  function undo() { msg = ''; if (now) { now = null; redraw(); } else if (text) text = ''; else steps = steps.slice(0, -1); }
  function clear() { steps = []; text = ''; now = null; msg = ''; }
  function go(m: 'pen' | 'type') { if (m === mode) return; join(); mode = m; msg = ''; }
  async function more() {
    try { const f = await allFonts(); if (f.length) { fonts = f; every = true; } else msg = t('浏览器没给字体列表'); } catch { msg = t('浏览器没给字体列表'); }
  }
  async function save() {
    if (busy) return;
    busy = true; msg = '';
    try { const b = await toPng(all); if (!b) { msg = t('还什么都没写'); return; } await onsave(await base64(b)); box?.close(); } catch { msg = t('没存上，再试一次'); } finally { busy = false; }
  }
  async function wipe() { if (busy) return; busy = true; msg = ''; try { await onsave(null); box?.close(); } catch { msg = t('没存上，再试一次'); } finally { busy = false; } }
  async function download() {
    const b = await toPng(all);
    if (!b) return;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(b), download: 'signature.png' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  function key(e: KeyboardEvent) { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement && text)) { e.preventDefault(); undo(); } }

  onMount(() => {
    const root = document.documentElement, was = root.style.overflow, hold = (e: TouchEvent) => { if (!(e.target instanceof Element && e.target.closest('.fonts, .words'))) e.preventDefault(); };
    root.style.overflow = 'hidden'; box!.showModal(); fonts = [...fontsHere(), ...fonts]; font = fonts[0].font;
    // Older iPhones scroll the page behind in spite of touch-action.
    box!.addEventListener('touchmove', hold, { passive: false });
    const size = new ResizeObserver(redraw); size.observe(can!);
    return () => { root.style.overflow = was; size.disconnect(); cancelAnimationFrame(frame); };
  });
</script>

<dialog bind:this={box} class={{ side }} aria-label={t('在卡背面签名')} {onclose} onkeydown={key}>
  <div class="all">
    <div class="bar">
      <span class="modes" role="radiogroup" aria-label={t('怎么签')}>
        <button role="radio" aria-checked={mode === 'pen'} onclick={() => go('pen')}>{t('手写')}</button><button role="radio" aria-checked={mode === 'type'} onclick={() => go('type')}>{t('打字')}</button>
      </span>
      <span class="tools"><button disabled={!all.length} onclick={undo}>{t('撤回')}</button><button disabled={!all.length} onclick={clear}>{t('重写')}</button><button disabled={!all.length} onclick={download}>{t('存 PNG')}</button></span>
    </div>
    <div class="room"><div class="sheet">
      <canvas bind:this={can} class={mode} aria-label={t('签名的地方')} onpointerdown={start} onpointermove={draw} onpointerup={lift} onpointercancel={lift}></canvas>
      <i></i>{#if !all.length && mode === 'pen'}<span class="hint">{side ? t('把手机横过来写') : t('用手指、鼠标或手写笔写')}</span>{/if}
    </div></div>
    {#if mode === 'type'}
      <div class="words">
        <div class="type"><input bind:value={text} maxlength="24" placeholder={t('输入文字')} aria-label={t('输入文字')} autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" /><button disabled={!text.trim()} onclick={join}>{t('再接一段')}</button></div>
        {#if every}<input class="find" bind:value={find} placeholder={t('找字体，一共 {0} 种', fonts.length)} aria-label={t('找字体')} autocomplete="off" spellcheck="false" />{/if}
        <div class="fonts" role="radiogroup" aria-label={t('字体')}>
          {#each shown.slice(0, 80) as f (f.font)}<button role="radio" aria-checked={font === f.font} title={f.font} onclick={() => (font = f.font)}><span style:font-family={f.font === 'cursive' ? 'cursive' : `"${f.font.replace(/["\\]/g, '')}", cursive`}>{text.trim() || f.name}</span><small>{f.name}</small></button>{/each}
        </div>
        {#if canAsk && !every}<button class="link" onclick={more}>{t('用这台电脑上的所有字体')}</button>{/if}
      </div>
    {/if}
    <div class="bar end">
      <p class={['footnote', { bad: !!msg }]} role="status">{msg || t('只有你自己看得到，付款不认它。')}</p>
      {#if signed && !all.length}<button class="btn soft red" disabled={busy} onclick={wipe}>{t('擦掉签名')}</button>{/if}
      <button class="btn soft" onclick={() => box?.close()}>{t('先不签')}</button>
      <button class="btn btn-dark" disabled={busy || !all.length} onclick={save}>{busy ? t('在存…') : t('签好了')}</button>
    </div>
  </div>
</dialog>

<style>
  dialog { width: min(820px, calc(100vw - 32px)); max-width: none; max-height: calc(100dvh - 24px); padding: 0; border: 0; border-radius: 28px; overflow: auto; overscroll-behavior: contain; background: light-dark(#fff, #1b2d47); color: inherit; box-shadow: 0 24px 60px rgba(0, 0, 0, 0.4); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
  dialog::backdrop { background: rgba(4, 10, 20, 0.55); }
  dialog[open] { animation: up 0.35s cubic-bezier(0.3, 1.2, 0.4, 1); }
  @keyframes up { from { opacity: 0; transform: translateY(20px); } }
  .all { display: flex; flex-direction: column; gap: 12px; padding: 16px; }
  .bar { display: flex; align-items: center; gap: 8px; }
  .modes { display: flex; padding: 2px; border-radius: 99px; background: var(--fill); } .modes button { min-height: 38px; padding: 0 16px; border-radius: 99px; font-size: 15px; font-weight: 600; } .modes [aria-checked='true'] { background: var(--thumb); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12); }
  .tools { display: flex; margin-left: auto; } .tools button { min-height: 44px; padding: 0 10px; color: var(--blue); font-size: 15px; font-weight: 500; white-space: nowrap; }
  .tools :disabled, .type :disabled { opacity: 0.35; }
  .room { min-height: 0; display: grid; place-items: center; container-type: inline-size; }
  .sheet { position: relative; width: 100%; aspect-ratio: 1000 / 400; border-radius: 13px; overflow: hidden; color: #6b7787; background: repeating-linear-gradient(135deg, #eef1f5 0 2px, #e4e9ef 2px 4px); }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; z-index: 1; } canvas.pen { cursor: crosshair; }
  .sheet i { position: absolute; left: 6%; right: 6%; top: 76%; height: 1px; background: #a9b4c1; }
  .hint { position: absolute; inset: 0; display: grid; place-items: center; font-size: 15px; }
  .words { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
  .type { display: flex; gap: 8px; } .type button { flex: none; min-height: 44px; padding: 0 14px; border-radius: 14px; background: var(--fill); font-size: 15px; font-weight: 600; }
  input { flex: 1; min-width: 0; height: 44px; padding: 0 14px; border: 0; border-radius: 14px; background: var(--fill); font-size: 17px; user-select: text; -webkit-user-select: text; touch-action: manipulation; } .find { flex: none; }
  .fonts { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; max-height: 210px; overflow-y: auto; overscroll-behavior: contain; touch-action: pan-y; }
  .fonts button { display: flex; flex-direction: column; justify-content: center; min-width: 0; height: 64px; padding: 4px 12px; border-radius: 14px; background: var(--fill); text-align: left; overflow: hidden; }
  .fonts [aria-checked='true'] { box-shadow: inset 0 0 0 2px var(--blue); }
  .fonts span { height: 34px; line-height: 34px; font-size: 21px; white-space: nowrap; overflow: hidden; } .fonts small { font-size: 11px; line-height: 14px; color: var(--label2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .link { align-self: flex-start; min-height: 40px; color: var(--blue); font-size: 15px; }
  .end p { flex: 1; min-width: 0; margin: 0; } .end .btn { flex: none; width: auto; min-height: 46px; margin: 0; padding: 0 20px; } .soft { background: var(--fill); } .red, .bad { color: var(--red); }

  /* A phone: all of the screen. */
  @media (max-width: 700px), (max-height: 500px) {
    dialog { width: 100vw; height: 100dvh; max-height: none; border-radius: 0; animation: none !important; }
    .all { box-sizing: border-box; height: 100%; padding: max(12px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(12px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left)); }
    .fonts { flex: 1; max-height: none; min-height: 130px; align-content: start; } .words { flex: 1; }
    .bar.end { flex-wrap: wrap; } .bar.end p { flex-basis: 100%; }
  }
  @media (max-height: 500px) { .room { flex: 1; container-type: size; } .sheet { width: min(100cqw, 250cqh); } .bar.end { flex-wrap: nowrap; } .bar.end p { flex-basis: 0; } }
  /* Upright: everything a quarter turn round, its top at the right edge. */
  .side { overflow: hidden; }
  .side .all { position: fixed; left: 50%; top: 50%; width: 100dvh; height: 100vw; transform: translate(-50%, -50%) rotate(90deg); gap: 8px; padding: max(10px, env(safe-area-inset-right)) max(20px, env(safe-area-inset-bottom)) max(10px, env(safe-area-inset-left)) max(20px, env(safe-area-inset-top)); }
  .side .room { flex: 1; container-type: size; } .side .sheet { width: min(100cqw, 250cqh); }
  .side .bar.end { flex-wrap: nowrap; } .side .bar.end p { flex-basis: 0; }
  @media (prefers-reduced-motion: reduce) { dialog[open] { animation: none; } }
</style>
