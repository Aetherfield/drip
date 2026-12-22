<script lang="ts">
  import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
  let { icon, size = 18 }: { icon: IconDefinition; size?: number } = $props();
  const [w, h, , , path] = $derived(icon.icon);
</script>

<svg aria-hidden="true" width={size} height={size} viewBox="0 0 {w} {h}" fill="currentColor">
  {#each Array.isArray(path) ? path : [path] as d}<path {d} />{/each}
</svg>
