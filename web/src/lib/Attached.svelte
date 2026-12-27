<script lang="ts">
  // 附带网页, drawn: a second window beside the 红包 where there is room, a sheet from the bottom where there is not. Put away it
  // goes on running, in a strip or a small button, until it is closed. The frame itself never moves in the document: that would
  // load it anew. How it behaves was learned from lafish's site (docs/attached-page-design.md in LeUKi/hb).
  import { flushSync, onMount, untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import Icon from './Icon.svelte';
  import { loginUrl } from './api';
  import { framed, said, yes } from './frame';
  import { t } from './i18n.svelte';
  import { dur, reduced } from './motion';
  import { answer, flip, hostOf, keep, kept, noted, page, WIDE, wire } from './page.svelte';
  import { loop, rubber, SETTLE, Spring, FOLLOW, LIGHT } from './spring';
  import { go, theme } from './state.svelte';

  const q = matchMedia(WIDE), BAR = 66;
  let wide = $state(q.matches), W = $state(innerWidth), H = $state(innerHeight), safe = $state(0);
  const h = $derived(page.held), here = $derived(page.here), host = $derived(h ? hostOf(h) : ''), from = $derived(!h ? '' : h.html ? t('@{0} 写的判定器', h.by) : t('来自 @{0} 的红包', h.by));
  let known = $state(0); // a site was agreed to
  const okay = $derived.by(() => { known; return !!h && (!h.url || said(`open.${new URL(h.url).origin}`)); });
  let busy = $state(false), turn = $state(0), frame = $state<HTMLIFrameElement>(), doc = $state('');
  const look = $derived(!h ? 'none' : page.full && here ? 'full' : wide ? (here && page.open ? 'side' : page.loaded ? 'dock' : 'none') : here ? 'sheet' : page.loaded ? 'bubble' : 'none');
  const drawn = $derived(look === 'side' || look === 'full' || look === 'sheet');

  // ---------- beside ----------
  const GAP = 16, MIN = 380, LEAST = 360, USUAL = 460;
  let pick = $state(kept().w ?? USUAL), over = $state(0), dragging = $state(false);
  const total = $derived(Math.min(W - 40, 1680)), x0 = $derived((W - total) / 2), most = $derived(total - GAP - LEAST);
  const main = $derived(Math.max(MIN, Math.min(most, pick)) + Math.min(84, over * 0.35)), armed = $derived(over > 96);
  $effect(() => {
    const d = document.documentElement, on = look === 'side' || (look === 'full' && wide);
    d.toggleAttribute('data-side', on); d.toggleAttribute('data-dock', look === 'dock'); d.toggleAttribute('data-peek', look === 'sheet');
    d.style.setProperty('--side-x', `${x0}px`); d.style.setProperty('--side-m', `${main}px`);
    return () => { for (const k of ['data-side', 'data-dock', 'data-peek']) d.removeAttribute(k); };
  });
  /** The two windows go to their places together. */
  function move(f: () => void) {
    if (wide && here && document.startViewTransition && !reduced() && document.visibilityState === 'visible') document.startViewTransition(() => flushSync(f)).ready.catch(() => {});
    else f();
  }
  const show = (open: boolean) => { if (!h || open === page.open) return; noted(h.code, open); move(() => { page.open = open; page.full = false; over = 0; }); };
  flip.to = show;
  const close = () => { if (h) noted(h.code, false); page.ask?.done(false); move(() => { page.open = page.loaded = page.full = false; }); };
  const back = () => { if (!h) return; if (!here) { page.open = true; go(`/r/${h.code}`); } else show(true); };
  const accept = () => { yes(`open.${new URL(h!.url!).origin}`); known++; };
  // Nobody over there hears of anybody before this.
  $effect(() => { if (h && page.open && okay && !page.loaded) untrack(() => { busy = true; if (h!.html) doc = framed(h!.html, dark()); page.loaded = true; }); });
  const dark = () => (theme.value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme.value === 'dark');
  const reload = () => { busy = true; if (h?.html) doc = framed(h.html, dark()); turn++; };

  // Opened by itself: where the sender wants that, or where it was left open. Not if it was put away before.
  let begun = '';
  $effect(() => {
    if (!h || !here) { if (!here) begun = ''; return; }
    if (begun === h.code) return;
    begun = h.code;
    untrack(() => {
      const k = kept();
      if (page.loaded || k.shut.includes(h.code) || !(h.auto || (wide && k.open.includes(h.code)))) return;
      const code = h.code; setTimeout(() => { if (page.held?.code === code && page.here && !page.open) move(() => (page.open = true)); }, 420);
    });
  });

  let hold: { id: number; x: number; from: number } | null = null;
  function grab(e: PointerEvent) { if (e.button) return; (e.currentTarget as Element).setPointerCapture(e.pointerId); hold = { id: e.pointerId, x: e.clientX, from: Math.max(MIN, Math.min(most, pick)) }; dragging = true; }
  function pull(e: PointerEvent) { if (hold?.id !== e.pointerId) return; const to = hold.from + e.clientX - hold.x; pick = Math.max(MIN, Math.min(most, to)); over = Math.max(0, to - most); }
  function drop(e: PointerEvent) {
    if (hold?.id !== e.pointerId) return;
    const out = armed && e.type === 'pointerup', was = hold.from; hold = null; dragging = false;
    if (out) { pick = was; show(false); } else { over = 0; keep({ w: Math.round(pick) }); }
  }
  const nudge = (e: KeyboardEvent) => { const by = { ArrowLeft: -24, ArrowRight: 24 }[e.key]; if (!by) return; e.preventDefault(); pick = Math.max(MIN, Math.min(most, Math.min(most, pick) + by)); keep({ w: pick }); };
  const narrow = $derived(main > most - 4);
  const resize = () => { pick = narrow ? USUAL : most; keep({ w: Math.round(pick) }); };

  // ---------- the whole screen ----------
  const can = document.fullscreenEnabled;
  async function fill() {
    if (page.full) { page.full = false; return; }
    page.full = true;
    if (can) await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }
  $effect(() => { if (!page.full && document.fullscreenElement) document.exitFullscreen().catch(() => {}); });

  // ---------- from below ----------
  let sheet = $state<HTMLElement>(), typing = $state(false), y = $state(0);
  const top = $derived(safe + 36), tall = $derived(H - top), low = $derived(Math.max(0, tall - BAR));
  const s = new Spring(untrack(() => H)), run = loop((dt) => { s.step(dt); y = s.x; return !s.still; });
  let drag: { id: number; y: number; from: number; moved: boolean; last: number; at: number; v: number } | null = null, came = false, touched = false;
  const rest = $derived(look !== 'sheet' ? tall + 40 : typing && !page.open ? tall + 40 : page.open ? 0 : low);
  $effect(() => { const to = rest; if (drag) return; if (reduced()) { s.jump(to); y = to; } else s.aim(to, page.open ? LIGHT : SETTLE); run.wake(); });
  // Once in, it lifts itself twice, as if somebody had pulled a little.
  $effect(() => {
    if (look !== 'sheet') { came = false; return; }
    if (came || page.open || reduced()) return;
    came = true; const hs = [1100, 1330, 1700, 1930].map((ms, i) => setTimeout(() => { if (!touched && !page.open && !drag && !typing) { s.aim(i % 2 ? low : low - 14, SETTLE); run.wake(); } }, ms));
    return () => hs.forEach(clearTimeout);
  });
  function down(e: PointerEvent) { if (look !== 'sheet' || e.button || (e.target as Element).closest('.does')) return; (e.currentTarget as Element).setPointerCapture(e.pointerId); touched = true; drag = { id: e.pointerId, y: e.clientY, from: y, moved: false, last: e.clientY, at: e.timeStamp, v: 0 }; }
  function slide(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const by = e.clientY - drag.y;
    if (!drag.moved && Math.abs(by) < 6) return;
    drag.moved = true; dragging = true; const ms = e.timeStamp - drag.at; if (ms > 0) drag.v = drag.v * 0.4 + ((e.clientY - drag.last) / ms) * 0.6; drag.last = e.clientY; drag.at = e.timeStamp;
    const to = drag.from + by; s.aim(to < 0 ? rubber(to, 40) : to > low ? low + rubber(to - low, 30) : to, FOLLOW); run.wake();
  }
  function let_(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return;
    const { moved, v } = drag; drag = null; dragging = false;
    const open = e.type === 'pointercancel' ? page.open : !moved ? !page.open : Math.abs(v) > 0.45 ? v < 0 : s.x < low / 2;
    if (open === page.open) { s.aim(rest, SETTLE); run.wake(); } else show(open);
  }

  onMount(() => {
    const size = () => { W = innerWidth; H = innerHeight; safe = probe?.offsetHeight ?? 0; }, turned = () => { wide = q.matches; page.full = false; }, left = () => { if (!document.fullscreenElement) page.full = false; size(); };
    const hear = (e: MessageEvent) => { if (!frame || !page.held || e.source !== frame.contentWindow || (page.held.url && e.origin !== new URL(page.held.url).origin) || !e.data || typeof e.data !== 'object') return; if (typeof e.data.call === 'string' && Array.isArray(e.data.args)) answer(e.data); };
    // On a phone the bar would stand on the keyboard, in the way of what is being typed.
    // Later: it is also told while something that had the focus is being taken away, when nothing may change.
    const focus = () => queueMicrotask(() => { const a = document.activeElement; typing = !!a?.matches('input:not([type=checkbox], [type=range]), textarea') && matchMedia('(pointer: coarse)').matches; });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && page.full && !document.fullscreenElement) page.full = false; };
    wire.tell = (m) => frame?.contentWindow?.postMessage(m, page.held?.url ? new URL(page.held.url).origin : '*');
    size(); addEventListener('resize', size); q.addEventListener('change', turned); addEventListener('message', hear); document.addEventListener('fullscreenchange', left); document.addEventListener('focusin', focus); document.addEventListener('focusout', focus); addEventListener('keydown', key);
    return () => { run.stop(); wire.tell = () => {}; removeEventListener('resize', size); q.removeEventListener('change', turned); removeEventListener('message', hear); document.removeEventListener('fullscreenchange', left); document.removeEventListener('focusin', focus); document.removeEventListener('focusout', focus); removeEventListener('keydown', key); };
  });
  let probe = $state<HTMLElement>();
  const ALLOW = 'fullscreen; clipboard-write; autoplay; encrypted-media; picture-in-picture; web-share; screen-wake-lock; gamepad; accelerometer; gyroscope; magnetometer';
