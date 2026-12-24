<script lang="ts">
  // The date and the time, as two pills: one opens a month, the other the wheels of iOS. An iPhone has both by itself,
  // and better, so there its own field lies over the pills, unseen. `value` is local time: 2026-12-24T23:00.
  import { tick, untrack } from 'svelte';
  import { t, locale } from './i18n.svelte';
  import { dur, reduced } from './motion';
  import { Spring, loop, SETTLE } from './spring';
  let { value = $bindable(), label, days = 30 }: { value: string; label: string; /** How far ahead one may go. */ days?: number } = $props();

  const native = CSS.supports('-webkit-touch-callout', 'none') && matchMedia('(pointer: coarse)').matches;
  const two = (n: number) => String(n).padStart(2, '0');
  const iso = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const day = $derived(value.slice(0, 10)), hour = $derived(Number(value.slice(11, 13))), minute = $derived(Number(value.slice(14, 16)));
  const at = $derived(value ? new Date(value) : new Date());
  const today = () => iso(new Date());
  const last = () => { const d = new Date(); d.setDate(d.getDate() + days); return iso(d); };
  const show = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(locale(), o);

  let open = $state<'day' | 'time' | null>(null);
  let up = $state(false);
  let box = $state<HTMLElement>(), panel = $state<HTMLElement>();
  let month = $state(new Date()); // the first of the month in view
  let way = $state(1);
  const HIGH = { day: 372, time: 226 };

  async function toggle(what: 'day' | 'time') {
    if (open === what) { open = null; return; }
    const r = box!.getBoundingClientRect();
    up = innerHeight - r.bottom < HIGH[what] + 16 && r.top > innerHeight - r.bottom;
    month = new Date(at.getFullYear(), at.getMonth(), 1);
    open = what;
    await tick();
    // Where neither side has room it slides back into view.
    const h = panel!.offsetHeight, top = up ? r.top - 8 - h : r.bottom + 8;
    panel!.style.translate = `0 ${Math.round(Math.max(8, Math.min(innerHeight - h - 8, top)) - top)}px`;
    panel?.querySelector<HTMLElement>(what === 'day' ? '[aria-pressed=true]' : '[role=spinbutton]')?.focus({ preventScroll: true });
  }
  function shut() { const was = open; open = null; box?.querySelector<HTMLElement>(`[data-for=${was}]`)?.focus({ preventScroll: true }); }

  // Six weeks at most, from Sunday. Days of the months around it stay blank.
  const cells = $derived.by(() => {
    const y = month.getFullYear(), m = month.getMonth(), from = today(), to = last();
    const blank = month.getDay(), n = new Date(y, m + 1, 0).getDate();
    return [...Array(blank).fill(null), ...Array.from({ length: n }, (_, i) => { const d = iso(new Date(y, m, i + 1)); return { d, n: i + 1, off: d < from || d > to, now: d === from }; })] as ({ d: string; n: number; off: boolean; now: boolean } | null)[];
  });
  const week = $derived(Array.from({ length: 7 }, (_, i) => show(new Date(2026, 1, 1 + i), { weekday: 'narrow' })));
  const can = (by: number) => { const d = new Date(month.getFullYear(), month.getMonth() + by, by < 0 ? 0 : 1); return by < 0 ? iso(new Date(month.getFullYear(), month.getMonth(), 0)) >= today() : iso(d) <= last(); };
  const turn = (by: number) => { if (!can(by)) return; way = by; month = new Date(month.getFullYear(), month.getMonth() + by, 1); };
  const set = (d: string, h: number, m: number) => { value = `${d}T${two(h)}:${two(m)}`; };
  async function walk(e: KeyboardEvent, d: string) {
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!by) return;
    e.preventDefault();
    const to = new Date(`${d}T12:00`); to.setDate(to.getDate() + by);
    const next = iso(to);
    if (next < today() || next > last()) return;
    set(next, hour, minute);
    if (to.getMonth() !== month.getMonth()) { way = Math.sign(by); month = new Date(to.getFullYear(), to.getMonth(), 1); }
    await tick();
    panel?.querySelector<HTMLElement>(`[data-day="${next}"]`)?.focus({ preventScroll: true });
  }
  const pop = (_: Element, { out = false } = {}) => ({ duration: dur(out ? 180 : 400), css: (k: number) => { const e = out ? k : 1 - Math.exp(-7 * k) * Math.cos(7.2 * k) * (1 - k); return `opacity:${Math.min(1, k * 3)}; transform: scale(${0.5 + 0.5 * e})`; } });

  // A wheel: numbers on a drum, without an end. It turns with the finger, the mouse wheel and the keys, and stops on a number.
  const ROW = 34, SHOWN = 5;
  function wheel(size: number, get: () => number, put: (n: number) => void) {
    return (el: HTMLElement) => {
      const pos = new Spring(untrack(get), SETTLE), rows = [...el.children] as HTMLElement[];
      let hold: { id: number; y: number; from: number; moved: boolean } | null = null, speed = 0, seen = 0, rest: ReturnType<typeof setTimeout>;
      const mod = (n: number) => ((n % size) + size) % size;
      const run = loop((dt) => {
        if (!hold) pos.step(dt);
        rows.forEach((row, i) => {
          let off = mod(i - pos.x + size / 2) - size / 2;
          const near = Math.abs(off) < SHOWN / 2 + 1.2;
          row.style.visibility = near ? '' : 'hidden';
          if (!near) return;
          const turned = off * 21;
          row.style.transform = `translateY(${(Math.sin((turned * Math.PI) / 180) * 95).toFixed(2)}px) rotateX(${(-turned).toFixed(1)}deg)`;
          row.style.opacity = Math.max(0, 1 - Math.abs(off) * 0.36).toFixed(3);
        });
        return !!hold || !pos.still;
      });
      const settle = (to: number) => { const n = Math.round(to); pos.aim(n, SETTLE); if (reduced()) pos.jump(n); if (mod(n) !== get()) put(mod(n)); run.wake(); };
      const down = (e: PointerEvent) => { if (e.button) return; hold = { id: e.pointerId, y: e.clientY, from: pos.x, moved: false }; speed = 0; seen = e.timeStamp; el.setPointerCapture(e.pointerId); run.wake(); };
      const move = (e: PointerEvent) => {
        if (!hold || e.pointerId !== hold.id) return;
        if (Math.abs(e.clientY - hold.y) > 4) hold.moved = true;
        const x = hold.from - (e.clientY - hold.y) / ROW, dt = Math.max(1, e.timeStamp - seen);
        speed = 0.6 * speed + 0.4 * ((x - pos.x) / dt); seen = e.timeStamp;
        pos.jump(x);
      };
      const lift = (e: PointerEvent) => {
        if (!hold || e.pointerId !== hold.id) return;
        const { moved } = hold; hold = null;
        if (moved) return settle(pos.x + (e.timeStamp - seen > 80 ? 0 : speed * 160)); // thrown, it runs on
        const r = el.getBoundingClientRect();
        settle(pos.x + Math.round((e.clientY - r.top - r.height / 2) / ROW));
      };
      const roll = (e: WheelEvent) => {
        e.preventDefault();
        // A notch of a mouse is one number; a touchpad glides.
        const by = Math.abs(e.deltaY) >= 60 || e.deltaMode ? Math.sign(e.deltaY) : e.deltaY / ROW;
        if (Number.isInteger(by)) return settle(pos.to + by);
        pos.jump(pos.x + by); run.wake(); clearTimeout(rest); rest = setTimeout(() => settle(pos.x), 90);
      };
      let typed = '';
      const key = (e: KeyboardEvent) => {
        const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -10, PageDown: 10 }[e.key];
        if (by) { e.preventDefault(); return settle(pos.to + by); }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); (e.key === 'ArrowLeft' ? el.previousElementSibling : el.nextElementSibling as Element | null)?.closest<HTMLElement>('[role=spinbutton]')?.focus(); return; }
        if (!/^\d$/.test(e.key)) return;
        typed = Number(typed + e.key) < size && typed.length < 2 ? typed + e.key : e.key;
        const n = Number(typed); let far = mod(n - pos.to); if (far > size / 2) far -= size;
        settle(pos.to + far); clearTimeout(rest); rest = setTimeout(() => (typed = ''), 900);
      };
      const on = { pointerdown: down, pointermove: move, pointerup: lift, pointercancel: lift, keydown: key } as Record<string, (e: never) => void>;
      for (const k in on) el.addEventListener(k, on[k] as EventListener);
      el.addEventListener('wheel', roll, { passive: false });
      run.wake();
      return () => { run.stop(); clearTimeout(rest); };
    };
  }
  const hours = wheel(24, () => hour, (h) => set(day, h, minute));
  const minutes = wheel(60, () => minute, (m) => set(day, hour, m));
