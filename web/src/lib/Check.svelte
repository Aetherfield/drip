<script lang="ts">
  // One 人机验证 in a list: its name, and how far it is. The line along the bottom fills where the service says how far
  // it is, and runs to and fro where it does not.
  import { fade, scale } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import { t } from './i18n.svelte';
  import { dur } from './motion';
  import { NAMES, type Human, type State } from './human';
  import Icon from './Icon.svelte';
  import Tile from './Tile.svelte';
  let { kind, state: s, again, start = false, took }: { kind: Human['kind']; state?: State; again: () => void; /** It waits to be told. */ start?: boolean; /** seconds */ took?: string } = $props();
  const LOOK = { cap: ['gauge', '#30b0c7'], turnstile: ['globe', '#f6821f'], hcaptcha: ['grid', '#0074bf'], recaptcha: ['swap', '#4285f4'], geetest: ['sliders', '#5e5ce6'], prosopo: ['people', '#1d9a6c'] } as const;
  const known = $derived(s?.at === 'run' && s.p !== undefined);
</script>

<div class="row"><Tile icon={LOOK[kind][0]} tint={LOOK[kind][1]} /><span class="grow">{NAMES[kind]}</span>
  <span class="say" role="status">
    {#if s?.at === 'ok'}<span class="ok" in:scale={{ start: 0.4, duration: dur(420), easing: backOut }}><Icon icon="check" size={13} /> {t('通过了')}{#if took}<span class="num">{t('{0} 秒', took)}</span>{/if}</span>
    {:else if s?.at === 'bad'}<button type="button" class="again" onclick={again}>{t('没过，再试')}</button>
    {:else if s?.at === 'tap' && s.open}<button type="button" class="again call" onclick={again}>{t('去验证')}</button>
    {:else if s?.at === 'tap'}<span class="tap">{t('要你点一下')}</span>
    {:else if s}{t('在验证')}{#if known}<span class="num" aria-hidden="true">{Math.round(s.p! * 100)}%</span>{/if}
    {:else if start}<button type="button" class="again" onclick={again}>{t('试一下')}</button>
    {:else}{t('等一下')}{/if}
  </span>
  {#if s?.at === 'run'}<span class={['line', { known }]} aria-hidden="true" out:fade={{ duration: dur(300) }}><span style:transform={known ? `scaleX(${s.p})` : null}></span></span>{/if}
</div>

<style>
  .row { position: relative; }
  .grow { flex: 1; min-width: 0; }
  .say { display: inline-flex; align-items: center; gap: 6px; color: var(--label2); font-size: 17px; white-space: nowrap; }
  .num { min-width: 2.6em; text-align: right; font-variant-numeric: tabular-nums; }
  .ok { display: inline-flex; align-items: center; gap: 6px; color: var(--green); }
  .tap { color: var(--red); }
  .again { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); color: var(--label); font-size: 14px; font-weight: 600; }
  .call { background: var(--red); color: #fff; }
  .line { position: absolute; left: 62px; right: 16px; bottom: 5px; height: 3px; border-radius: 2px; background: var(--fill); }
  /* It never leaves its track, so nothing clips it: moving under a rounded clip, Chrome left bits of it behind. */
  .line span { display: block; height: 100%; will-change: transform; border-radius: 2px; background: linear-gradient(90deg, #ff7a5c, var(--red)); transform-origin: left; }
  .known span { transition: transform 0.25s linear; }
  .line:not(.known) span { width: 34%; animation: run 1.15s cubic-bezier(0.45, 0, 0.55, 1) infinite alternate; }
  @keyframes run { from { transform: translateX(0); } to { transform: translateX(194.1%); } }
</style>
