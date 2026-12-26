<script lang="ts">
  // The card on the 雨额 page. It leans away from the pointer and turns over when pressed.
  // The outer box never moves, and whether the pointer is on the card is worked out from that box alone. Were the leaning
  // card itself asked, its edge would slip from under the pointer, come back, and slip again: that is what flickers.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import CardFace from './CardFace.svelte';
  import { reduced } from './motion';
  import type { Tier } from './card';
  let { tier, name, number, balance, since, inviter = null, cvv, onreplay, turned = $bindable(false), el = $bindable() }: {
    tier: Tier; name: string; /** Twelve digits. */ number: string; balance: string; since: string; inviter?: string | null;
    /** Asks the server. `fresh`: a new one, the old is void. */ cvv: (fresh: boolean) => Promise<string>; onreplay?: () => void; turned?: boolean; el?: HTMLElement;
  } = $props();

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
  const four = $derived(number.replace(/(.{4})(?=.)/g, '$1 '));
  onMount(() => {
    const away = () => { if (document.visibilityState !== 'visible') hide(); };
    addEventListener('pointermove', move, { passive: true }); addEventListener('blur', hide); document.addEventListener('visibilitychange', away); document.documentElement.addEventListener('pointerleave', rest);
    return () => { removeEventListener('pointermove', move); removeEventListener('blur', hide); document.removeEventListener('visibilitychange', away); document.documentElement.removeEventListener('pointerleave', rest); cancelAnimationFrame(frame); clearTimeout(timer); };
  });
</script>

