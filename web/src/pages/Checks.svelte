<script lang="ts">
  // The 人机验证 by themselves, without a 红包: the same code, and the same answer from the server, as when somebody opens one.
  import { onMount } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import { api, loginUrl } from '../lib/api';
  import { session } from '../lib/state.svelte';
  import { guard, Line, type Human, type State } from '../lib/human';
  import Check from '../lib/Check.svelte';

  type Kind = Human['kind'];
  let all = $state.raw<Human[] | null>(null);
  let bad = $state(false);
  let how = $state<Partial<Record<Kind, State>>>({});
  let took = $state<Partial<Record<Kind, string>>>({});
  let box = $state<HTMLElement>();
  const busy = $derived(Object.values(how).some((s) => s.at === 'run' || s.at === 'tap' || s.at === 'wait'));
  onMount(async () => { try { all = (await api<{ human: Human[] }>('/checks')).human; } catch { bad = true; } });

  const line = new Line();
  onMount(() => () => line.close());

  function run(which: Human[]) {
    // Each from when it is its turn, not from when it got in line.
    const from: Partial<Record<Kind, number>> = {};
    for (const h of which) { from[h.kind] = performance.now(); delete took[h.kind]; }
    guard(which, 'test', () => box!, (k, s) => {
      if (how[k]?.at === 'wait' && s.at !== 'wait') from[k] = performance.now();
      how[k] = s;
      if (s.at === 'ok') took[k] = ((performance.now() - from[k]!) / 1000).toFixed(1);
    }, line).passes().catch(() => {}); // the rows say so
  }
  const press = (h: Human) => { const s = how[h.kind]; if (s?.open) s.open(); else run([h]); };
</script>

<main class="page narrow">
  <h1 class="large-title">{t('试试人机验证')}</h1>
  <p class="lead">{t('不用红包，也不花 💧。跟抢红包时走的是同一套，服务器也会真的去核对。')}</p>
  {#if bad}<p class="footnote" role="status">{t('没连上，刷新再试')}</p>
  {:else if !session.loading && !session.me?.user}<a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>
  {:else if !all || session.loading}<div class="bone" style="height: 160px" aria-busy="true"></div>
  {:else if !all.length}<p class="footnote">{t('站长现在一家都没开。')}</p>
  {:else}
    <div class="group">{#each all as h (h.kind)}<Check kind={h.kind} state={how[h.kind]} took={took[h.kind]} start again={() => press(h)} />{/each}</div>
    <div class="box" data-frames bind:this={box}></div>
    <button class="btn btn-dark" disabled={busy} onclick={() => run(all!)}>{Object.keys(how).length ? t('全部再来一遍') : t('全部试一遍')}</button>
    <p class="footnote">{t('秒数从开始算到服务器点头。抢红包时一进页面就开始验，所以平时感觉不到这么久。')}</p>
  {/if}
</main>

<style>
  .lead { margin: 0 0 20px; color: var(--label2); }
  .box { max-width: 360px; margin: 14px auto; }
  .btn { width: 100%; }
  .footnote { margin: 12px 16px 0; }
</style>
