<script lang="ts">
  // One phrase turning into another: its letters roll up one after the other and the width follows.
  import { cubicOut, cubicIn } from 'svelte/easing';
  import { dur as ms } from './motion';
  // Changed while nobody looks: just change, there is no one to animate for and nothing to run the animation.
  const dur = (n: number) => (document.hidden ? 0 : ms(n));
  let { text }: { text: string } = $props();
  let w = $state(0);
  const roll = (_: Element, { i, out = false }: { i: number; out?: boolean }) => ({
    duration: dur(out ? 200 : 420), delay: dur(i * (out ? 12 : 26)), easing: out ? cubicIn : cubicOut,
    css: (t: number) => `opacity:${t}; transform: translateY(${(1 - t) * (out ? -0.75 : 0.85)}em); filter: blur(${(1 - t) * 3}px)`,
  });
</script>

<span class="roll" style:width={w ? `${w}px` : null}>
  {#key text}<span class="in" bind:offsetWidth={w}>{#each text as ch, i}<span class="ch" in:roll|global={{ i }} out:roll|global={{ i, out: true }}>{ch}</span>{/each}</span>{/key}
</span>

<style>
  .roll { display: inline-grid; justify-items: start; vertical-align: bottom; transition: width 0.42s cubic-bezier(0.2, 0, 0, 1); }
  .in { grid-area: 1 / 1; display: inline-block; width: max-content; white-space: nowrap; }
  .ch { display: inline-block; white-space: pre; }
</style>