<div class="box" role="presentation" bind:this={el} onpointerdown={(e) => { down = { x: e.clientX, y: e.clientY, far: false }; move(e); }} onpointerup={(e) => { if (e.pointerType !== 'mouse') aim(want.x, want.y, 0); }} onpointercancel={rest} onclick={press}>
  <button class="turn" onclick={turn}>{turned ? t('翻到正面') : t('翻到背面')}</button>
  <div class="lean"><div class={['flip', { turned }]}>
    <div class="side" inert={turned}><CardFace {tier} {name} {balance} last4={number.slice(-4)} /></div>
    <div class="side back {tier}" inert={!turned}>
      <i class="band"></i>
      <div class="in">
        <button class="no" onclick={copy} aria-label={t('复制卡号')}><span class="cap">{copied ? t('复制好了') : t('卡号，点一下复制')}</span><span class="digits">{four}</span></button>
        <div class="line">
          <button class="cvv" onclick={() => show(false)} aria-label={code ? t('隐藏 CVV') : t('显示 CVV')}><span class="cap">CVV</span>{#key code}<span class={['secret', { open: !!code, busy }]}>{code || '••••••'}</span>{/key}{#if code}{#key round}<i class="left" style:animation-duration="{SHOWN}ms"></i>{/key}{/if}</button>
          <button class={['new', { busy }]} onclick={() => show(true)} aria-label={t('换一个 CVV')}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11.500A8 8 0 1 0 18 17.300" /><path d="M20.500 5.500v6h-6" /></svg></button>
          <span class="tip">{wrong ? t('没连上，再点一下') : t('CVV 别给别人看')}</span>
        </div>
        <div class="foot"><button onclick={() => onreplay?.()}>{t('{0} 加入', since)}</button>{#if inviter}<span>{t('由 @{0} 邀请', inviter)}</span>{/if}</div>
      </div>
      <i class="light"></i>
    </div>
  </div></div>
</div>

<style>
  .box { position: relative; width: 100%; max-width: 420px; aspect-ratio: 1.586; border-radius: 24px; perspective: 1100px; cursor: pointer; touch-action: pan-y; }
  .lean, .flip { position: absolute; inset: 0; border-radius: inherit; transform-style: preserve-3d; pointer-events: none; }
  .lean { transform: rotateX(var(--rx, 0deg)) rotateY(var(--ry, 0deg)); }
  .flip { transition: transform 0.75s cubic-bezier(0.3, 1.2, 0.4, 1); }
  .flip.turned { transform: rotateY(180deg); }
  /* Off the middle plane, or a press while it leans may land on what lies in that plane and not on the button. */
  .side { position: absolute; inset: 0; border-radius: inherit; transform: translateZ(1px); pointer-events: auto; -webkit-backface-visibility: hidden; backface-visibility: hidden; box-shadow: 0 16px 38px light-dark(rgba(20, 50, 100, 0.26), rgba(0, 0, 0, 0.45)); }
  .side::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.4), inset 0 0 0 0.75px rgba(255, 255, 255, 0.16); }
  .side[inert] { pointer-events: none; }
  .turn { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .box:has(.turn:focus-visible) { outline: 3px solid var(--blue); outline-offset: 4px; }

  .back { transform: rotateY(180deg) translateZ(1px); overflow: hidden; container-type: inline-size; color: #fff; }
  .back.drip { background: linear-gradient(195deg, #2f98f5, #0a58d0); }
  .back.pro { background: linear-gradient(255deg, #343a42, #505963 50%, #2f353c); }
  .back.max { background: #07090d; }
  .band { position: absolute; left: 0; right: 0; top: 8.500cqw; height: 9.500cqw; background: rgba(0, 0, 0, 0.55); }
  .back.max .band { background: linear-gradient(90deg, #141a24, #202938 50%, #141a24); }
  .in { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: flex-end; gap: 2.400cqw; padding: 0 5.500cqw 3.600cqw; }
  .cap { font-size: max(11px, 2.900cqw); line-height: 1.3; font-weight: 500; opacity: 0.78; }
  .no { display: flex; flex-direction: column; align-items: flex-start; text-align: left; }
  .digits { font-size: 7.400cqw; line-height: 1.2; font-weight: 600; letter-spacing: 0.05em; font-variant-numeric: tabular-nums; }
  .line { display: flex; align-items: center; gap: 2cqw; }
  .cvv { position: relative; display: flex; align-items: center; gap: 2.600cqw; height: 40px; padding: 0 3.500cqw; border-radius: 12px; overflow: hidden; background: rgba(255, 255, 255, 0.17); }
  .secret { min-width: 5.400em; text-align: left; font-size: 18px; font-weight: 600; letter-spacing: 0.1em; font-variant-numeric: tabular-nums; }
  .secret.open { animation: in 0.28s cubic-bezier(0.2, 1.4, 0.4, 1); }
  .secret.busy { opacity: 0.5; }
  @keyframes in { from { opacity: 0; transform: translateY(6px); } }
  /* How long it still shows. */
  .left { position: absolute; left: 0; right: 0; bottom: 0; height: 2.500px; background: rgba(255, 255, 255, 0.85); transform-origin: left; animation: left linear forwards; }
  @keyframes left { to { transform: scaleX(0); } }
  .new { flex: none; display: grid; place-items: center; width: 40px; height: 40px; border-radius: 12px; background: rgba(255, 255, 255, 0.17); }
  .new.busy svg { animation: turn 0.7s linear infinite; }
  .cvv:active, .new:active { background: rgba(255, 255, 255, 0.3); }
  .tip { min-width: 0; font-size: max(11px, 2.900cqw); line-height: 1.3; opacity: 0.78; }
  .foot { display: flex; justify-content: space-between; gap: 12px; min-height: 28px; align-items: center; font-size: max(11px, 3cqw); font-weight: 500; }
  .foot button { min-height: 28px; }
  .foot > * { opacity: 0.85; }
  .back .light { position: absolute; inset: 0; pointer-events: none; background: radial-gradient(circle at calc(100% - var(--mx, 50%)) var(--my, 50%), rgba(255, 255, 255, 0.16), transparent 46%); opacity: var(--on, 0); }
  @media (prefers-reduced-motion: reduce) { .left { animation: none !important; } }
</style>
