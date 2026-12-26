<script lang="ts">
  // The front of a card. --mx --my (where the light is) and --on (how strong) come from outside.
  import { t } from './i18n.svelte';
  import { BRUSH, GRAIN, RAIN, RINGS, TIER, type Tier } from './card';
  import { skin, type Face } from './cover';
  /** `step`: how much has been stamped on it. 0 nothing, 1 the name, 2 the number, 3 all. `oncopy`: the number can be pressed. */
  let { tier, face = null, name = '', number = '', step = 3, copied = false, oncopy }: { tier: Tier; face?: Face | null; name?: string; /** Twelve digits. */ number?: string; step?: number; copied?: boolean; oncopy?: () => void } = $props();
  const look = $derived(skin(tier, face)), four = $derived(number.match(/.{1,4}/g) ?? []);
</script>

{#snippet digits()}{#each four as f, i (i)}<span>{f}</span>{/each}{/snippet}

<div class="face {look}" style:--rain={look === 'max' ? RAIN : null} style:--rings={RINGS} style:--grain={look === 'drip' ? GRAIN : BRUSH}>
  {#if look === 'max'}<i class="rain"></i><i class="rain near"></i>{:else}<i class="rings"></i><i class="rings near"></i>{/if}
  <i class="grain"></i><i class="sheen"></i>
  <span class={['top', { off: step < 1 }]}><svg viewBox="0 0 62 82" aria-hidden="true"><path d="M31 1.5C44.5 19 59 37.5 59 52.5a28 28 0 0 1-56 0C3 37.5 17.5 19 31 1.5Z" fill="currentColor" /></svg>Drip</span>
  {#if TIER[tier]}<span class={['tier', { off: step < 1 }]}>{TIER[tier]}</span>{/if}
  <svg class="chip" viewBox="0 0 54 42" aria-hidden="true"><rect x=".5" y=".5" width="53" height="41" rx="7.500" /><path d="M0 14h17M0 28h17M54 14H37M54 28H37M17 0v10q0 4 4 4h12q4 0 4-4V0M17 42V32q0-4 4-4h12q4 0 4 4v10M17 14v14M37 14v14" /></svg>
  <svg class="wave" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.500 8.500a7 7 0 0 1 0 7M9.500 6a11.500 11.500 0 0 1 0 12M13.500 3.500a16.500 16.500 0 0 1 0 17" /></svg>
  {#if oncopy}<button class={['num stamp', { off: step < 2 }]} onclick={oncopy} aria-label={t('复制卡号')}>{@render digits()}</button>
  {:else}<span class={['num stamp', { off: step < 2 }]}>{@render digits()}</span>{/if}
  <span class={['name stamp', { off: step < 1 }]}>@{name}</span>
  <span class={['said', { on: copied }]} role="status">{copied ? t('卡号复制好了') : ''}</span>
  <i class={['foil', { off: step < 3 }]}></i>
  <i class="light"></i><i class="edge"></i>
</div>

<style>
  .face { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; container-type: inline-size; color: #f4f7fb; --cut: rgba(0, 0, 0, 0.42); --lip: rgba(255, 255, 255, 0.34); }
  .face > * { position: absolute; }
  .face > i { inset: 0; pointer-events: none; }
  .off { opacity: 0; }

  .top { left: 6.200cqw; top: 5.600cqw; display: flex; align-items: center; gap: 1.900cqw; font-size: 5.600cqw; line-height: 1; font-weight: 700; letter-spacing: -0.015em; transition: opacity 0.35s ease; }
  .top svg { width: 4.200cqw; height: 5.600cqw; }
  .tier { right: 6.200cqw; top: 6cqw; font-size: 4.700cqw; line-height: 1; font-weight: 500; letter-spacing: 0.04em; opacity: 0.92; transition: opacity 0.35s ease; }
  .tier.off { opacity: 0; }

  .chip { left: 6.200cqw; top: 19cqw; width: 13.200cqw; height: 10.270cqw; border-radius: 1.830cqw; filter: drop-shadow(0 0.25cqw 0.3cqw rgba(0, 0, 0, 0.35)); background: linear-gradient(135deg, var(--m1), var(--m2) 38%, var(--m3) 52%, var(--m2) 68%, var(--m4)); --m1: #f4f6f8; --m2: #bcc4cc; --m3: #eef1f4; --m4: #8d97a1; }
  .chip rect { fill: none; stroke: rgba(0, 0, 0, 0.28); }
  .chip path { fill: none; stroke: rgba(30, 36, 44, 0.6); stroke-width: 1.100; }
  .wave { left: 21.500cqw; top: 20.900cqw; width: 6.500cqw; height: 6.500cqw; fill: none; stroke: currentColor; stroke-width: 1.900; stroke-linecap: round; opacity: 0.8; }

  /* Raised digits, tipped with silver: lit from the upper left, with a side one can see and a shadow on the card. The back has
     the same place and type, pressed in and the other way round (Card.svelte). */
  .num { left: 6.200cqw; right: 6.200cqw; top: 33.500cqw; height: 11cqw; padding: 0; display: flex; align-items: center; gap: 3.800cqw; font: 400 8.800cqw/1 var(--bank); letter-spacing: 0.06em; white-space: nowrap; color: var(--tip, #f3f6fa); text-shadow: -0.1cqw -0.16cqw 0 #fff, 0.09cqw 0.12cqw 0 var(--wall, #93a3b8), 0.17cqw 0.24cqw 0 var(--wall, #93a3b8), 0.25cqw 0.36cqw 0 var(--foot, #4c5d77), 0.5cqw 0.8cqw 0.7cqw rgba(0, 0, 0, 0.5), 0.8cqw 1.300cqw 1.800cqw rgba(0, 0, 0, 0.32); }
  button.num { right: auto; pointer-events: auto; border-radius: 2cqw; -webkit-tap-highlight-color: transparent; }
  button.num:active { opacity: 0.6; }
  button.num:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
  .name { left: 6.200cqw; bottom: 6cqw; max-width: 66cqw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 400 4.900cqw/1.35 var(--bank); letter-spacing: 0.04em; text-shadow: 0 0.2cqw 0.2cqw var(--cut); }
  .said { left: 6.200cqw; top: 45cqw; font-size: max(11px, 3cqw); line-height: 1.2; font-weight: 500; opacity: 0; transition: opacity 0.2s ease; }
  .said.on { opacity: 0.85; }
  /* Pressed in from above. */
  .stamp { transition: opacity 0.12s ease, transform 0.32s cubic-bezier(0.2, 1.7, 0.4, 1); }
  .stamp.off { transform: scale(1.3); }

  /* The mark in the corner, of foil: its colours turn with the light. */
  .face > .foil { inset: auto 6.200cqw 5.600cqw auto; width: 9cqw; height: 11.900cqw; background: var(--foil) calc(100% - var(--mx, 40%)) var(--my, 40%) / 260% 260%; -webkit-mask: var(--drop) center / contain no-repeat; mask: var(--drop) center / contain no-repeat; transition: opacity 0.4s ease; --drop: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 62 82'%3E%3Cpath d='M31 1.5C44.5 19 59 37.5 59 52.5a28 28 0 0 1-56 0C3 37.5 17.5 19 31 1.5Z'/%3E%3C/svg%3E"); --foil: linear-gradient(115deg, #ffffff, #9fb4c9 22%, #f7fafc 38%, #8296ab 54%, #e8eff5 70%, #a9bbcc 84%, #ffffff); }

  .rings { background: var(--line); -webkit-mask: var(--rings) center / 100% 100%; mask: var(--rings) center / 100% 100%; }
  /* Close to the light the lines catch it. */
  .rings.near { background: #fff; -webkit-mask: var(--rings) center / 100% 100%, radial-gradient(46% 66% at var(--mx, 50%) var(--my, 50%), #000, transparent); mask: var(--rings) center / 100% 100%, radial-gradient(46% 66% at var(--mx, 50%) var(--my, 50%), #000, transparent); -webkit-mask-composite: source-in; mask-composite: intersect; opacity: calc(var(--on, 0) * 0.5); }
  .grain { background: var(--grain); opacity: var(--tooth, 0.1); }
  .sheen { background: linear-gradient(112deg, transparent 30%, rgba(255, 255, 255, var(--gloss, 0.1)) 46%, rgba(255, 255, 255, calc(var(--gloss, 0.1) * 0.35)) 56%, transparent 70%) calc(100% - var(--mx, 50%)) 0 / 240% 100%; }

  .drip { background: linear-gradient(158deg, #2580ee, #1259c9 46%, #0a3f9d); --line: rgba(190, 225, 255, 0.3); --tooth: 0.11; --gloss: 0.13; }
  .pro { --wall: #969ea7; --foot: #3b4148; background: linear-gradient(158deg, #59616b, #41484f 48%, #2c3137); --line: rgba(255, 255, 255, 0.13); --tooth: 0.17; --gloss: 0.2; }
  .pro.wine { background: linear-gradient(158deg, #842b3f, #641e2e 48%, #42111d); --line: rgba(255, 200, 210, 0.16); }
  .pro.pine { background: linear-gradient(158deg, #2a6955, #1b4c3c 48%, #0e2f25); --line: rgba(190, 255, 225, 0.15); }
  .max { background: linear-gradient(135deg, #1b1d22, #0d0e11 55%, #16181d); --tooth: 0.13; --gloss: 0.09; }
  .max .chip { --m1: #a4acb6; --m2: #6d757f; --m3: #98a1ab; --m4: #4a515a; }
  .max .foil { --foil: linear-gradient(115deg, #7fd0ff, #a99bff 24%, #ffc3e1 42%, #ffe3a8 56%, #8ff0d0 74%, #7fd0ff); }
  .rain { background: linear-gradient(115deg, #7fd0ff, #a99bff 24%, #ffc3e1 42%, #ffe3a8 56%, #8ff0d0 74%, #7fd0ff) var(--mx, 50%) var(--my, 50%) / 280% 280%; -webkit-mask: var(--rain) center / 100% 100%, linear-gradient(200deg, #000 25%, transparent 78%); mask: var(--rain) center / 100% 100%, linear-gradient(200deg, #000 25%, transparent 78%); -webkit-mask-composite: source-in; mask-composite: intersect; opacity: 0.2; }
  .rain.near { -webkit-mask: var(--rain) center / 100% 100%, radial-gradient(48% 70% at var(--mx, 50%) var(--my, 50%), #000, transparent); mask: var(--rain) center / 100% 100%, radial-gradient(48% 70% at var(--mx, 50%) var(--my, 50%), #000, transparent); -webkit-mask-composite: source-in; mask-composite: intersect; opacity: calc(var(--on, 0) * 0.6); transition: opacity 0.3s ease; }
  /* Words stay clear of the rain. */
  .max { --tip: #d5dae1; --wall: #7d858f; --foot: #3a4048; }
  .max :is(.top, .tier, .name) { text-shadow: 0 0 2cqw #0a0d12, 0 0 1cqw #0a0d12, 0 0.3cqw 0.25cqw #000; }

  .light { background: radial-gradient(circle at var(--mx, 50%) var(--my, 50%), rgba(255, 255, 255, 0.2), transparent 48%); opacity: var(--on, 0); transition: opacity 0.3s ease; }
  .max .light { background: radial-gradient(circle at var(--mx, 50%) var(--my, 50%), rgba(160, 200, 255, 0.11), transparent 50%); }
  /* The card has a thickness. */
  .edge { border-radius: inherit; box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.26), inset 0 0 0 1px rgba(255, 255, 255, 0.12), inset 0 -1.500px 1px rgba(0, 0, 0, 0.32); }
</style>
