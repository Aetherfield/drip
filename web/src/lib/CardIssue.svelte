<script lang="ts">
  // Something is handed over. The first card rises out of the rain; what somebody was invited to comes in an envelope and is
  // drawn out of it: a card, or for an admin a letter. Then it says what it is good for, and only 接受 accepts.
  // Once only, and a tap skips ahead. `to` is where the card lies afterwards.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { fade } from 'svelte/transition';
  import CardFace from './CardFace.svelte';
  import { gains, RAIN, TIER, type Look } from './card';
  import { dur, reduced } from './motion';
  let { look, face = null, inviter = '', name, number, to, again = false, onaccept, ondone }: { look: Look; face?: import('./cover').Face | null; /** In an envelope, from them. */ inviter?: string; name: string; number: string; to: HTMLElement | undefined; /** Only shown once more: nothing to accept. */ again?: boolean; /** They said yes. False: it did not work. */ onaccept?: () => Promise<boolean>; ondone: (accepted: boolean) => void } = $props();

  // svelte-ignore state_referenced_locally — one thing for the life of this
  const letter = !!inviter;
  type At = 'drop' | 'rise' | 'sealed' | 'crack' | 'open' | 'pull' | 'out' | 'offer' | 'yes' | 'land';
  const ORDER: At[] = ['drop', 'rise', 'sealed', 'crack', 'open', 'pull', 'out', 'offer', 'yes', 'land'];
  let at = $state<At>(letter ? 'sealed' : 'drop');
  const past = (x: At) => ORDER.indexOf(at) >= ORDER.indexOf(x);
  let step = $state(letter ? 3 : 0), sweep = $state(false), said = $state(false), card = $state<HTMLElement>(), gone = $state(false), skip = () => {};
  const stop = new Promise<void>((ok) => (skip = () => { gone = true; ok(); }));
  const wait = (ms: number) => Promise.race([new Promise<void>((ok) => setTimeout(ok, dur(ms))), stop]);
  const what = $derived(look === 'staff' ? t('管理员') : `${t('雨额')} ${TIER[look]}`);

  async function first() {
    await wait(520); at = 'rise'; await wait(820);
    step = 1; await wait(260); step = 2; await wait(280); step = 3; sweep = said = true; await wait(1350);
    land();
  }
  async function open() {
    if (at !== 'sealed') return;
    at = 'crack'; await wait(380); at = 'open'; await wait(620); at = 'pull'; await wait(780); at = 'out'; await wait(560);
    sweep = look !== 'staff';
    if (again) { said = yes = true; await wait(1200); land(); return; }
    at = 'offer';
  }
  let busy = $state(false), yes = false;
  async function accept() {
    if (at !== 'offer' || busy) return;
    busy = true; yes = (await onaccept?.()) ?? true; busy = false;
    if (!yes) return ondone(false);
    at = 'yes'; said = true;
    await new Promise((ok) => setTimeout(ok, dur(look === 'staff' ? 1500 : 1000)));
    land();
  }
  function land() {
    step = 3; said = false;
    const a = card?.getBoundingClientRect(), b = to?.getBoundingClientRect();
    if (card && a && b && a.width && !reduced()) {
      // From wherever it is now: a tap may have come at any moment.
      const m = new DOMMatrix(getComputedStyle(card).transform), k = b.width / a.width;
      const end = look === 'staff' ? `matrix(${m.a * 0.86},0,0,${m.d * 0.86},${m.e},${m.f - 40})` : `matrix(${m.a * k},0,0,${m.d * k},${m.e + b.left + b.width / 2 - a.left - a.width / 2},${m.f + b.top + b.height / 2 - a.top - a.height / 2})`;
      card.animate({ transform: [m.toString(), end], opacity: [1, look === 'staff' ? 0 : 1] }, { duration: gone ? 340 : 640, easing: 'cubic-bezier(0.3, 1.1, 0.4, 1)', fill: 'forwards' });
    }
    at = 'land';
    setTimeout(() => ondone(yes), dur(gone ? 350 : 650));
  }
  function tap() { if (!['land', 'sealed', 'offer', 'yes'].includes(at)) skip(); }
  onMount(() => { if (!letter) first(); const was = document.documentElement.style.overflow; document.documentElement.style.overflow = 'hidden'; return () => { document.documentElement.style.overflow = was; }; });
  // Wax: a round that ran a little, with the stamp pressed into it. How opaque a part is says how high it lies, and one lamp
  // from the upper left does the rest.
  const RIM = `M${Array.from({ length: 90 }, (_, i) => { const a = (i / 90) * Math.PI * 2, r = 43.5 + 1.700 * Math.sin(2 * a + 0.6) + 1.500 * Math.sin(3 * a + 2.200) + 0.8 * Math.sin(5 * a + 1); return `${(50 + r * Math.cos(a)).toFixed(2)} ${(50 + r * Math.sin(a)).toFixed(2)}`; }).join('L')}Z`;
  const PIT = 'M50 20a30 30 0 1 0 0 60a30 30 0 1 0 0-60Z';
