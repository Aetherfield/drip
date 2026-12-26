<script lang="ts">
  // 试玩: the whole game in this browser, with made-up players side by side. No money, no machine, nobody else.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import GameFrame from './GameFrame.svelte';
  import Amount from './Amount.svelte';
  import { machine, PLAIN } from './game';
  import { unfold } from './motion';
  let { source, page, pot }: { source: string; page: string; /** 分 */ pot: number } = $props();
  const NAMES = ['小雨', '小云', '小风', '小雪'];
  let engine = $state(''), run = $state(0), people = $state(2);
  let seats = $state<(GameFrame | null)[]>([]), box = $state<GameFrame | null>(null);
  let left = $state(0), log = $state<{ id: number; text: string; bad?: boolean }[]>([]), over = $state(false), n = 0;
  const note = (text: string, bad = false) => { log = [{ id: ++n, text, bad }, ...log].slice(0, 30); };
  onMount(() => { fetch('/judge/game.js').then((r) => r.text()).then((s) => { engine = s; left = pot; }).catch(() => note(t('没连上，刷新再试'), true)); });
  // svelte-ignore state_referenced_locally — what stood there when 试玩 or 重开 was pressed
  let code = $state(source), look = $state(page || PLAIN);
  const app = $derived.by(() => { void run; return engine ? machine(engine, code, pot) : ''; });
  type R = { o: [number, string][]; p: [number, number, number][]; e: boolean; pot: number; l: string[]; x: string | null };
  let sat = 0;
  function answer(m: unknown) {
    const { r, bad, dead } = m as { r?: R; bad?: string; dead?: 1 };
    if (bad) { note(bad, true); over = true; return; }
    if (dead) { note(t('这一步跑太久了。真的在玩的时候会撤销它，再叫 onBoom；试玩只能重开'), true); over = true; return; }
    if (!r) return;
    for (const [to, d] of r.o) seats.slice(0, people).forEach((s, i) => { if (!to || to === i + 1) s?.hear(JSON.parse(d)); });
    for (const s of r.l) note(s);
    for (const [, seat, c] of r.p) note(t('付给 {0}：{1}', NAMES[seat - 1], (c / 100).toFixed(2)));
    if (r.x) note(r.x, true);
    left = r.pot;
    if (r.e && !over) { over = true; note(t('结束了')); }
    while (sat < people && !over) { const i = ++sat; box?.hear(['open', i, NAMES[i - 1]]); }
  }
  function again() { code = source; look = page || PLAIN; left = pot; log = []; over = false; sat = 0; run++; }
  onMount(() => { const h = setInterval(() => { if (!over && sat) box?.hear(['tick']); }, 1000); return () => clearInterval(h); });
</script>

<div class="top"><Amount value={(left / 100).toFixed(2)} /><span class="footnote grow">{over ? t('结束了') : t('只在你的浏览器里跑，不动真雨额')}</span>
  {#if people < 4 && !over}<button type="button" class="small" onclick={() => { people++; const i = ++sat; box?.hear(['open', i, NAMES[i - 1]]); }}>{t('加一个人')}</button>{/if}
  <button type="button" class="small" onclick={again}>{t('重开')}</button></div>
{#key run}
  {#if app}<GameFrame bind:this={box} page={app} me={null} pot={0} hidden onsend={answer} onerror={(s) => note(s, true)} />{/if}
  <div class="seats">
    {#each NAMES.slice(0, people) as name, i (name)}
      <div class="seat"><span class="footnote">{name}</span><div class="edge"><GameFrame bind:this={seats[i]} page={look} me={{ id: i + 1, name }} pot={left / 100} onsend={(d) => { if (!over) box?.hear(['act', i + 1, d]); }} onerror={(s) => note(t('页面：{0}', s), true)} /></div></div>
    {/each}
  </div>
{/key}
{#if log.length}<div class="group log" transition:slide={unfold()} role="log">{#each log as l (l.id)}<pre class={['code', { bad: l.bad }]}>{l.text}</pre>{/each}</div>{/if}

<style>
  .top { display: flex; align-items: center; gap: 10px; margin: 0 4px 12px; }
  .grow { flex: 1; min-width: 0; }
  .small { flex: none; min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .seats { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr)); gap: 14px; }
  .seat > .footnote { display: block; margin: 0 14px 6px; }
  .edge { border-radius: var(--r-card); overflow: hidden; box-shadow: 0 0 0 0.5px var(--sep); }
  .log { margin-top: 14px; max-height: 240px; overflow: auto; padding: 6px 0; }
  pre { margin: 0; padding: 5px 16px; font-size: 13px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
  .bad { color: var(--red); }
</style>
