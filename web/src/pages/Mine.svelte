<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount, untrack } from 'svelte';
  import { wide } from '../lib/wide.svelte';
  import Amount from '../lib/Amount.svelte';
  import Icon from '../lib/Icon.svelte';
  import Tile from '../lib/Tile.svelte';
  import { byDay } from '../lib/days';
  import Seg from '../lib/Seg.svelte';
  import { unitOf, api, loginUrl, type SquareItem } from '../lib/api';
  import { session, refreshMe } from '../lib/state.svelte';

  type Item = SquareItem & { over: boolean; amount: string | null; at: string };
  type Kind = 'sent' | 'got';
  type Sum = { n: number; drip: string; ldc: string };
  type List = { sum?: Sum; items: Item[] | null; more: boolean; busy: boolean; bad: boolean };
  let kind = $state<Kind>('sent');
  const lists = $state<Record<Kind, List>>({ sent: { items: null, more: false, busy: false, bad: false }, got: { items: null, more: false, busy: false, bad: false } });
  const head = (k: Kind) => k === 'sent' ? t('我发的') : t('我抢到的');

  async function load(k: Kind) {
    const l = lists[k];
    if (l.busy) return;
    l.busy = true; l.bad = false;
    try {
      const r = await api<{ items: Item[]; more: boolean; sum?: Sum }>(`/mine?kind=${k}${l.items?.length ? `&after=${l.items.at(-1)!.code}` : ''}`);
      l.items = [...(l.items ?? []), ...r.items]; l.more = r.more; if (r.sum) l.sum = r.sum;
    } catch { l.bad = true; }
    finally { l.busy = false; }
  }
  // Side by side where there is room, so then both are needed.
  $effect(() => { if (session.me?.user) for (const k of wide.now ? (['sent', 'got'] as const) : [kind]) untrack(() => { if (!lists[k].items) load(k); }); });
  onMount(async () => { if (session.loading) await refreshMe(); });
  const at = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const progress = (it: Item) => it.kind === 'riddle' ? (it.left === 0 || it.over ? t('结束了') : t('奖池还剩 {0}', it.pool)) : it.left === 0 ? t('抢完了') : it.over ? t('已结束，抢走 {0} / {1} 份', it.count - it.left, it.count) : t('还剩 {0} / {1} 份', it.left, it.count);
</script>

<main class="page split">
  <h1 class="large-title">{t('我的红包')}</h1>
  {#if !session.me?.user}
    {#if !session.loading}<p class="subhead">{t('登录后才能看。')}</p><a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>{/if}
  {:else}
    {#snippet list(k: Kind, l: List)}
      {#if l.sum?.n}
        <section class={['card', k]}>
          <span class="top"><span>{k === 'sent' ? t('一共被抢走') : t('一共抢到')}</span><Icon icon={k === 'sent' ? 'mail' : 'gift'} size={26} /></span>
          <Amount value={l.sum.drip} size={44} />
          <span class="low"><span>{t('{0} 个红包', l.sum.n)}</span>{#if l.sum.ldc !== '0.00'}<span>{t('另有 {0} LDC', l.sum.ldc)}</span>{/if}</span>
        </section>
      {/if}
      {#if l.items?.length}
        {#each byDay(l.items) as d (d.name)}
          <h3 class="section-head">{d.name}</h3>
          <div class="group">
            {#each d.items as it, i (it.code)}
              <a class="row rise" style="--i:{Math.min(i, 12)}" href="/r/{it.code}">
                <Tile round icon={k === 'sent' ? 'mail' : 'gift'} tint={k === 'sent' ? (it.over || !it.left ? '#8e8e93' : '#ff3b30') : '#ff9500'} />
                <span class="grow"><span class="nm">{it.title}</span><span class="footnote">{at(it.at)} · {k === 'got' ? `@${it.sender}` : progress(it)}</span></span>
                <Amount value={it.amount ?? it.total} unit={unitOf(it)} />
              </a>
            {/each}
          </div>
        {/each}
        {#if l.more}<button class="btn btn-plain" disabled={l.busy} onclick={() => load(k)}>{t('再往前')}</button>{/if}
      {:else if l.items}<p class="subhead none">{k === 'sent' ? t('还没发过红包。') : t('还没抢到过红包。')}</p>
      {:else if !l.bad}<div class="bone" style="height: 208px" aria-busy="true"></div>{/if}
      {#if l.bad}<p class="footnote" role="status">{t('没连上，刷新再试')}</p>{/if}
    {/snippet}
    {#if wide.now}
      <div class="cols">{#each ['sent', 'got'] as const as k (k)}<div class="col"><h2 class="section-head">{head(k)}</h2>{@render list(k, lists[k])}</div>{/each}</div>
    {:else}
      <div class="seg"><Seg label={t('我的红包')} bind:value={kind} options={[['sent', head('sent')], ['got', head('got')]] as [Kind, string][]} /></div>
      {@render list(kind, lists[kind])}
    {/if}
  {/if}
</main>

<style>
  .seg { margin: 20px 0 14px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .cols { margin-top: 20px; }
  .card { position: relative; display: flex; flex-direction: column; justify-content: space-between; height: 160px; padding: 18px 22px 16px; border-radius: 28px; color: #fff; overflow: hidden; }
  .card.sent { background: radial-gradient(90% 90% at 10% -10%, #ff9c84, transparent 60%), linear-gradient(170deg, #ee5145, #c22a1f); box-shadow: 0 14px 34px light-dark(rgba(170, 30, 20, 0.22), rgba(0, 0, 0, 0.5)), inset 0 1px 0 rgba(255, 255, 255, 0.4); }
  .card.got { background: radial-gradient(90% 90% at 10% -10%, #ffe9a8, transparent 60%), linear-gradient(170deg, #f9b233, #e0790b); box-shadow: 0 14px 34px light-dark(rgba(220, 130, 10, 0.24), rgba(0, 0, 0, 0.5)), inset 0 1px 0 rgba(255, 255, 255, 0.5); }
  .card :global(.drop) { filter: brightness(0) invert(1); opacity: 0.92; }
  .top, .low { display: flex; align-items: center; justify-content: space-between; font-size: 17px; font-weight: 600; }
  .low { font-size: 13px; font-weight: 500; opacity: 0.9; }
  .none { margin: 0 16px; color: var(--label2); }
  .btn { width: 100%; margin-top: 12px; }
</style>
