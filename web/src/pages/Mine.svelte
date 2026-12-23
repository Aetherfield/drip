<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import Amount from '../lib/Amount.svelte';
  import Seg from '../lib/Seg.svelte';
  import { api, loginUrl, type SquareItem } from '../lib/api';
  import { session, refreshMe } from '../lib/state.svelte';

  type Item = SquareItem & { over: boolean; amount: string | null; at: string };
  type Kind = 'sent' | 'got';
  let kind = $state<Kind>('sent');
  let items = $state<Item[] | null>(null);
  let more = $state(false);
  let busy = $state(false);
  let bad = $state(false);
  let asked = 0;

  async function load(next = false) {
    const mine = ++asked;
    busy = true; bad = false;
    if (!next) items = null;
    try {
      const r = await api<{ items: Item[]; more: boolean }>(`/mine?kind=${kind}${next && items?.length ? `&after=${items.at(-1)!.code}` : ''}`);
      if (mine !== asked) return; // switched meanwhile
      items = next ? [...(items ?? []), ...r.items] : r.items; more = r.more;
    } catch { if (mine === asked) bad = true; }
    finally { if (mine === asked) busy = false; }
  }
  onMount(async () => { if (session.loading) await refreshMe(); if (session.me?.user) load(); });
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const progress = (it: Item) => it.left === 0 ? t('抢完了') : it.over ? t('已结束，抢走 {0} / {1} 份', it.count - it.left, it.count) : t('还剩 {0} / {1} 份', it.left, it.count);
</script>

<main class="page">
  <h1 class="large-title">{t('我的红包')}</h1>
  {#if !session.me?.user}
    {#if !session.loading}<p class="subhead">{t('登录后才能看。')}</p><a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>{/if}
  {:else}
    <div class="seg"><Seg label={t('我的红包')} bind:value={kind} options={[['sent', t('我发的')], ['got', t('我抢到的')]] as [Kind, string][]} onpick={(k) => { kind = k as Kind; load(); }} /></div>
    {#if items?.length}
      <div class="group">
        {#each items as it, i (it.code)}
          <a class="row rise" style="--i:{Math.min(i, 12)}" href="/r/{it.code}">
            <span class="grow"><span class="nm">{it.title}</span><span class="footnote">{when(it.at)} · {kind === 'got' ? `@${it.sender}` : progress(it)}</span></span>
            <Amount value={it.amount ?? it.total} unit={it.currency} />
          </a>
        {/each}
      </div>
      {#if more}<button class="btn btn-plain" disabled={busy} onclick={() => load(true)}>{t('再往前')}</button>{/if}
    {:else if items}<p class="subhead">{kind === 'sent' ? t('还没发过红包。') : t('还没抢到过红包。')}</p>
    {:else if !bad}<div class="bone" style="height: 208px" aria-busy="true"></div>{/if}
    {#if bad}<p class="footnote" role="status">{t('没连上，刷新再试')}</p>{/if}
  {/if}
</main>

<style>
  .seg { margin: 20px 0 14px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .btn { width: 100%; margin-top: 12px; }
</style>