</script>

<i class="probe" bind:this={probe} aria-hidden="true"></i>
{#if h}
  {#if look === 'sheet'}<button class="shade" aria-label={t('收起附带网页')} tabindex="-1" style="opacity: {Math.max(0, Math.min(1, 1 - y / (low || 1)))}; pointer-events: {page.open ? 'auto' : 'none'}" onclick={() => show(false)}></button>{/if}
  <section class={['win', look, { drag: dragging }]} bind:this={sheet} aria-label={t('附带网页')} inert={!drawn}
    style={look === 'side' ? `left: ${x0 + main + GAP}px; width: ${total - main - GAP}px` : look === 'sheet' ? `top: ${top}px; height: ${tall + 60}px; transform: translateY(${y}px)` : look === 'full' && !wide ? 'transform: none' : ''} style:view-transition-name={look === 'side' ? 'beside' : undefined}>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <header class={{ thin: look === 'full' }} onpointerdown={down} onpointermove={slide} onpointerup={let_} onpointercancel={let_}>
      {#if look === 'sheet' && !page.open}<span class="grip"></span>{/if}
      <span class="orb"><Icon icon="globe" size={look === 'full' ? 12 : 17} /></span>
      {#if look === 'sheet'}<button class="who" aria-expanded={page.open} onkeydown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(!page.open); } }}><b>{page.open ? from : t('上拉看附带网页')}</b><span class="footnote">{host}</span></button>
      {:else}<span class="who"><b>{from}</b><span class="footnote">{host}</span></span>{/if}
      <span class="does">
        {#if page.loaded && (page.open || look === 'full')}<button aria-label={t('刷新')} title={t('刷新')} onclick={reload}><Icon icon="again" size={16} /></button>{/if}
        {#if look !== 'full'}
          {#if h.url && okay && page.open}<a href={h.url} target="_blank" rel="noopener noreferrer" aria-label={t('在新标签页打开')} title={t('在新标签页打开')}><Icon icon="out" size={16} /></a>{/if}
          {#if look === 'side'}<button aria-label={narrow ? t('放宽') : t('收窄')} title={narrow ? t('放宽') : t('收窄')} onclick={resize}><Icon icon={narrow ? 'widen' : 'narrow'} size={17} /></button>{/if}
        {/if}
        {#if page.open && (wide || can) && okay}<button aria-label={look === 'full' ? t('退出全屏') : t('全屏')} title={look === 'full' ? t('退出全屏') : t('全屏')} onclick={fill}><Icon icon={look === 'full' ? 'less' : 'whole'} size={15} /></button>{/if}
        {#if look === 'side'}<button aria-label={t('收起')} title={t('收起')} onclick={() => show(false)}><Icon icon="aside" size={16} /></button>{/if}
        {#if look === 'sheet'}{#if page.loaded}<button aria-label={t('关闭附带网页')} onclick={close}><Icon icon="xmark" size={14} /></button>{/if}<button aria-label={page.open ? t('收起') : t('打开')} onclick={() => show(!page.open)}><span class={['arrow', { turned: page.open }]}><Icon icon="up" size={15} /></span></button>{/if}
      </span>
    </header>
    <div class="body">
      {#if page.loaded}{#key turn}
        {#if h.url}<iframe bind:this={frame} title={t('@{0} 附带的网页', h.by)} src={h.url} onload={() => (busy = false)} referrerpolicy="no-referrer-when-downgrade" allow={ALLOW} sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads allow-pointer-lock allow-orientation-lock allow-presentation allow-storage-access-by-user-activation"></iframe>
        {:else}<iframe bind:this={frame} title={t('@{0} 附带的网页', h.by)} srcdoc={doc} onload={() => (busy = false)} sandbox="allow-scripts"></iframe>{/if}{/key}
        {#if busy}<span class="spin" role="status" aria-label={t('在打开')} out:fade={{ duration: dur(200) }}></span>{/if}
      {:else if page.open && h.url}<div class="card"><b>{t('打开附带网页？')}</b>
        <p>{t('{0} 不是 Drip 的网页，是 @{1} 附带的。它能看到你的 IP 和浏览器信息。别在里面付款、转账或者输密码。', host, h.by)}</p>
        <div class="two"><button class="btn btn-plain" onclick={() => show(false)}>{t('收起')}</button><button class="btn btn-red" onclick={accept}>{t('打开')}</button></div><p class="footnote">{t('点了打开，这个网站以后就不再问。')}</p></div>{/if}
      {#if page.ask}<div class="veil" transition:fade={{ duration: dur(180) }}><div class="card up">
        {#if page.ask.kind === 'login'}<b>{t('先登录')}</b><p>{t('这个网页要你登录 Drip 才能继续。')}</p>
          <div class="two"><button class="btn btn-plain" onclick={() => page.ask?.done(false)}>{t('算了')}</button><a class="btn btn-red" href={loginUrl(`/r/${h.code}`)}>{t('去登录')}</a></div>
        {:else}<b>{t('让 {0} 替你交答案，并知道你是谁？', page.ask.host)}</b><p>{t('它会拿到你的用户名、昵称、头像和信任等级。拿不到你的雨额，也动不了钱。')}</p>
          <div class="two"><button class="btn btn-plain" onclick={() => page.ask?.done(false)}>{t('不允许')}</button><button class="btn btn-red" onclick={() => page.ask?.done(true)}>{t('允许')}</button></div>{/if}</div></div>{/if}
      {#if dragging && look === 'side'}<div class={['cover', { armed }]}>{#if armed}<Icon icon="aside" size={26} /><b>{t('松手收起网页')}</b><span>{t('往回拖就不收')}</span>{/if}</div>{/if}
    </div>
  </section>
  {#if look === 'side'}<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class={['bar', { on: dragging, armed }]} role="separator" aria-orientation="vertical" aria-label={t('改两边的宽度')} aria-valuenow={Math.round(main)} tabindex="0" style="left: {x0 + main}px" onpointerdown={grab} onpointermove={pull} onpointerup={drop} onpointercancel={drop} onkeydown={nudge}><i></i></div>{/if}
  {#if look === 'dock'}<div class="dock glass" style="left: {Math.min(W - 72, W / 2 + 572)}px" in:fade={{ duration: dur(260), delay: dur(120) }}>
    <button aria-label={t('关闭附带网页')} title={t('关闭附带网页')} onclick={close}><Icon icon="xmark" size={14} /></button>
    <button class="open" aria-label={t('展开附带网页：{0}', h.title)} title={host} onclick={back}><span class="flip"><Icon icon="aside" size={15} /></span><span class="orb"><Icon icon="globe" size={16} /></span><span class="name">{h.title}</span></button></div>{/if}
  {#if look === 'bubble'}<div class="bubble glass" in:fade={{ duration: dur(260) }}><button aria-label={t('展开附带网页：{0}', h.title)} onclick={back}><span class="orb"><Icon icon="globe" size={20} /></span></button><button aria-label={t('关闭附带网页')} onclick={close}><Icon icon="xmark" size={12} /></button></div>{/if}
{/if}

<style>
  .probe { position: fixed; width: 0; height: env(safe-area-inset-top); visibility: hidden; }
  .win { position: fixed; z-index: 19; display: flex; flex-direction: column; overflow: hidden; background: var(--card); color: var(--label); }
  .side { top: 78px; bottom: 16px; border-radius: 28px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.14), 0 0 0 0.5px var(--sep); }
  .full { inset: 0; z-index: 40; border-radius: 0; }
  .sheet { z-index: 22; left: 0; right: 0; border-radius: 24px 24px 0 0; box-shadow: 0 -8px 30px rgba(0, 0, 0, 0.16), 0 0 0 0.5px var(--sep); will-change: transform; padding-bottom: 60px; }
  /* Running, but nowhere to be seen. Not display: none, or it would forget where it was. */
  .dock.win, .bubble.win, .none { visibility: hidden; pointer-events: none; left: 0; top: 0; width: 480px; height: 640px; z-index: -1; box-shadow: none; background: none; }
  header { flex: none; display: flex; align-items: center; gap: 12px; height: 58px; padding: 0 10px 0 14px; box-shadow: inset 0 -0.5px 0 var(--sep); user-select: none; -webkit-user-select: none; }
  .sheet header { position: relative; height: 66px; touch-action: none; cursor: grab; } .thin { height: calc(34px + env(safe-area-inset-top)); padding: env(safe-area-inset-top) 6px 0 12px; gap: 8px; }
  .grip { position: absolute; left: 50%; top: 6px; width: 36px; height: 5px; margin-left: -18px; border-radius: 3px; background: var(--label3); }
  .orb { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 50%; color: #fff; background: #e0453a; } .thin .orb { width: 20px; height: 20px; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; text-align: left; } .who > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .who b { font-size: 15px; line-height: 20px; font-weight: 600; }
  .thin .who { flex-direction: row; align-items: baseline; gap: 8px; } .thin .who b { font-size: 13px; }
  .does { flex: none; display: flex; align-items: center; } .does > * { display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 40px; border-radius: 12px; color: var(--label2); } .thin .does > * { width: 34px; height: 30px; }
  @media (hover: hover) { .does > :hover { color: var(--label); background: var(--fill); } } .arrow { display: inline-flex; transition: rotate 0.3s ease; } .turned { rotate: 180deg; }
  .body { position: relative; flex: 1; min-height: 0; } iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; background: var(--card); } .drag iframe { pointer-events: none; }
  .spin { position: absolute; left: 50%; top: 42%; width: 28px; height: 28px; margin: -14px; border-radius: 50%; border: 3px solid var(--fill); border-top-color: var(--blue); animation: turn 0.9s linear infinite; pointer-events: none; }
  .card { max-width: 400px; margin: min(14vh, 90px) auto 0; padding: 0 24px; } .card b { font-size: 20px; line-height: 27px; } .card p { margin: 10px 0 0; font-size: 15px; line-height: 22px; color: var(--label2); overflow-wrap: anywhere; } .card p.footnote { font-size: 13px; line-height: 18px; text-align: center; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 18px; } .two .btn { min-height: 46px; padding: 0 12px; }
  .veil { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, 0.32); } .up { margin: 0; padding: 22px 22px 20px; border-radius: 26px; background: var(--pop); box-shadow: 0 20px 50px rgba(0, 0, 0, 0.3); }
  .cover { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: #fff; -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); transition: background 0.2s ease; } .cover.armed { background: rgba(214, 48, 38, 0.72); } .cover b { font-size: 19px; } .cover span { font-size: 14px; opacity: 0.9; } .cover :global(svg) { margin-bottom: 4px; }
  .bar { position: fixed; z-index: 19; top: 78px; bottom: 16px; width: 16px; display: flex; align-items: center; justify-content: center; cursor: col-resize; touch-action: none; } .bar i { width: 5px; height: 44px; border-radius: 3px; background: var(--label3); transition: height 0.2s ease, background 0.2s ease; } .bar:hover i, .bar.on i { height: 64px; background: var(--label2); } .bar.armed i { background: var(--red); }
  .dock:not(.win) { position: fixed; z-index: 18; top: 88px; width: 56px; max-height: 360px; padding: 6px; border-radius: 22px; display: flex; flex-direction: column; align-items: center; }
  .dock button { display: flex; align-items: center; justify-content: center; width: 44px; height: 40px; border-radius: 16px; color: var(--label2); } .dock .open { flex-direction: column; height: auto; gap: 10px; padding: 8px 0 14px; min-height: 0; } .flip { display: inline-flex; rotate: 180deg; } .name { writing-mode: vertical-rl; max-height: 210px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 600; color: var(--label); }
  @media (hover: hover) { .dock button:hover { background: var(--fill); } }
  .shade { position: fixed; inset: 0; z-index: 21; background: rgba(0, 0, 0, 0.42); touch-action: none; }
  .bubble:not(.win) { position: fixed; z-index: 18; right: max(14px, env(safe-area-inset-right)); bottom: max(18px, env(safe-area-inset-bottom)); display: flex; align-items: center; padding: 5px; border-radius: 28px; } .bubble .orb { width: 44px; height: 44px; } .bubble button { display: flex; align-items: center; justify-content: center; min-width: 34px; min-height: 44px; color: var(--label2); }
  @keyframes turn { to { rotate: 1turn; } }
</style>
