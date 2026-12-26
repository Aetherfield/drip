<script lang="ts">
  // The card on the 雨额 page. It leans away from the pointer and turns over when pressed.
  // The outer box never moves, and whether the pointer is on the card is worked out from that box alone. Were the leaning
  // card itself asked, its edge would slip from under the pointer, come back, and slip again: that is what flickers.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import CardFace from './CardFace.svelte';
  import { reduced } from './motion';
  import { frameOf, isLines, line, unpack } from './sign';
  import { GRAIN, type Tier } from './card';
  import { skin, type Face } from './cover';
  let { tier, face = null, name, number, since, inviter = null, cvv, sign = null, wrote = false, onsign, onreplay, turned = $bindable(false), el = $bindable() }: {
    tier: Tier; face?: Face | null; name: string; /** Twelve digits. */ number: string; since: string; inviter?: string | null;
    /** Asks the server. `fresh`: a new one, the old is void. */ cvv: (fresh: boolean) => Promise<string>; /** Their signature, and whether they wrote it just now. */ sign?: string | null; wrote?: boolean; onsign?: () => void; onreplay?: () => void; turned?: boolean; el?: HTMLElement;
  } = $props();

  const ink = $derived(sign && isLines(sign) ? unpack(sign) : null);
  const LEAN = 9, SHOWN = 10_000;
  let want = { x: 0.5, y: 0.5, on: 0 }, is = { ...want }, frame = 0, down: { x: number; y: number; far: boolean } | null = null;
  function draw() {
    frame = 0;
    if (!el) return;
    for (const k of ['x', 'y', 'on'] as const) is[k] += (want[k] - is[k]) * 0.16;
    const s = el.style;
    s.setProperty('--rx', `${((0.5 - is.y) * -2 * LEAN * is.on * 0.8).toFixed(3)}deg`); s.setProperty('--ry', `${((0.5 - is.x) * 2 * LEAN * is.on).toFixed(3)}deg`);
    s.setProperty('--mx', `${(is.x * 100).toFixed(2)}%`); s.setProperty('--my', `${(is.y * 100).toFixed(2)}%`); s.setProperty('--on', is.on.toFixed(3));
    if (Math.abs(want.x - is.x) + Math.abs(want.y - is.y) + Math.abs(want.on - is.on) > 0.002) frame = requestAnimationFrame(draw);
  }
  function aim(x: number, y: number, on: number) { if (reduced()) return; want = { x, y, on }; frame ||= requestAnimationFrame(draw); }
  function move(e: PointerEvent) {
    if (!el) return;
    const b = el.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) down.far = true;
    const inside = x >= 0 && x <= 1 && y >= 0 && y <= 1;
    if (inside && (e.pointerType === 'mouse' || down)) aim(x, y, 1); else if (want.on) aim(want.x, want.y, 0);
  }
  const rest = () => { down = null; aim(want.x, want.y, 0); };
  function press(e: MouseEvent) {
    const far = down?.far; down = null;
    // The path, not the target: the digits pressed may be gone from the page by now.
    if (!far && !e.composedPath().some((x) => x instanceof HTMLButtonElement)) turn();
  }
  function turn() { turned = !turned; hide(); }

  let code = $state(''), busy = $state(false), wrong = $state(false), copied = $state(false), round = $state(0), timer: ReturnType<typeof setTimeout> | undefined;
  function hide() { clearTimeout(timer); code = ''; }
  async function show(fresh: boolean) {
    if (busy) return;
    if (code && !fresh) return hide();
    busy = true; wrong = false;
    try { const c = await cvv(fresh); if (turned && document.visibilityState === 'visible') { code = c; round++; clearTimeout(timer); timer = setTimeout(hide, SHOWN); } }
    catch { wrong = true; } finally { busy = false; }
  }
  async function copy() { try { await navigator.clipboard.writeText(number); copied = true; setTimeout(() => (copied = false), 1400); } catch {} }
  onMount(() => {
    const away = () => { if (document.visibilityState !== 'visible') hide(); };
    addEventListener('pointermove', move, { passive: true }); addEventListener('blur', hide); document.addEventListener('visibilitychange', away); document.documentElement.addEventListener('pointerleave', rest);
    return () => { removeEventListener('pointermove', move); removeEventListener('blur', hide); document.removeEventListener('visibilitychange', away); document.documentElement.removeEventListener('pointerleave', rest); cancelAnimationFrame(frame); clearTimeout(timer); };
  });
</script>

