<script lang="ts">
  import { icons, type Glyph, type IconName } from './icons';
  let { icon, size = 18 }: { icon: IconName; size?: number } = $props();
  const g: Glyph = $derived(icons[icon]);
  // Thin strokes fade away at small sizes, so these get heavier there.
  const heavy = $derived(size <= 16 && ['plus', 'minus', 'xmark', 'check', 'search', 'updown'].includes(icon));
</script>

<svg aria-hidden="true" width={size} height={size} viewBox={g.box} fill="currentColor">
  {#if g.d}<path d={g.d} fill-rule="evenodd" stroke={heavy ? 'currentColor' : undefined} stroke-width={heavy ? 2 : undefined} />{/if}
  {#if g.line}<path d={g.line} fill="none" stroke="currentColor" stroke-width={g.width ?? 4} stroke-linecap="round" stroke-linejoin="round" />{/if}
</svg>
