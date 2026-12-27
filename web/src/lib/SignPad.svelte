<script lang="ts">
  // Where one signs the card: by hand, with a pen that feels pressure, or typed in the fonts of this device.
  // On a phone held upright the sheet lies on its side, so that there is room to write; the whole screen is the sheet's,
  // and nothing behind it can scroll.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import Slider from './Slider.svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { allFonts, base64, canAsk, fontsHere, fontsMay, fromFile, isHere, isPiece, move, paint, PEN, place, resize, SHEET, SIZES, toPng, type Dot, type Font, type Piece, type Placed, type Spot, type Step } from './sign';
  let { signed, onsave, onclose }: { /** There is one already. */ signed: boolean; onsave: (png: string | null) => Promise<void>; onclose: () => void } = $props();
  let box = $state<HTMLDialogElement>(), can = $state<HTMLCanvasElement>();
  let mode = $state<'pen' | 'type'>('pen'), busy = $state(false), msg = $state('');
  let steps = $state.raw<Step[]>([]), font = $state('cursive');
  /** The typed piece in hand, -1: the next letter begins a new one. And how it was before each change, for 撤回. */
  let sel = $state(-1), past = $state.raw<{ steps: Step[]; sel: number }[]>([]);
  let fonts = $state<Font[]>([{ font: 'cursive', name: t('手写体') }]), every = $state(false), find = $state('');
  const upright = new MediaQuery('(orientation: portrait) and (max-width: 700px) and (pointer: coarse)');
  const side = $derived(upright.current && mode === 'pen');
  const all = $derived(steps.filter((s) => !isPiece(s) || s.text.trim()));
  const spots = $derived.by(() => { void fonts; return place(steps); });
  const held = $derived(sel >= 0 && isPiece(steps[sel]) ? (steps[sel] as Piece) : null), frameOn = $derived(mode === 'type' && held?.text.trim() ? spots[sel] : null);
  const text = $derived(held?.text ?? '');
  const shown = $derived.by(() => {
    const s = find.trim(), low = s.toLowerCase(), some = s ? fonts.filter((f) => `${f.name} ${f.font}`.toLowerCase().includes(low)) : fonts;
    return s && !some.some((f) => f.name.toLowerCase() === low) && isHere(s) ? [{ font: s, name: s }, ...some] : some;
  });

  const lastOf = <T,>(a: T[], f: (x: T) => boolean) => { let i = a.length - 1; while (i >= 0 && !f(a[i])) i--; return i; };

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
  // ---------- the typed pieces: dragged, and drawn larger or smaller ----------
  /** The piece whose words are being typed now: that is one change until something else is done. */
  let typed = -1;
  const note = () => { typed = -1; past = [...past.slice(-99), { steps, sel }]; };
  const swap = (i: number, p: Partial<Piece>) => { steps = steps.map((s, n) => (n === i && isPiece(s) ? { ...s, ...p } : s)); };
  /** From the first time one is moved, all stay where they are. */
  const fix = () => { const at = spots; steps = steps.map((s, i) => (isPiece(s) && !s.at ? { ...s, at: at[i]!.spot } : s)); };
  /** After the last one, as large as that; in the middle if there is no room left. */
  function next(): Spot | undefined {
    const done = spots.filter((p): p is Placed => !!p && p.w > 0), last = done[done.length - 1];
    if (!steps.some((s) => isPiece(s) && s.at) || !last) return undefined;
    return last.l + last.w < SHEET.w - 120 ? { ...last.spot, x: last.l + last.w + 6 } : { x: 80, y: SHEET.h - 60, size: 100 };
  }
  function write(v: string) {
    msg = '';
    if (held) { if (typed !== sel) { note(); typed = sel; } swap(sel, { text: v }); }
    else if (v) { note(); const at = next(); steps = [...steps, { text: v, font, ...(at ? { at } : {}) }]; sel = typed = steps.length - 1; }
  }
  function pick(f: string) { font = f; if (held && held.font !== f) { note(); swap(sel, { font: f }); } }
  let hands = new Map<number, [number, number]>(), grip: { p: Placed; from: [number, number]; far: number; size: boolean; moved: boolean } | null = null;
  const mid = (): [number, number] => { const h = [...hands.values()]; return [h.reduce((s, x) => s + x[0], 0) / h.length, h.reduce((s, x) => s + x[1], 0) / h.length]; };
  const apart = () => { const [a, b] = [...hands.values()]; return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0; };
  const grab = (size: boolean) => { const p = place(steps)[sel]; if (p) grip = { p, from: mid(), far: apart(), size, moved: grip?.moved ?? false }; };
  function take(e: PointerEvent, size = false) {
    if (busy || e.button || hands.size > 1) return;
    const [x, y] = at(e);
    if (!size && !hands.size) {
      // The topmost under the finger, which needs some room around thin letters.
      const near = (p: Placed | null) => !!p && x > p.l - 20 && x < p.l + p.w + 20 && y > p.t - 20 && y < p.t + p.h + 20, i = near(spots[sel] ?? null) ? sel : lastOf(spots, near);
      if (i < 0) return;
      if (i !== sel) typed = -1;
      sel = i; font = (steps[i] as Piece).font;
    }
    e.preventDefault(); e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId); hands.set(e.pointerId, [x, y]); grab(size);
  }
  function pull(e: PointerEvent) {
    if (!hands.has(e.pointerId) || !grip) return;
    hands.set(e.pointerId, at(e));
    const [x, y] = mid(), g = grip, dx = x - g.from[0], dy = y - g.from[1];
    if (!g.moved) { if (Math.hypot(dx, dy) < 4 && Math.abs(apart() - g.far) < 4) return; note(); fix(); g.moved = true; }
    const cx = g.p.l + g.p.w / 2, cy = g.p.t + g.p.h / 2;
    if (g.size) swap(sel, { at: resize(g.p, (g.p.spot.size * Math.hypot(x - cx, y - cy)) / Math.max(20, Math.hypot(g.from[0] - cx, g.from[1] - cy))) });
    else { const s = g.far ? resize(g.p, (g.p.spot.size * apart()) / g.far) : g.p.spot, k = s.size / g.p.spot.size; swap(sel, { at: move({ spot: s, l: cx - (g.p.w * k) / 2, t: cy - (g.p.h * k) / 2, w: g.p.w * k, h: g.p.h * k }, dx, dy) }); }
  }
  function drop(e: PointerEvent) { if (!hands.delete(e.pointerId)) return; if (hands.size && sel >= 0) grab(false); else { grip = null; hands.clear(); } }
  /** Sliding is one change, however long it takes. */
  let sliding = 0;
  function bigger(size: number) {
    const p = spots[sel];
    if (!p || Math.abs(size - p.spot.size) < 0.5) return;
    if (!sliding) { note(); fix(); }
    clearTimeout(sliding); sliding = window.setTimeout(() => (sliding = 0), 700);
    swap(sel, { at: resize(p, size) });
  }
  function nudge(e: KeyboardEvent) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], p = spots[sel];
    if (!d || !p) return;
    e.preventDefault(); if (!sliding) { note(); fix(); } clearTimeout(sliding); sliding = window.setTimeout(() => (sliding = 0), 700);
    const n = e.shiftKey ? 20 : 4; swap(sel, { at: move(p, d[0] * n, d[1] * n) });
  }

  function start(e: PointerEvent) {
    if (mode === 'type') { take(e); return; }
    // One pen only. A real pen wins over the palm that lies on the glass.
    if (busy || mode !== 'pen' || e.button || (now && !(e.pointerType === 'pen' && touch))) return;
    e.preventDefault(); msg = ''; id = e.pointerId; touch = e.pointerType !== 'pen'; can!.setPointerCapture(id);
    const [x, y] = at(e);
    last = { x, y, at: e.timeStamp, w: e.pointerType === 'pen' && e.pressure > 0 ? PEN * (0.25 + 1.6 * e.pressure ** 1.2) : PEN };
    now = [[x, y, last.w]]; frame ||= requestAnimationFrame(live);
  }
  let touch = false;
  function draw(e: PointerEvent) {
    if (mode === 'type') { pull(e); return; }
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
    if (mode === 'type') { drop(e); return; }
    if (!now || e.pointerId !== id) return;
    const dots = now;
    now = null; id = -1; note(); steps = [...steps, { dots }];
  }

  // ---------- what one can do ----------
  /** What is typed next begins a new piece. One that was left empty is gone. */
  function join() { if (held && !held.text.trim()) steps = steps.filter((_, i) => i !== sel); sel = -1; }
  function undo() {
    msg = '';
    if (now) { now = null; redraw(); return; }
    const p = past[past.length - 1];
    if (!p) return;
    typed = -1; past = past.slice(0, -1); steps = p.steps; sel = p.sel; grip = null; hands.clear(); clearTimeout(sliding); sliding = 0;
    if (sel >= 0 && isPiece(steps[sel])) font = (steps[sel] as Piece).font;
  }
  function clear() { if (all.length) note(); steps = []; sel = -1; now = null; msg = ''; }
  function go(m: 'pen' | 'type') { if (m === mode) return; join(); mode = m; msg = ''; if (m === 'type') { sel = lastOf(steps, isPiece); if (sel >= 0) font = (steps[sel] as Piece).font; } }
  let asking = $state(false);
  async function more() {
    if (asking) return;
    asking = true; msg = '';
    // The browser asks up at the address, away from where one is looking.
    const slow = setTimeout(() => (msg = t('浏览器在地址栏旁边问你，点允许')), 1500);
    let f: Font[] = [];
    try { f = await allFonts(); } catch {} finally { clearTimeout(slow); asking = false; }
    if (f.length) { msg = ''; fonts = [...fonts.filter((x) => x.font.startsWith('drip-file-')), ...f]; every = true; return; }
    msg = (await fontsMay()) === 'granted' ? t('浏览器允许了，但给的是空的。直接填字体名字，或者选字体文件') : t('浏览器没放行。点地址栏左边的图标，把字体权限改成允许，刷新再试。也可以直接填名字，或者选字体文件');
  }
  async function file(e: Event & { currentTarget: HTMLInputElement }) {
    const f = e.currentTarget.files?.[0]; e.currentTarget.value = '';
    if (!f) return;
    try { const x = await fromFile(f); fonts = [x, ...fonts.filter((y) => y.font !== x.font)]; find = ''; msg = ''; pick(x.font); } catch { msg = t('这个文件不是能用的字体'); }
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
  function key(e: KeyboardEvent) { if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' ) { e.preventDefault(); undo(); } }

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
      <span class="tools"><button disabled={!past.length} onclick={undo}>{t('撤回')}</button><button disabled={!all.length} onclick={clear}>{t('重写')}</button><button disabled={!all.length} onclick={download}>{t('存 PNG')}</button></span>
    </div>
    <div class="room"><div class="sheet">
      <canvas bind:this={can} class={mode} aria-label={t('签名的地方')} onpointerdown={start} onpointermove={draw} onpointerup={lift} onpointercancel={lift}></canvas>
      {#if frameOn}<div class="hold" style:left="{(frameOn.l / SHEET.w) * 100}%" style:top="{(frameOn.t / SHEET.h) * 100}%" style:width="{(frameOn.w / SHEET.w) * 100}%" style:height="{(frameOn.h / SHEET.h) * 100}%"><button aria-label={t('拖着改大小，方向键挪位置')} onpointerdown={(e) => take(e, true)} onpointermove={pull} onpointerup={drop} onpointercancel={drop} onkeydown={nudge}></button></div>{/if}
      <i></i>{#if !all.length && mode === 'pen'}<span class="hint">{side ? t('把手机横过来写') : t('用手指、鼠标或手写笔写')}</span>{/if}
    </div></div>
    {#if mode === 'type'}
      <div class="words">
        <div class="type"><input value={text} oninput={(e) => write(e.currentTarget.value)} maxlength="24" placeholder={t('输入文字')} aria-label={t('输入文字')} autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" /><button disabled={!text.trim()} onclick={join}>{t('再接一段')}</button></div>
        {#if frameOn}<div class="size"><span class="footnote">{t('大小')}</span><Slider label={t('大小')} min={SIZES.min} max={SIZES.max} bind:value={() => Math.round(frameOn!.spot.size), bigger} /></div>
        <p class="footnote tip">{t('在上面拖字能挪位置，拖角上的圆点或两指捏合改大小。')}</p>{/if}
        <input class="find" bind:value={find} placeholder={every ? t('找字体，一共 {0} 种', fonts.length) : t('填字体名字，装了就能用')} aria-label={t('找字体')} autocomplete="off" spellcheck="false" />
        <div class="fonts" role="radiogroup" aria-label={t('字体')}>
          {#each shown.slice(0, 80) as f (f.font)}<button role="radio" aria-checked={font === f.font} title={f.font} onclick={() => pick(f.font)}><span style:font-family={f.font === 'cursive' ? 'cursive' : `"${f.font.replace(/["\\]/g, '')}", cursive`}>{text.trim() || f.name}</span><small>{f.name}</small></button>{/each}
        </div>
        <div class="ways">{#if canAsk && !every}<button class="link" disabled={asking} onclick={more}>{asking ? t('在等浏览器…') : t('用这台电脑上的所有字体')}</button>{/if}<label class="link">{t('选字体文件')}<input type="file" accept=".ttf,.otf,.woff,.woff2" onchange={file} /></label></div>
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
  .ways { display: flex; flex-wrap: wrap; gap: 0 20px; } .link { display: inline-flex; align-items: center; min-height: 40px; color: var(--blue); font-size: 15px; cursor: pointer; } .link input { position: absolute; width: 1px; height: 1px; opacity: 0; }
  .end p { flex: 1; min-width: 0; margin: 0; } .end .btn { flex: none; width: auto; min-height: 46px; margin: 0; padding: 0 20px; } .soft { background: var(--fill); } .red, .bad { color: var(--red); }

  /* The site draws its own pointer, and this window lies over it. The real one is more exact to write with anyway. */
  :global(html.ipad-pointer) dialog, :global(html.ipad-pointer) dialog :global(*) { cursor: auto !important; }
  :global(html.ipad-pointer) dialog canvas.pen { cursor: crosshair !important; } canvas.type, :global(html.ipad-pointer) dialog canvas.type { cursor: move !important; }
  .hold { position: absolute; z-index: 2; box-sizing: content-box; margin: -7px; padding: 6px; border: 1px dashed #007aff; border-radius: 6px; pointer-events: none; }
  .hold button { position: absolute; right: -22px; bottom: -22px; width: 44px; height: 44px; pointer-events: auto; touch-action: none; } :global(html.ipad-pointer) dialog .hold button, .hold button { cursor: nwse-resize !important; }
  .hold button::after { content: ''; position: absolute; inset: 15px; border-radius: 50%; background: #007aff; box-shadow: 0 0 0 2px #fff, 0 1px 4px rgba(0, 0, 0, 0.4); }
  .size { display: flex; align-items: center; gap: 12px; } .size span { flex: none; } .tip { margin: -4px 0 0; }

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