<div class="box" role="presentation" bind:this={el} onpointerdown={(e) => { down = { x: e.clientX, y: e.clientY, far: false }; move(e); }} onpointerup={(e) => { if (e.pointerType !== 'mouse') aim(want.x, want.y, 0); }} onpointercancel={rest} onclick={press}>
  <button class="turn" onclick={turn}>{turned ? t('翻到正面') : t('翻到背面')}</button>
  <div class="lean"><div class={['flip', { turned }]}>
    <div class="side" inert={turned}><CardFace {tier} {face} {name} {number} {copied} oncopy={copy} /></div>
    <div class="side back {skin(tier, face)}" inert={!turned} style:--grain={GRAIN}>
      <i class="grain"></i><i class="band"></i>
      <span class="dent" aria-hidden="true">{#each number.match(/.{1,4}/g) ?? [] as f, i (i)}<span>{f}</span>{/each}</span>
      <div class="in">
        <div class="strip">
          <button class="sign" onclick={onsign} aria-label={sign ? t('换个签名') : t('在卡背面签名')}>
            {#if ink}<svg viewBox={frameOf(ink)} aria-hidden="true">{#each ink as k, i (i)}<path d={line(k)} />{/each}</svg>{:else if sign}{#key sign}<img src={sign} alt="" class={{ wrote }} draggable="false" />{/key}{:else}<span>{t('点这里签名')}</span>{/if}
          </button>
          <span class="pay"><button class="cvv" onclick={() => show(false)} aria-label={code ? t('隐藏 CVV') : t('显示 CVV')}><span class="cap">CVV</span>{#key code}<span class={['secret', { open: !!code, busy }]}>{code || '••••••'}</span>{/key}{#if code}{#key round}<i class="left" style:animation-duration="{SHOWN}ms"></i>{/key}{/if}</button>
          <button class={['new', { busy }]} onclick={() => show(true)} aria-label={t('换一个 CVV')}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.500A8 8 0 1 0 18 17.300" /><path d="M20.500 5.500v6h-6" /></svg></button></span>
        </div>
        <span class="tip">{wrong ? t('没连上，再点一下') : t('CVV 别给别人看')}</span>
        <div class="foot"><button onclick={() => onreplay?.()} aria-label={t('再看一次发卡')}>MEMBER SINCE {since}</button>{#if inviter}<span>{t('由 @{0} 邀请', inviter)}</span>{/if}</div>
      </div>
      <i class="light"></i>
    </div>
  </div></div>
</div>

<style>
  .box { position: relative; width: 100%; max-width: 420px; aspect-ratio: 1.586; border-radius: var(--r-bank); perspective: 1100px; cursor: pointer; touch-action: pan-y; }
  .lean, .flip { position: absolute; inset: 0; border-radius: inherit; transform-style: preserve-3d; pointer-events: none; }
  .lean { transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); }
  .flip { transition: transform 0.75s cubic-bezier(0.3, 1.2, 0.4, 1); }
  .flip.turned { transform: rotateY(180deg); }
  /* Off the middle plane, or a press while it leans may land on what lies in that plane and not on the button. */
  .side { position: absolute; inset: 0; border-radius: inherit; transform: translateZ(1px); pointer-events: auto; -webkit-backface-visibility: hidden; backface-visibility: hidden; box-shadow: 0 16px 38px light-dark(rgba(20, 50, 100, 0.26), rgba(0, 0, 0, 0.45)); }
  .back::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.26), inset 0 0 0 1px rgba(255, 255, 255, 0.12), inset 0 -1.500px 1px rgba(0, 0, 0, 0.32); }
  .side[inert] { pointer-events: none; }
  .turn { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .box:has(.turn:focus-visible) { outline: 3px solid var(--blue); outline-offset: 4px; }

  .back { transform: rotateY(180deg) translateZ(1px); overflow: hidden; container-type: inline-size; color: #fff; }
  .back.drip { background: linear-gradient(202deg, #1d70dc, #0f51ba 46%, #093890); }
  .back.pro { background: linear-gradient(202deg, #4d555e, #3a4148 48%, #282d32); }
  .back.pro.wine { background: linear-gradient(202deg, #732538, #571a28 48%, #3a0f1a); } .back.pro.pine { background: linear-gradient(202deg, #245c4a, #174234 48%, #0c2920); }
  .back.max { background: linear-gradient(225deg, #1b1d22, #0d0e11 55%, #16181d); }
  .grain { position: absolute; inset: 0; background: var(--grain); opacity: 0.09; pointer-events: none; }
  .band { position: absolute; left: 0; right: 0; top: 6.500cqw; height: 12cqw; background: linear-gradient(#111216, #050507 30%, #0a0b0d); }
  .in { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end; padding: 0 5.500cqw 2.400cqw; }
  .cap { font-size: max(11px, 2.900cqw); line-height: 1.3; font-weight: 500; opacity: 0.78; }
  /* Where one signs a card, with the CVV at its end. */
  .back.max .strip, .back.pro .strip { background: repeating-linear-gradient(135deg, #c9cdd3 0 2px, #bfc4cb 2px 4px); }
  .strip { position: absolute; left: 5.500cqw; right: 5.500cqw; top: 20.500cqw; display: grid; grid-template-columns: 1fr 1fr; height: 11.500cqw; border-radius: 4px; overflow: hidden; color: #1b2430; background: repeating-linear-gradient(135deg, #e9edf2 0 2px, #dde3ea 2px 4px); }
  .sign { position: relative; min-width: 0; padding: 0 2cqw; color: #16213a; }
  .sign svg { position: absolute; left: 1.500cqw; top: 0.6cqw; width: calc(100% - 3cqw); height: calc(100% - 1.200cqw); }
  .sign path { fill: none; stroke: currentColor; stroke-width: 1.700px; stroke-linecap: round; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
  .sign img { position: absolute; left: 1.500cqw; top: 0.8cqw; width: calc(100% - 3cqw); height: calc(100% - 1.600cqw); object-fit: contain; }
  /* Just written: it comes from the left, as a pen would. */
  .sign img.wrote { animation: write 0.9s 0.25s ease-in-out backwards; }
  @keyframes write { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0); } }
  .sign span { font-size: 12px; opacity: 0.62; }
  .pay { display: flex; justify-content: flex-end; min-width: 0; }
  /* The raised number of the front, seen from behind. */
  .dent { position: absolute; left: 6.200cqw; right: 6.200cqw; top: 33.500cqw; height: 11cqw; display: flex; align-items: center; gap: 3.800cqw; font: 400 8.800cqw/1 var(--bank); letter-spacing: 0.06em; white-space: nowrap; transform: scaleX(-1); pointer-events: none; color: var(--pit, rgba(4, 28, 84, 0.34)); text-shadow: 0.1cqw -0.18cqw 0.1cqw rgba(0, 0, 0, 0.5), -0.12cqw 0.24cqw 0.05cqw rgba(255, 255, 255, 0.3); }
  .back.pro .dent { --pit: rgba(0, 0, 0, 0.24); } .back.max .dent { --pit: rgba(0, 0, 0, 0.45); text-shadow: 0.1cqw -0.18cqw 0.1cqw #000, -0.13cqw 0.26cqw 0.05cqw rgba(255, 255, 255, 0.38); }
  .cvv { position: relative; flex: none; display: flex; align-items: center; gap: 7px; padding: 0 4px 0 8px; overflow: hidden; }
  .secret { min-width: 3.700em; text-align: left; font: italic 400 19px/1 var(--bank); letter-spacing: 0.06em; }
  .cvv .cap { font-style: italic; font-size: 11px; }
  .secret.open { animation: in 0.28s cubic-bezier(0.2, 1.4, 0.4, 1); }
  .secret.busy { opacity: 0.5; }
  @keyframes in { from { opacity: 0; transform: translateY(6px); } }
  /* How long it still shows. */
  .left { position: absolute; left: 0; right: 0; bottom: 0; height: 2.500px; background: currentColor; transform-origin: left; animation: left linear forwards; }
  @keyframes left { to { transform: scaleX(0); } }
  .new { flex: none; display: grid; place-items: center; width: 40px; margin-right: 2px; color: #4a5563; }
  .new svg { width: 15px; height: 15px; }
  .new.busy svg { animation: turn 0.7s linear infinite; }
  .cvv:active, .new:active, .sign:active { background: rgba(0, 0, 0, 0.1); }
  .tip { font-size: 11px; line-height: 1.3; opacity: 0.6; text-align: right; }
  .foot { display: flex; justify-content: space-between; gap: 12px; align-items: center; min-height: 28px; font: 400 max(11px, 2.900cqw)/1.3 var(--bank); letter-spacing: 0.05em; }
  .foot button { min-height: 28px; }
  .foot > * { opacity: 0.85; }
  .back .light { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(circle at var(--mx, 50%) var(--my, 50%), rgba(255, 255, 255, 0.16), transparent 46%); opacity: var(--on, 0); }
  @media (prefers-reduced-motion: reduce) { .left, .sign img.wrote { animation: none !important; } }
</style>
