<script lang="ts" generics="T extends string">
  // A few colours to pick from.
  import { scale } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import Icon from './Icon.svelte';
  import { dur } from './motion';
  let { label, options, value = $bindable(), onpick }: { label: string; options: readonly (readonly [T, string, ...unknown[]])[]; value: T; onpick?: (v: T) => void } = $props();
</script>

<span class="all" role="radiogroup" aria-label={label}>
  {#each options as [k, name] (k)}<button type="button" role="radio" aria-checked={value === k} aria-label={name} title={name} data-tint={k} onclick={() => { value = k; onpick?.(k); }}>{#if value === k}<span in:scale={{ start: 0.2, duration: dur(300), easing: backOut }}><Icon icon="check" size={13} /></span>{/if}</button>{/each}
</span>

<style>
  .all { flex: 1; display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 2px; margin-right: -6px; }
  button { display: grid; place-items: center; width: 38px; height: 44px; color: #fff; }
  button::before { content: ''; grid-area: 1 / 1; width: 28px; height: 28px; border-radius: 50%; background: var(--tint); box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.35); transition: scale 0.35s cubic-bezier(0.3, 1.6, 0.4, 1); }
  button[aria-checked='true']::before { scale: 1.12; } button:active::before { scale: 0.9; }
  span span { grid-area: 1 / 1; z-index: 1; display: grid; }
  [data-tint='red'] { --tint: #e5473b; } [data-tint='wine'] { --tint: #97293f; } [data-tint='gold'] { --tint: #ad6f16; } [data-tint='night'] { --tint: #2a5288; } [data-tint='steel'] { --tint: #59626c; } [data-tint='pine'] { --tint: #1f5a48; }
  [data-tint='rain'] { --tint: conic-gradient(#7fd0ff, #a99bff, #ffc3e1, #ffe3a8, #8ff0d0, #7fd0ff); } [data-tint='rain'] span { color: #0c1018; }
</style>
