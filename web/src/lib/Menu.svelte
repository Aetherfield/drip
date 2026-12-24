<script lang="ts" generics="T extends string">
  // iOS pop-up button: the value stands in the row, and the choices open over it on glass.
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { dur } from './motion';
  let { value = $bindable(), options, label }: { value: T; options: readonly (readonly [T, string, string?])[]; label: string } = $props();
  let open = $state(false);
  let up = $state(false);
  let box = $state<HTMLElement>(), list = $state<HTMLElement>();
  const now = $derived(options.find(([v]) => v === value)?.[1] ?? '');

  async function show() {
    if (open) { open = false; return; }
    const r = box!.getBoundingClientRect();
    up = innerHeight - r.bottom < options.length * 48 + 40 && r.top > innerHeight - r.bottom;
    open = true;
    await tick();
    list?.querySelector<HTMLElement>('[aria-checked=true]')?.focus({ preventScroll: true });
  }
  const pick = (v: T) => { value = v; open = false; box?.querySelector('button')?.focus({ preventScroll: true }); };
  function key(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); open = false; box?.querySelector('button')?.focus(); }
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const all = [...list!.querySelectorAll<HTMLElement>('[role=menuitemradio]')];
    all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length].focus();
  }
  const pop = (_: Element, { out = false } = {}) => ({ duration: dur(out ? 160 : 340), css: (k: number) => { const e = out ? k : 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2; return `opacity:${Math.min(1, k * 2)}; transform: scale(${0.4 + 0.6 * e})`; } });
</script>

<svelte:window onpointerdown={(e) => { if (open && !box?.contains(e.target as Node)) open = false; }} onkeydown={key} />

<span class="menu" bind:this={box}>
  <button type="button" class="now" aria-haspopup="menu" aria-expanded={open} aria-label="{label}：{now}" onclick={show}><span>{now}</span><Icon icon="updown" size={13} /></button>
  {#if open}
    <span class={['list', { up }]} role="menu" aria-label={label} bind:this={list} in:pop|local out:pop|local={{ out: true }}>
      {#each options as [v, text, sub] (v)}
        <button type="button" role="menuitemradio" aria-checked={v === value} onclick={() => pick(v)}>
          <span class="tick">{#if v === value}<Icon icon="check" size={14} />{/if}</span>
          <span class="txt"><span>{text}</span>{#if sub}<span class="footnote">{sub}</span>{/if}</span>
        </button>
      {/each}
    </span>
  {/if}
</span>

<style>
  .menu { position: relative; flex: none; margin-left: auto; }
  .now { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 2px; color: var(--label2); font-size: 17px; transition: opacity 0.25s ease; }
  .now:active, .now[aria-expanded='true'] { opacity: 0.45; }
  .list { position: absolute; z-index: 20; right: -8px; top: calc(100% + 4px); min-width: 230px; max-width: min(320px, 80vw); display: flex; flex-direction: column; padding: 8px; border-radius: 28px; transform-origin: calc(100% - 30px) 0;
    background: color-mix(in srgb, var(--pop) 78%, transparent); -webkit-backdrop-filter: blur(30px) saturate(190%); backdrop-filter: blur(30px) saturate(190%);
    box-shadow: 0 18px 60px rgba(0, 0, 0, 0.32), 0 0 0 0.5px var(--sep), inset 0 0.75px 0 var(--shine); }
  .list.up { top: auto; bottom: calc(100% + 4px); transform-origin: calc(100% - 30px) 100%; }
  .list button { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 7px 14px 7px 10px; border-radius: 20px; text-align: left; font-size: 17px; white-space: nowrap; }
  .list button:active, .list button:focus-visible { background: var(--fill); outline: none; }
  @media (hover: hover) { :global(html:not(.ipad-pointer)) .list button:hover { background: var(--fill); } }
  .tick { width: 20px; display: inline-flex; justify-content: center; flex: none; }
  .txt { display: flex; flex-direction: column; white-space: normal; line-height: 1.3; }
</style>
