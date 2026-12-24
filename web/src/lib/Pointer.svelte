<script lang="ts">
  import { startPointer } from './snap.svelte';
</script>

<!-- A popover, so that it lies over the hCaptcha pictures too: they take the highest z-index there is. -->
<div class="dot" popover="manual" aria-hidden="true" {@attach startPointer}></div>

<style>
  .dot {
    position: fixed; inset: 0 auto auto 0; margin: 0; padding: 0; border: 0; overflow: hidden; pointer-events: none; opacity: 0;
    background: rgba(120, 120, 128, 0.5); transition: opacity 0.3s ease, background 0.2s ease; will-change: transform, width, height;
    view-transition-name: pointer;
  }
  /* Over a control it tints what is behind and leaves the words and the picture clear. */
  .dot:global([data-on='control']) { background: rgba(120, 120, 128, 0.22); mix-blend-mode: var(--over); }
  /* Grey, because the blue bar is the caret. */
  .dot:global([data-on='text']) { background: rgba(120, 120, 128, 0.85); }
  .dot:global(.down) { background: rgba(120, 120, 128, 0.62); }
  .dot:global(.down[data-on='control']) { background: rgba(120, 120, 128, 0.36); }
  :global(html.ipad-pointer), :global(html.ipad-pointer *) { cursor: none !important; }
  /* It must not be crossfaded or dragged along when the page changes. */
  :global(::view-transition-group(pointer)) { animation: none; z-index: 1; }
  :global(::view-transition-old(pointer)) { display: none; }
  :global(::view-transition-new(pointer)) { animation: none; }
</style>
