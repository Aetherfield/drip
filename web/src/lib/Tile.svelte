<script lang="ts">
  // The coloured square in front of a row, as in Settings.
  import Icon from './Icon.svelte';
  import type { IconName } from './icons';
  let { icon, tint, round = false }: { icon: IconName; tint: string; round?: boolean } = $props();
</script>

<span class={['tile', { round }]} style="--tint:{tint}" aria-hidden="true"><Icon {icon} size={round ? 18 : 17} /></span>

<style>
  .tile { flex: none; width: 30px; height: 30px; border-radius: 8.5px; display: inline-flex; align-items: center; justify-content: center; color: #fff; background: linear-gradient(180deg, color-mix(in srgb, var(--tint), #fff 16%), var(--tint)); box-shadow: inset 0 0.5px 0.5px rgba(255, 255, 255, 0.35); }
  .round { width: 38px; height: 38px; border-radius: 50%; }
</style>