</script>

{#snippet lining()}<i class="lining" style:--rain={RAIN}></i>{/snippet}
{#snippet wax()}<svg viewBox="0 0 100 100" aria-hidden="true">
  <filter id="wax" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">
    <feGaussianBlur in="SourceAlpha" stdDeviation="1.900" result="high" />
    <feDiffuseLighting in="high" surfaceScale="4.500" diffuseConstant="1" class="lamp" result="lamp"><feDistantLight azimuth="232" elevation="58" /></feDiffuseLighting>
    <feFlood class="deep" result="deep" />
    <feComposite in="lamp" in2="deep" operator="arithmetic" k2="0.66" k3="0.42" result="body" />
    <feSpecularLighting in="high" surfaceScale="4" specularConstant="0.5" specularExponent="16" lighting-color="#fff" result="gloss"><feDistantLight azimuth="232" elevation="52" /></feSpecularLighting>
    <feComposite in="gloss" in2="body" operator="arithmetic" k2="0.42" k3="1" result="lit" />
    <feComponentTransfer in="SourceAlpha" result="shape"><feFuncA type="linear" slope="6" /></feComponentTransfer>
    <feComposite in="lit" in2="shape" operator="in" />
  </filter>
  <g filter="url(#wax)"><path d="{RIM}{PIT}" fill-rule="evenodd" /><path d={PIT} opacity="0.52" /><circle cx="50" cy="50" r="26.500" fill="none" stroke="#000" stroke-width="1" opacity="0.4" /><path d="M50 31c6.800 9 14 18.200 14 26a14 14 0 0 1-28 0C36 49.200 43.200 40 50 31Z" opacity="0.8" /></g>
</svg>{/snippet}

<div class={['stage', look, `p-${at}`, { letter, past: past('out'), gone }]} role="presentation" onclick={tap} out:fade={{ duration: dur(160) }}>
  <div class="dark" in:fade={{ duration: dur(320) }}></div>
  {#if letter}<div class="from"><span><b>@{inviter}</b> {look === 'staff' ? t('邀请你当') : t('邀请你用')}</span><strong>{what}</strong></div>
  {:else if at !== 'land'}<span class="rain1" aria-hidden="true"><b></b><i></i><i></i><i></i></span>{/if}

  <div class="scene">
    {#if letter}<div class="part back"><div class="inside">{@render lining()}</div></div>{/if}
    {#if letter ? past('crack') : past('rise')}
      <div class={['card', { letterhead: look === 'staff' }]} bind:this={card} style="--mx: 62%; --my: 30%; --on: 0.5">{#if look === 'staff'}<div class="sheet">
        <span class="mast"><svg viewBox="0 0 62 82" aria-hidden="true"><path d="M31 1.5C44.500 19 59 37.500 59 52.500a28 28 0 0 1-56 0C3 37.500 17.500 19 31 1.500Z" fill="currentColor" /></svg>Drip</span>
        <h2>{t('@{0}，来帮忙管 Drip 吧', name)}</h2>
        <p>{t('当了管理员，你能')}</p>
        <ul>{#each gains('staff') as g (g)}<li>{g}</li>{/each}</ul>
        <span class="sign">@{inviter}</span>
        {#if past('yes')}<span class="stamp">{t('接受了')}</span>{/if}
      </div>{:else}<CardFace tier={look} {face} {name} {number} {step} />{/if}{#if sweep}<i class="sweep"></i>{/if}</div>
    {/if}
    {#if letter}
      <div class="part pocket">
        <svg viewBox="0 0 380 250" aria-hidden="true">
          <defs>
            <linearGradient id="fold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--paper1)" /><stop offset="1" stop-color="var(--paper2)" /></linearGradient>
            <filter id="lift" x="-10%" y="-20%" width="120%" height="140%"><feDropShadow dx="0" dy="-2" stdDeviation="5" flood-color="#000" flood-opacity="0.26" /></filter>
          </defs>
          <path d="M0 14 172 128q14 9 0 20L16 250Q0 250 0 234Z" fill="var(--side)" /><path d="M380 14 208 128q-14 9 0 20l156 102q16 0 16-16Z" fill="var(--side)" />
          <path d="M4 243 172 128q18-12 36 0l168 115q-4 7-14 7H18q-10 0-14-7Z" fill="url(#fold)" filter="url(#lift)" />
          <path d="M4 243 172 128q18-12 36 0l168 115" fill="none" stroke="var(--edge)" stroke-width="1" />
        </svg>
        <span class="for">{t('给 @{0}', name)}</span>
      </div>
      <div class="part top"><div class="flap">
        <div class="outer"><svg viewBox="0 0 380 168" aria-hidden="true"><path d="M16 0H364Q384 0 374 10L212 152q-22 18-44 0L6 10Q-4 0 16 0Z" fill="url(#fold)" /><path d="M6 10 168 152q22 18 44 0L374 10" fill="none" stroke="var(--edge)" stroke-width="1.200" /></svg></div>
        <div class="inner">{@render lining()}</div>
      </div></div>
      <div class="part sealer">
        {#if at === 'sealed'}<button class="seal" onclick={(e) => { e.stopPropagation(); open(); }} aria-label={t('拆开')}>{@render wax()}</button>
        {:else}<span class="seal half l">{@render wax()}</span><span class="seal half r">{@render wax()}</span>{/if}
      </div>
    {/if}
  </div>

  {#if at === 'sealed'}<div class="below"><span>{again ? t('点封蜡再拆一次') : t('点封蜡拆开，看看再决定')}</span><button onclick={(e) => { e.stopPropagation(); ondone(false); }}>{again ? t('不看了') : t('以后再看')}</button></div>{/if}
  {#if at === 'offer'}
    <div class="offer">
      {#if look !== 'staff' && look !== 'drip'}<ul>{#each gains(look) as g (g)}<li>{g}</li>{/each}</ul>{/if}
      <div class="two"><button class="btn no" onclick={(e) => { e.stopPropagation(); ondone(false); }}>{t('先不要')}</button><button class="btn yes" disabled={busy} onclick={(e) => { e.stopPropagation(); accept(); }}>{t('接受')}</button></div>
      <span class="later">{look === 'staff' ? t('以后不想当了，自己就能退出。') : t('以后随时能退回普通版，余额和卡号不变。')}</span>
    </div>
  {/if}
  <p class={['said', { on: said }]} role="status">{said ? (letter ? look === 'staff' ? t('你现在是管理员了') : t('你现在是 {0} 了', TIER[look]) : t('你的卡好了')) : ''}</p>
</div>

<style>
  .stage { --w: min(86vw, 400px); --h: calc(var(--w) * 0.658); position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; overflow: hidden; color: #fff; -webkit-tap-highlight-color: transparent; }
  .stage > * { grid-area: 1 / 1; }
  .dark { position: absolute; inset: 0; background: light-dark(rgba(14, 34, 64, 0.8), rgba(6, 14, 26, 0.52)); -webkit-backdrop-filter: blur(26px) saturate(190%); backdrop-filter: blur(26px) saturate(190%); transition: opacity 0.5s ease; }
  :global(.p-land) .dark { opacity: 0; }
  .scene { position: relative; width: var(--w); height: var(--h); }
  .stage:not(.letter) .scene { height: calc(var(--w) / 1.586); }

  /* Paper, lining and wax of each. */
  .pro { --paper1: #eef1f4; --paper2: #cfd6dd; --side: #dbe1e7; --edge: rgba(255, 255, 255, 0.95); --ink: #46505b; --wax: #1f62c4; }
  .max { --paper1: #262b34; --paper2: #14171d; --side: #1b1f27; --edge: rgba(255, 255, 255, 0.34); --ink: #aeb8c6; --wax: #a3a9c6; }
  .staff { --paper1: #c93a2d; --paper2: #9c2118; --side: #ad2a1f; --edge: rgba(255, 220, 170, 0.5); --ink: #f6dfae; --wax: #c4892c; }
  .lining { position: absolute; inset: 0; }
  .pro .lining { background: repeating-radial-gradient(ellipse 26px 13px at 50% 60%, transparent 0 9px, rgba(170, 205, 240, 0.4) 9px 10px, transparent 10px 13px) 0 0 / 52px 26px, linear-gradient(#56616d, #353c45); }
  .max .lining { background: #07090d; }
  .max .lining::after { content: ''; position: absolute; inset: 0; background: linear-gradient(115deg, #7fd0ff, #a99bff 26%, #ffc3e1 46%, #ffe3a8 62%, #8ff0d0 80%, #7fd0ff); -webkit-mask: var(--rain) center / 100% 100%; mask: var(--rain) center / 100% 100%; }
  .staff .lining { background: radial-gradient(circle 1.600px, rgba(246, 212, 140, 0.9) 98%, transparent) 0 0 / 18px 18px, radial-gradient(circle 1.600px, rgba(246, 212, 140, 0.9) 98%, transparent) 9px 9px / 18px 18px, linear-gradient(#6b120d, #430806); }

  /* The envelope is several sheets, the card between them, so each sheet comes and goes by itself, all alike. */
  .part { position: absolute; inset: 0; pointer-events: none; animation: come 0.75s cubic-bezier(0.2, 1.100, 0.3, 1); transition: transform 0.7s cubic-bezier(0.55, 0, 0.8, 0.5), opacity 0.35s ease 0.3s; }
  @keyframes come { from { opacity: 0; transform: translateY(46vh) rotate(-9deg); } 40% { opacity: 1; } }
  :global(.p-pull) .part { transform: translateY(calc(var(--h) * 0.34)); transition: transform 0.75s cubic-bezier(0.3, 0.9, 0.4, 1); }
  .past .part { transform: translateY(78vh) rotate(4deg); opacity: 0; }
  .gone .part { transition-duration: 0.25s; transition-delay: 0s; }
  .back { z-index: 1; } .card { z-index: 3; } .pocket { z-index: 4; } .top { z-index: 5; } .sealer { z-index: 6; }
  .inside { position: absolute; inset: 0 1.500px 1.500px; border-radius: 13px; overflow: hidden; box-shadow: 0 30px 70px rgba(0, 0, 0, 0.55); }
  .inside::after { content: ''; position: absolute; inset: 0; background: linear-gradient(rgba(0, 0, 0, 0.12), rgba(0, 0, 0, 0.5)); }
  .pocket { border-radius: 14px; overflow: hidden; }
  .pocket svg, .outer svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .for { position: absolute; left: 0; right: 0; bottom: 7%; text-align: center; font-size: 15px; font-weight: 600; color: var(--ink); }

  .top { perspective: 900px; }
  .flap { position: absolute; left: 0; right: 0; top: 0; height: 67.200%; transform-origin: 50% 0; transform-style: preserve-3d; transition: transform 0.62s cubic-bezier(0.45, 0, 0.25, 1); filter: none; }
  .flap > div { position: absolute; inset: 0; -webkit-backface-visibility: hidden; backface-visibility: hidden; }
  .outer { filter: drop-shadow(0 4px 7px rgba(0, 0, 0, 0.32)); }
  .inner { transform: rotateX(180deg); clip-path: polygon(3% 100%, 97% 100%, 99% 95%, 56.500% 10.500%, 53.500% 5.500%, 50% 4%, 46.500% 5.500%, 43.500% 10.500%, 1% 95%); }
  :global(.p-open) .flap, :global(.p-pull) .flap, :global(.p-out) .flap, .past .flap { transform: rotateX(180deg); }
  /* Open, the flap stands behind the card. */
  :global(.p-pull) .top, .past .top { z-index: 2; }

  .seal { position: absolute; left: 50%; top: 60%; width: 25%; aspect-ratio: 1; padding: 0; translate: -50% -50%; pointer-events: auto; filter: drop-shadow(0 3px 4px rgba(0, 0, 0, 0.4)); transition: transform 0.35s cubic-bezier(0.3, 1.700, 0.4, 1); }
  .seal svg { display: block; width: 100%; height: 100%; }
  button.seal { animation: breathe 2.600s ease-in-out 0.9s infinite; }
  @keyframes breathe { 50% { scale: 1.045; } }
  @media (hover: hover) { button.seal:hover { transform: rotate(-5deg); } }
  button.seal:active { transform: scale(0.92); }
  .lamp { lighting-color: var(--wax); }
  .deep { flood-color: var(--wax); }
  .half { pointer-events: none; animation: 0.75s cubic-bezier(0.4, 0, 0.9, 0.7) forwards; }
  .half.l { clip-path: polygon(-10% -10%, 54% -10%, 44% 22%, 56% 44%, 43% 66%, 52% 110%, -10% 110%); animation-name: left; }
  .half.r { clip-path: polygon(54% -10%, 44% 22%, 56% 44%, 43% 66%, 52% 110%, 110% 110%, 110% -10%); animation-name: right; }
  @keyframes left { 25% { transform: translate(-7px, -3px) rotate(-7deg); opacity: 1; } 100% { transform: translate(-70px, 210px) rotate(-70deg); opacity: 0; } }
  @keyframes right { 25% { transform: translate(7px, -3px) rotate(7deg); opacity: 1; } 100% { transform: translate(70px, 220px) rotate(64deg); opacity: 0; } }

  .card { position: absolute; left: 0; top: 0; width: 100%; aspect-ratio: 1.586; border-radius: var(--r-bank); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.4), inset 0 1px 0 rgba(255, 255, 255, 0.4); }
  .letter .card { transform: translateY(2%) scale(0.92); transition: transform 0.75s cubic-bezier(0.3, 0.9, 0.35, 1); }
  .letter:global(.p-pull) .card { transform: translateY(-46%) scale(0.92); }
  .letter.past .card { transform: none; transition: transform 0.7s cubic-bezier(0.3, 1.250, 0.4, 1); }
  :global(.p-rise) .card { animation: rise 0.8s cubic-bezier(0.2, 1.100, 0.3, 1); }
  @keyframes rise { from { opacity: 0; transform: perspective(1200px) translateY(70px) rotateX(74deg) scale(0.45); } 45% { opacity: 1; } }
  .gone .card { animation: none; }
  .sweep { position: absolute; inset: 0; border-radius: inherit; background: linear-gradient(105deg, transparent 38%, rgba(255, 255, 255, 0.55) 50%, transparent 62%) no-repeat -160% 0 / 100% 100%; animation: sweep 0.95s 0.1s cubic-bezier(0.4, 0, 0.3, 1); overflow: hidden; }
  .sweep { background-size: 220% 100%; background-position: 130% 0; }
  @keyframes sweep { from { background-position: 130% 0; } to { background-position: -40% 0; } }

  .from { position: relative; display: flex; flex-direction: column; align-items: center; gap: 2px; text-align: center; font-size: 17px; translate: 0 calc(var(--h) * -0.5 - 74px); animation: show 0.5s ease 0.35s both; transition: opacity 0.3s ease; }
  .from strong { font-size: 30px; line-height: 1.25; }
  .letter:not(:global(.p-sealed)) .from { opacity: 0; animation: none; }
  @keyframes show { from { opacity: 0; transform: translateY(10px); } }
  .below { position: relative; display: flex; flex-direction: column; align-items: center; gap: 10px; translate: 0 calc(var(--h) * 0.5 + 76px); font-size: 15px; color: rgba(255, 255, 255, 0.72); animation: show 0.5s ease 0.6s both; }
  .below button { min-height: 44px; padding: 0 20px; font-size: 16px; }
  .said { position: relative; margin: 0; translate: 0 calc(var(--w) * 0.315 + 48px); font-size: 22px; font-weight: 600; opacity: 0; transition: opacity 0.35s ease; }
  .said.on { opacity: 1; }

  /* A letter, folded to fit the envelope; out of it, it opens to its full length. */
  .letterhead { height: calc(var(--w) / 1.586); aspect-ratio: auto; overflow: hidden; border-radius: 10px; background: linear-gradient(#fdfaf3, #f4eee1); box-shadow: 0 10px 34px rgba(0, 0, 0, 0.4); }
  .letter .letterhead { transition: transform 0.75s cubic-bezier(0.3, 0.9, 0.35, 1), height 0.6s cubic-bezier(0.3, 1.1, 0.4, 1), margin 0.6s cubic-bezier(0.3, 1.1, 0.4, 1); }
  .letter:is(:global(.p-offer), :global(.p-yes), :global(.p-land)) .letterhead { height: 350px; margin-top: calc(var(--h) / 2 - 215px); }
  .sheet { padding: 22px 26px; color: #3a2a20; font-size: 16px; line-height: 1.5; }
  .mast { display: flex; align-items: center; gap: 7px; font-weight: 700; font-size: 15px; color: #a3281c; } .mast svg { width: 13px; height: 17px; }
  .sheet h2 { margin: 14px 0 0; font-size: 20px; text-wrap: balance; line-height: 1.35; font-weight: 700; }
  .sheet p { margin: 14px 0 0; }
  .sheet ul { margin: 6px 0 0; padding-left: 20px; } .sheet li::marker { color: #a3281c; }
  .sign { position: absolute; right: 26px; bottom: 18px; font-weight: 600; }
  .stamp { position: absolute; left: 26px; bottom: 16px; padding: 6px 14px; border: 3px solid #b3261c; border-radius: 10px; color: #b3261c; font-size: 21px; line-height: 1.3; font-weight: 800; letter-spacing: 0.08em; rotate: -8deg; animation: stamp 0.34s cubic-bezier(0.3, 1.500, 0.5, 1) both; }
  @keyframes stamp { from { opacity: 0; scale: 2.100; } }

  .offer { position: relative; width: min(var(--w), 400px); display: flex; flex-direction: column; align-items: center; gap: 14px; translate: 0 calc(var(--w) * 0.315 + 50% + 22px); animation: show 0.4s ease both; }
  .staff .offer { translate: 0 calc(135px + 50% + 22px); }
  .offer ul { align-self: stretch; margin: 0; padding: 0 6px 0 24px; font-size: 16px; line-height: 1.6; } .offer li::marker { color: rgba(255, 255, 255, 0.5); }
  .two { align-self: stretch; display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .no { background: rgba(255, 255, 255, 0.14); } .yes { background: #fff; color: #000; }
  .later { font-size: 13px; color: rgba(255, 255, 255, 0.66); }
  .staff .said { translate: 0 172px; }

  .rain1 { position: relative; width: 0; height: 0; margin-top: 60px; }
  .rain1 b { position: absolute; left: -11px; top: -29px; width: 22px; height: 29px; background: url(/drop.svg) center / contain no-repeat; opacity: 0; animation: fall 0.52s cubic-bezier(0.5, 0, 0.9, 0.6); }
  .rain1 i { position: absolute; left: -190px; top: -60px; width: 380px; height: 120px; border-radius: 50%; border: 1.500px solid rgba(150, 210, 255, 0.8); opacity: 0; animation: ring 1.900s cubic-bezier(0.15, 0.6, 0.3, 1) 0.5s; }
  .rain1 i:nth-of-type(2) { animation-delay: 0.7s; } .rain1 i:nth-of-type(3) { animation-delay: 0.920s; }
  @keyframes fall { 0% { transform: translateY(-56vh); opacity: 0; } 20%, 100% { opacity: 1; } }
  @keyframes ring { 0% { transform: scale(0.04); opacity: 0.9; } 100% { transform: scale(1.250); opacity: 0; } }
  @media (max-height: 700px) { .letter.stage { --w: min(76vw, 300px); } }
  /* A phone on its side: what it is good for stands beside it. */
  @media (max-height: 560px) {
    .stage { --w: min(60vw, 280px); }
    .letter:is(:global(.p-offer), :global(.p-yes)) .scene { translate: -160px 0; }
    .scene { transition: translate 0.5s cubic-bezier(0.3, 1.1, 0.4, 1); }
    .offer, .staff .offer { width: 280px; translate: 160px 0; }
    .letter:is(:global(.p-offer), :global(.p-yes), :global(.p-land)) .letterhead { margin-top: calc(var(--h) / 2 - 175px); }
    .letter .said, .staff .said { translate: 160px 0; }
  }
</style>
