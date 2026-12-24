<script lang="ts">
  // What a page of settings begins with: its icon, its name, and what it is for.
  import Icon from './Icon.svelte';
  import type { IconName } from './icons';
  let { icon, tint, title, text }: { icon: IconName; tint: string; title: string; text: string } = $props();
</script>

<div class="group intro">
  <span class="big" style="--tint:{tint}" aria-hidden="true"><Icon {icon} size={32} /></span>
  <span class="title2">{title}</span>
  <p>{text}</p>
</div>

<style>
  .intro { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 24px 22px 22px; text-align: center; }
  .big { width: 62px; height: 62px; margin-bottom: 6px; border-radius: 17px; display: inline-flex; align-items: center; justify-content: center; color: #fff; background: linear-gradient(180deg, color-mix(in srgb, var(--tint), #fff 20%), var(--tint)); box-shadow: inset 0 1px 0.5px rgba(255, 255, 255, 0.4), 0 6px 16px color-mix(in srgb, var(--tint) 30%, transparent); }
  p { margin: 0; font-size: 15px; line-height: 1.45; color: var(--label2); text-wrap: pretty; }
</style>
