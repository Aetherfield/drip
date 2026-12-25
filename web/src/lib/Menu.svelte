<script lang="ts" generics="T extends string">
  // iOS pop-up button: the value stands in the row, and the choices open over it on glass. With `values` in place of
  // `value` any number can be ticked, and it stays open until one taps elsewhere; `none` is what stands there for nothing.
  import { tick } from 'svelte';
  import Icon from './Icon.svelte';
  import { t } from './i18n.svelte';
  import { dur } from './motion';
  let { value = $bindable(), values = $bindable(), none = '', options, label }: { value?: T; values?: T[]; none?: string; options: readonly (readonly [T, string, string?])[]; label: string } = $props();
  let open = $state(false);
  let up = $state(false);
  let room = $state(400);
  let box = $state<HTMLElement>(), list = $state<HTMLElement>();
  const now = $derived(values ? (values.length > 2 ? t('{0} 家', values.length) : options.filter(([v]) => values!.includes(v)).map(([, name]) => name).join(t('、')) || none) : options.find(([v]) => v === value)?.[1] ?? '');
  const ticked = (v: T) => (values ? values.includes(v) : v === value);

  async function show() {
    if (open) { open = false; return; }
    const r = box!.getBoundingClientRect();
    up = innerHeight - r.top < options.length * 48 + 40 && r.bottom > innerHeight - r.top;
    room = Math.max(200, (up ? r.bottom - 84 : innerHeight - r.top) - 10); // 84: under the top bar
    open = true;
    await tick();
    (list?.querySelector<HTMLElement>('[aria-checked=true]') ?? list?.querySelector<HTMLElement>('[role^=menuitem]'))?.focus({ preventScroll: true });
  }
  const pick = (v: T) => {
    if (values) { values = options.map(([o]) => o).filter((o) => (o === v ? !values!.includes(o) : values!.includes(o))); return; }
    value = v; open = false; box?.querySelector('button')?.focus({ preventScroll: true });
  };
  function key(e: KeyboardEvent) {
    if (!open) return;
    if (e.key === 'Escape') { e.preventDefault(); open = false; box?.querySelector('button')?.focus(); }
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by) return;
    e.preventDefault();
    const all = [...list!.querySelectorAll<HTMLElement>('[role^=menuitem]')];
    all[(all.indexOf(document.activeElement as HTMLElement) + by + all.length) % all.length].focus();
  }
  // It grows out of the value itself: starts as big as that, and in its place. The words come once there is room for them.
  function pop(el: HTMLElement, { out = false } = {}) {
    const from = box!.querySelector('button')!, w = Math.min(1, (from.offsetWidth + 16) / el.offsetWidth), h = Math.min(1, from.offsetHeight / el.offsetHeight);
    return { duration: dur(out ? 220 : 420), css: (k: number) => {
      const e = out ? k ** 1.6 : 1 - Math.exp(-7 * k) * Math.cos(7.2 * k) * (1 - k), sx = w + (1 - w) * e, sy = h + (1 - h) * e;
      return `opacity:${Math.min(1, k * 5)}; transform: scale(${sx}, ${sy}); border-radius: ${28 / sx}px / ${28 / sy}px; --words: ${Math.max(0, Math.min(1, (k - 0.25) * 3))}`;
    } };
  }
</script>

<svelte:window onpointerdown={(e) => { if (open && !box?.contains(e.target as Node)) open = false; }} onkeydown={key} />

<span class="menu" bind:this={box}>
  <button type="button" class="now" aria-haspopup="menu" aria-expanded={open} aria-label="{label}：{now}" onclick={show}><span>{now}</span><Icon icon="updown" size={13} /></button>
  {#if open}
    <span class={['list', { up }]} role="menu" aria-label={label} style:max-height="{room}px" bind:this={list} in:pop|local out:pop|local={{ out: true }}>
      {#each options as [v, text, sub] (v)}
        <button type="button" role={values ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={ticked(v)} onclick={() => pick(v)}>
          <span class="tick">{#if ticked(v)}<Icon icon="check" size={14} />{/if}</span>
          <span class="txt"><span>{text}</span>{#if sub}<span class="footnote">{sub}</span>{/if}</span>
        </button>
      {/each}
    </span>
  {/if}
</span>

<style>
  .menu { position: relative; flex: none; margin-left: auto; }
  .now { display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 2px; color: var(--label2); font-size: 17px; transition: opacity 0.25s ease; }
  .now:active { opacity: 0.45; }
  .now[aria-expanded='true'] { opacity: 0; }
  .list { position: absolute; z-index: 20; right: -8px; top: -6px; min-width: 230px; max-width: min(320px, 80vw); display: flex; flex-direction: column; padding: 8px; border-radius: 28px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; transform-origin: 100% 0;
    background: color-mix(in srgb, var(--pop) 78%, transparent); -webkit-backdrop-filter: blur(30px) saturate(190%); backdrop-filter: blur(30px) saturate(190%);
    box-shadow: 0 18px 60px rgba(0, 0, 0, 0.32), 0 0 0 0.5px var(--sep), inset 0 0.75px 0 var(--shine); }
  .list.up { top: auto; bottom: -6px; transform-origin: 100% 100%; }
  .list button { flex: none; opacity: var(--words, 1); display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 7px 14px 7px 10px; border-radius: 20px; text-align: left; font-size: 17px; white-space: nowrap; }
  .list button:active, .list button:focus-visible { background: var(--fill); outline: none; }
  @media (hover: hover) { :global(html:not(.ipad-pointer)) .list button:hover { background: var(--fill); } }
  .tick { width: 20px; display: inline-flex; justify-content: center; flex: none; }
  .txt { display: flex; flex-direction: column; white-space: normal; line-height: 1.3; }
</style>
