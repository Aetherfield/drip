<script lang="ts" generics="T extends string">
  // iOS segmented control: one thumb that slides under the labels.
  let { value = $bindable(), options, label, small = false, onpick }: { value: T; options: readonly (readonly [T, string])[]; label: string; small?: boolean; onpick?: (v: T) => void } = $props();
  const at = $derived(Math.max(0, options.findIndex(([v]) => v === value)));
</script>

<div class={['seg', { small }]} role="radiogroup" aria-label={label} style="--n:{options.length}; --at:{at}">
  <span class="thumb" aria-hidden="true"></span>
  {#each options as [v, text] (v)}
    <button type="button" role="radio" aria-checked={value === v} onclick={() => { value = v; onpick?.(v); }}>{text}</button>
  {/each}
</div>

<style>
  .seg { position: relative; display: grid; grid-template-columns: repeat(var(--n), 1fr); padding: 2px; border-radius: 99px; background: var(--fill); }
  .thumb { position: absolute; top: 2px; bottom: 2px; left: 2px; width: calc((100% - 4px) / var(--n)); border-radius: 99px; background: var(--thumb); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12); transform: translateX(calc(var(--at) * 100%)); transition: transform 0.38s cubic-bezier(0.3, 1.25, 0.4, 1); }
  button { position: relative; min-height: 36px; padding: 0 14px; border-radius: 99px; font-size: 15px; font-weight: 500; white-space: nowrap; transition: transform 0.2s ease; }
  button:active { transform: scale(0.95); }
  button[aria-checked='true'] { font-weight: 600; }
  .small button { min-height: 28px; padding: 0 9px; font-size: 13px; }
</style>
