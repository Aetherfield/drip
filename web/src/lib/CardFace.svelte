<script lang="ts">
  // The front of a card: only drawn, nothing to press. --mx --my (where the light is) and --on (how strong) come from outside.
  import { t } from './i18n.svelte';
  import Amount from './Amount.svelte';
  import { RAIN, TIER, type Tier } from './card';
  /** `step`: how much has been stamped on it. 0 nothing, 1 the name, 2 the number, 3 all. */
  let { tier, name = '', last4 = '', balance = '0.00', step = 3 }: { tier: Tier; name?: string; last4?: string; balance?: string; step?: number } = $props();
</script>

<div class="face {tier}" style:--rain={tier === 'max' ? RAIN : null}>
  <i class="tex"></i>
  {#if tier === 'max'}<i class="rain"></i><i class="rain near"></i>{/if}
  <div class="in">
    <span class="top"><svg viewBox="0 0 62 82" aria-hidden="true"><path d="M31 1.5C44.5 19 59 37.5 59 52.500a28 28 0 0 1-56 0C3 37.500 17.500 19 31 1.500Z" fill="currentColor" /></svg><span class={['kind', { off: step < 1 }]}>{t('雨额')}{#if TIER[tier]}<b>{TIER[tier]}</b>{/if}</span></span>
    <span class={['bal', { off: step < 3 }]}><Amount value={balance} tween /></span>
    <span class="low"><span class={['name stamp', { off: step < 1 }]}>@{name}</span><span class={['num stamp', { off: step < 2 }]}><i class="dots">••••</i> {last4}</span></span>
  </div>
  <i class="light"></i>
</div>

<style>
  .face { position: absolute; inset: 0; overflow: hidden; border-radius: inherit; container-type: inline-size; color: #fff; }
  .face > i { position: absolute; inset: 0; pointer-events: none; }
  .in { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; padding: 5.4cqw 6cqw 5cqw; }
  .top { display: flex; align-items: center; gap: 2.2cqw; font-size: 4.700cqw; line-height: 1.2; font-weight: 600; }
  .top svg { width: 4.300cqw; height: 5.700cqw; }
  .kind { transition: opacity 0.35s ease; }
  .kind b { margin-left: 0.28em; font-weight: 700; }
  .bal { font-size: 14cqw; line-height: 1; letter-spacing: -0.03em; transition: opacity 0.4s ease, transform 0.5s cubic-bezier(0.3, 1.5, 0.4, 1); }
  .bal :global(.drop) { filter: brightness(0) invert(1); opacity: 0.9; width: 0.46em; height: 0.6em; }
  .bal.off { transform: translateY(3cqw); }
  .off { opacity: 0; }
  .low { display: flex; align-items: baseline; justify-content: space-between; gap: 4cqw; font-size: 4.100cqw; line-height: 1.3; font-weight: 600; }
  .name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .num { flex: none; letter-spacing: 0.06em; }
  .dots { font-style: normal; opacity: 0.65; letter-spacing: 0.1em; }
  /* Pressed in from above. */
  .stamp { transition: opacity 0.12s ease, transform 0.32s cubic-bezier(0.2, 1.7, 0.4, 1); }
  .stamp.off { transform: scale(1.5); }

  .drip { background: radial-gradient(90% 90% at 8% -12%, #8fe0ff, transparent 62%), linear-gradient(165deg, #38a8ff, #0a66ea 70%, #2a4fe0); }
  .drip .tex { inset: auto -22% -52% auto; width: 96%; aspect-ratio: 1.500; border-radius: 50%; background: repeating-radial-gradient(ellipse at center, rgba(255, 255, 255, 0.2) 0 0.35cqw, transparent 0.35cqw 6.200cqw); -webkit-mask: radial-gradient(ellipse at center, #000 20%, transparent 70%); mask: radial-gradient(ellipse at center, #000 20%, transparent 70%); }

  /* Brushed metal: the bright band goes with the light. */
  .pro { background: linear-gradient(105deg, #343a42, #4d555f 30%, #5c656f 46%, #434a53 64%, #2f353c); }
  .pro .tex { background: linear-gradient(105deg, transparent 32%, rgba(226, 234, 242, 0.3) 47%, rgba(226, 234, 242, 0.06) 55%, transparent 66%) calc(100% - var(--mx, 50%)) 0 / 260% 100%, repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.045) 0 1px, transparent 1px 2px, rgba(0, 0, 0, 0.05) 2px 3px, transparent 3px 5px); }
  .pro .top svg { color: #dfe6ec; }

  .max { background: radial-gradient(120% 120% at 100% 0, #1b2230, transparent 60%), #07090d; }
  .rain { background: linear-gradient(115deg, #7fd0ff, #a99bff 24%, #ffc3e1 42%, #ffe3a8 56%, #8ff0d0 74%, #7fd0ff) var(--mx, 50%) var(--my, 50%) / 280% 280%; -webkit-mask: var(--rain) center / 100% 100%; mask: var(--rain) center / 100% 100%; opacity: 0.34; }
  /* Close to the light the drops catch it. */
  .rain.near { -webkit-mask: var(--rain) center / 100% 100%, radial-gradient(48% 70% at var(--mx, 50%) var(--my, 50%), #000, transparent); mask: var(--rain) center / 100% 100%, radial-gradient(48% 70% at var(--mx, 50%) var(--my, 50%), #000, transparent); -webkit-mask-composite: source-in; mask-composite: intersect; opacity: var(--on, 0); transition: opacity 0.3s ease; }
  .max .top svg { color: #cfe6ff; }
  /* Words stay clear of the rain. */
  .max .in { text-shadow: 0 0 2cqw #07090d, 0 0 1cqw #07090d; }

  .light { background: radial-gradient(circle at var(--mx, 50%) var(--my, 50%), rgba(255, 255, 255, 0.3), transparent 46%); opacity: var(--on, 0); transition: opacity 0.3s ease; }
  .max .light { background: radial-gradient(circle at var(--mx, 50%) var(--my, 50%), rgba(160, 200, 255, 0.13), transparent 50%); }
</style>
