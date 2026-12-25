<script lang="ts">
  // 随机立减: on which days, how much, and at whose shops. The 💧 is the 站长's own.
  import { t, locale } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import Tile from './Tile.svelte';
  import Amount from './Amount.svelte';
  import { api, avatar } from './api';
  import { unfold } from './motion';

  type Shop = { pid: string; name: string; site: string; owner: string; avatar: string | null; ownerId: number; all: boolean; on: boolean };
  type Row = { id: string; off: string | null; why: string | null; amount: string; refunded: boolean; at: string; app: string; owner: string; buyer: string };
  type View = { on: boolean; mine: boolean; balance: string; today: boolean; days: number[]; minOff: string; maxOff: string; minOrder: string; dayTotal: string; shopTotal: string; count: number; spent: string; apps: Shop[]; recent: Row[] };
  const FIELDS: [keyof View & ('minOff' | 'maxOff' | 'minOrder' | 'dayTotal' | 'shopTotal'), string][] = [['minOff', t('最少减')], ['maxOff', t('最多减')], ['minOrder', t('满多少才减')], ['dayTotal', t('每天一共最多')], ['shopTotal', t('每个店主每天最多')]];
  const DAYS = [t('一'), t('二'), t('三'), t('四'), t('五'), t('六'), t('日')];
  const WHY: Record<string, string> = { own: t('小号买自己的店'), again: t('同一个人换号再来'), swap: t('两个人互相买'), blank: t('不像正常浏览器') };

  let v = $state<View | null>(null);
  let f = $state<Record<string, string>>({});
  let days = $state<number[]>([]);
  let busy = $state(false);
  let msg = $state(''), bad = $state(false);
  const take = (r: View) => { v = r; days = [...r.days]; f = Object.fromEntries(FIELDS.map(([k]) => [k, r[k]])); };
  api<View>('/admin/promo').then(take, () => { msg = t('没连上，刷新再试'); bad = true; });
  const changed = $derived(!!v && (days.join() !== v.days.join() || FIELDS.some(([k]) => f[k].trim() !== v![k])));
  const people = $derived.by(() => {
    const m = new Map<number, Shop[]>();
    for (const a of v?.apps ?? []) m.set(a.ownerId, [...(m.get(a.ownerId) ?? []), a]);
    return [...m.values()];
  });
  const day = (d: number) => { days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort(); };

  async function save(on: boolean) {
    if (busy) return;
    busy = true; msg = '';
    try { take(await api<View>('/admin/promo', { body: { on, days, ...Object.fromEntries(FIELDS.map(([k]) => [k, f[k].trim()])) } })); bad = false; msg = on ? t('存好了') : t('关了'); }
    catch { bad = true; msg = t('有格子没填对。至少选一天，最多减 100'); } finally { busy = false; }
  }
  async function pick(b: { pid: string; on: boolean } | { owner: number; on: boolean }) {
    if (busy) return;
    busy = true;
    try { const r = await api<View>('/admin/promo/app', { body: b }); v = { ...v!, apps: r.apps }; } catch { bad = true; msg = t('没连上，再试一次'); v = { ...v! }; } finally { busy = false; }
  }
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

{#if v}
  <div class="group first">
    <label class="row"><Tile icon="gift" tint="#ff3b30" /><span class="grow"><span>{t('随机立减')}</span><span class="footnote">{!v.on ? t('钱从你的雨额出，你现在有 {0}', v.balance) : !v.mine ? t('现在是另一个站长在出钱') : v.today ? t('今天有。已经减了 {0} 笔，共 {1}', v.count, v.spent) : t('开着，今天没有')}</span></span>
      <input type="checkbox" class="switch" checked={v.on} disabled={busy} onclick={(e) => { e.preventDefault(); save(!v!.on); }} /></label>
    <div class="row"><span class="grow">{t('每周哪几天')}</span><span class="days">{#each DAYS as d, i}<button type="button" class={{ on: days.includes(i + 1) }} aria-pressed={days.includes(i + 1)} onclick={() => day(i + 1)}>{d}</button>{/each}</span></div>
    {#each FIELDS as [k, name] (k)}<label class="row"><span class="grow">{name}</span><input class="num" inputmode="decimal" bind:value={f[k]} /><span class="drop"></span></label>{/each}
    {#if changed}<div class="row" transition:slide={unfold()}><button type="button" class="btn btn-red" disabled={busy} onclick={() => save(v!.on)}>{t('保存')}</button></div>{/if}
  </div>
  <p class={['footnote under', { bad }]} role="status">{msg || t('买家照原价付，立减当场从你的雨额退给他，商户收到的还是原价。每人每天一次，最多减到半价。')}</p>

  <h2 class="section-head">{t('谁的店参加')}</h2>
  {#if people.length}
    <div class="group">
      {#each people as shops (shops[0].ownerId)}
        <label class="row">{#if avatar(shops[0].avatar, 64)}<img class="av" src={avatar(shops[0].avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}
          <span class="grow"><span>{shops[0].owner}</span><span class="footnote">{t('他所有的店，以后开的也算')}</span></span>
          <input type="checkbox" class="switch" checked={shops[0].all} disabled={busy} onclick={(e) => { e.preventDefault(); pick({ owner: shops[0].ownerId, on: !shops[0].all }); }} /></label>
        {#if !shops[0].all}{#each shops as a (a.pid)}
          <label class="row shop" transition:slide={unfold()}><span class="grow"><span>{a.name}</span><span class="footnote">{a.site}</span></span>
            <input type="checkbox" class="switch" checked={a.on} disabled={busy} onclick={(e) => { e.preventDefault(); pick({ pid: a.pid, on: !a.on }); }} /></label>
        {/each}{/if}
      {/each}
    </div>
  {:else}<p class="footnote under">{t('还没有人开店')}</p>{/if}

  {#if v.recent.length}
    <h2 class="section-head">{t('最近的')}</h2>
    <div class="group">
      {#each v.recent as r (r.id)}
        <div class="row"><span class="grow"><span>{r.buyer} → {r.app}</span><span class="footnote">{when(r.at)} · {t('原价 {0}', r.amount)}{r.refunded ? t(' · 退款了，立减收回') : ''}</span></span>
          {#if r.off}<Amount value={r.off} />{:else}<span class="why">{WHY[r.why ?? ''] ?? r.why}</span>{/if}</div>
      {/each}
    </div>
    <p class="footnote under">{t('红字是像在薅的，没给减，对方不知道原因。')}</p>
  {/if}
{:else if msg}<p class="footnote" role="status">{msg}</p>{/if}

<style>
  .group, .under { max-width: 560px; }
  .first { margin-top: 12px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .row > input.num { width: 100px; min-height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  .row > .btn { width: 100%; }
  .days { display: flex; gap: 6px; }
  .days button { width: 34px; height: 34px; border-radius: 50%; font-size: 14px; font-weight: 600; color: var(--label2); background: var(--fill); transition: background 0.25s ease, color 0.25s ease, scale 0.3s cubic-bezier(0.3, 1.8, 0.4, 1); }
  .days button:active { scale: 0.86; }
  .days .on { color: #fff; background: var(--red); }
  @media (max-width: 420px) { .days { gap: 4px; } .days button { width: 30px; height: 30px; } }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  .shop { padding-left: 60px; }
  .why { font-size: 13px; font-weight: 600; color: var(--red); }
  .under { margin: 8px 16px 0; }
  .bad { color: var(--red); }
</style>