</script>

<svelte:window onpointerdown={(e) => { if (open && !box?.contains(e.target as Node)) open = null; }} onkeydown={(e) => { if (open && e.key === 'Escape') { e.preventDefault(); shut(); } }} />

<span class="when" bind:this={box}>
  <button type="button" class={{ on: open === 'day' }} data-for="day" tabindex={native ? -1 : 0} aria-haspopup="menu" aria-expanded={open === 'day'} aria-label="{label}：{show(at, { month: 'long', day: 'numeric' })}" onclick={() => toggle('day')}>{show(at, { month: 'short', day: 'numeric' })}</button>
  <button type="button" class={{ on: open === 'time' }} data-for="time" tabindex={native ? -1 : 0} aria-haspopup="menu" aria-expanded={open === 'time'} aria-label="{label}：{two(hour)}:{two(minute)}" onclick={() => toggle('time')}>{two(hour)}:{two(minute)}</button>
  {#if native}<input type="datetime-local" aria-label={label} bind:value min="{today()}T00:00" max="{last()}T23:59" />{/if}

  {#if open === 'day'}
    <div class={['panel days', { up }]} role="dialog" aria-label={label} bind:this={panel} in:pop|local out:pop|local={{ out: true }}>
      <div class="head"><span class="headline">{show(month, { year: 'numeric', month: 'long' })}</span>
        <button type="button" class="arrow" aria-label={t('上个月')} disabled={!can(-1)} onclick={() => turn(-1)}></button><button type="button" class="arrow next" aria-label={t('下个月')} disabled={!can(1)} onclick={() => turn(1)}></button></div>
      <div class="grid week" aria-hidden="true">{#each week as w, i (i)}<span>{w}</span>{/each}</div>
      {#key +month}<div class="grid" style="--way:{way}">{#each cells as c, i (i)}{#if c}<button type="button" data-day={c.d} class={{ now: c.now }} aria-pressed={c.d === day} disabled={c.off} tabindex={c.d === day ? 0 : -1} aria-label={show(new Date(`${c.d}T12:00`), { month: 'long', day: 'numeric', weekday: 'long' })} onkeydown={(e) => walk(e, c.d)} onclick={() => { set(c.d, hour, minute); shut(); }}>{c.n}</button>{:else}<span></span>{/if}{/each}</div>{/key}
    </div>
  {:else if open === 'time'}
    <div class={['panel time', { up }]} role="dialog" aria-label={label} bind:this={panel} in:pop|local out:pop|local={{ out: true }}>
      <i class="bar"></i>
      <div class="wheel" role="spinbutton" tabindex="0" aria-label={t('时')} aria-valuemin="0" aria-valuemax="23" aria-valuenow={hour} {@attach hours}>{#each { length: 24 } as _, i}<span>{two(i)}</span>{/each}</div>
      <div class="wheel" role="spinbutton" tabindex="0" aria-label={t('分')} aria-valuemin="0" aria-valuemax="59" aria-valuenow={minute} {@attach minutes}>{#each { length: 60 } as _, i}<span>{two(i)}</span>{/each}</div>
    </div>
  {/if}
</span>

<style>
  .when { position: relative; flex: none; display: inline-flex; gap: 6px; }
  .when > button { padding: 6px 12px; border-radius: 17px; background: var(--fill); font-size: 17px; line-height: 22px; font-variant-numeric: tabular-nums; transition: color 0.2s ease; }
  .when > button.on { color: var(--red); }
  input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; }

  .panel { position: absolute; z-index: 20; right: -8px; top: calc(100% + 8px); border-radius: 30px; transform-origin: calc(100% - 60px) 0;
    background: color-mix(in srgb, var(--pop) 80%, transparent); -webkit-backdrop-filter: blur(30px) saturate(190%); backdrop-filter: blur(30px) saturate(190%);
    box-shadow: 0 18px 60px rgba(0, 0, 0, 0.32), 0 0 0 0.5px var(--sep), inset 0 0.75px 0 var(--shine); }
  .panel.up { top: auto; bottom: calc(100% + 8px); transform-origin: calc(100% - 60px) 100%; }
  .days { width: min(332px, calc(100vw - 48px)); padding: 14px 12px 12px; }
  .head { display: flex; align-items: center; padding: 0 0 6px 10px; }
  .head .headline { flex: 1; }
  .arrow { width: 40px; height: 36px; border-radius: 18px; display: inline-flex; align-items: center; justify-content: center; }
  .arrow::before { content: ''; width: 10px; height: 17px; background: var(--red); -webkit-mask: var(--chevron) center / contain no-repeat; mask: var(--chevron) center / contain no-repeat; transform: scaleX(-1); }
  .arrow.next::before { transform: none; }
  .arrow:disabled { opacity: 0.3; cursor: default; }
  .grid { display: grid; grid-template-columns: repeat(7, 1fr); justify-items: center; }
  .week { font-size: 13px; line-height: 24px; font-weight: 600; color: var(--label3); }
  .grid button { width: 40px; height: 40px; border-radius: 50%; font-size: 19px; font-variant-numeric: tabular-nums; }
  .grid button.now { color: var(--red); }
  .grid button:disabled { color: var(--label3); cursor: default; }
  .grid button[aria-pressed='true'] { background: color-mix(in srgb, var(--red) 16%, transparent); color: var(--red); font-weight: 600; }
  .grid button.now[aria-pressed='true'] { background: var(--red); color: #fff; }
  @media (prefers-reduced-motion: no-preference) { .grid:not(.week) { animation: turn 0.36s cubic-bezier(0.2, 0.9, 0.3, 1); } }
  @keyframes turn { from { opacity: 0; transform: translateX(calc(var(--way) * 34px)); } }

  .time { display: flex; padding: 10px 14px; }
  .bar { position: absolute; left: 10px; right: 10px; top: 50%; height: 34px; margin-top: -17px; border-radius: 12px; background: var(--fill); }
  .wheel { position: relative; width: 74px; height: 190px; perspective: 640px; overflow: hidden; cursor: grab; touch-action: none; outline: none; }
  .wheel:active { cursor: grabbing; }
  .wheel span { position: absolute; left: 0; right: 0; top: 50%; height: 34px; margin-top: -17px; line-height: 34px; text-align: center; font-size: 22px; font-variant-numeric: tabular-nums; backface-visibility: hidden; }
  .wheel:focus-visible { box-shadow: inset 0 0 0 3px color-mix(in srgb, var(--blue) 60%, transparent); border-radius: 18px; }
</style>
