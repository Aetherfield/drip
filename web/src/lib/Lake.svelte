<script lang="ts">
  // The lake behind the first page and behind everything that went wrong. `storm`: it is our fault, so it pours.
  import Ripples from './Ripples.svelte';
  import { reduced } from './motion';
  let { storm = false }: { storm?: boolean } = $props();
  const rain = Array.from({ length: 46 }, (_, i) => ({ x: (i * 61.8) % 104, d: ((i * 37) % 100) / 100, t: 0.55 + ((i * 13) % 10) / 28, h: 46 + ((i * 29) % 50), o: 0.25 + ((i * 17) % 10) / 22 }));
</script>

<div class={['bg lake-photo', { storm }]} aria-hidden="true"></div>
<Ripples fast={storm} />
{#if storm && !reduced()}
  <div class="rain" aria-hidden="true">{#each rain as r}<i style="left:{r.x}%; height:{r.h}px; opacity:{r.o}; animation-duration:{r.t}s; animation-delay:-{r.d}s"></i>{/each}</div>
{/if}

<style>
  /* The page is exactly one screen, so it does not scroll. iOS paints everything outside it (status bar,
     toolbar, pull-down) in the page colour; the photo fades into that colour at both ends, so no edge shows. */
  :global(html:has(.lake-photo)) { background: var(--deep, #6fa3cf); }
  :global(html:has(.lake-photo) body) { background: transparent; }
  .bg { position: absolute; left: 0; right: 0; top: 0; height: 100%; min-height: 100svh; z-index: -2; background: #4f93d1 url(/hero.webp) center 55% / cover no-repeat; }
  @media (max-aspect-ratio: 3/4) { .bg { background-image: url(/hero-phone.webp); background-position: center; } }
  .bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, var(--deep, #6fa3cf), transparent 26%, transparent 50%, var(--deep, #6fa3cf) 97%); }
  .bg.storm { filter: saturate(0.45) brightness(0.62); }
  @media (prefers-color-scheme: dark) { :global(html:not([data-theme='light']):has(.lake-photo)) { --deep: #16324f; } }
  :global(html[data-theme='dark']:has(.lake-photo)) { --deep: #16324f; }
  :global(html:has(.lake-photo.storm)) { background: #3f4f5d !important; }
  .rain { position: fixed; inset: 0; z-index: -1; overflow: hidden; pointer-events: none; transform: rotate(9deg) scale(1.25); }
  .rain i { position: absolute; top: -110px; width: 1.5px; border-radius: 1px; background: linear-gradient(transparent, #dcebf8); animation: pour linear infinite; }
  @keyframes pour { to { transform: translateY(calc(100vh + 220px)); } }
  :global([data-still]) .rain i { animation-play-state: paused; }
</style>
