<script lang="ts">
  // What lies behind the glass: two drops, flat and with sharp edges; it is the glass that makes them soft.
  // They stay while the page scrolls over them. The lake has water of its own.
</script>

<div class="water" aria-hidden="true">
  {#each ['big', 'small'] as size (size)}<svg class={size} viewBox="0 0 62 82"><path d="M31 1.5C44.500 19 59 37.500 59 52.500a28 28 0 0 1-56 0C3 37.500 17.500 19 31 1.500Z" /></svg>{/each}
</div>

<style>
  .water { position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; }
  :global(html:has(.lake-photo)) .water { display: none; }
  svg { position: absolute; fill: var(--water); }
  .big { width: clamp(250px, 34vw, 480px); right: max(-9vw, -90px); top: 15vh; }
  .small { width: clamp(120px, 14vw, 200px); left: max(-7vw, -30px); bottom: 9vh; }
</style>
