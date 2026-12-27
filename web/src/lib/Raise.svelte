<script lang="ts">
  // 加注: anybody adds to a 红包 that is out (worker/raise.ts). 拼手气 and 均分 get more shares by it, the others more in the pot.
  import { t, locale } from './i18n.svelte';
  import { fly, slide } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import Amount from './Amount.svelte';
  import Stepper from './Stepper.svelte';
  import Tile from './Tile.svelte';
  import { api, ApiError, avatar, money, toCents, type Packet } from './api';
  import { dur, shake, unfold } from './motion';
  import { refreshMe, session } from './state.svelte';

  type Of = { raise?: { on: boolean; everyone: boolean; each?: string | null } | null; raised?: string; raises?: { n: number; username: string; avatar: string | null; amount: string; count?: number | null; at: string }[] };
  let { p, of = p, ended = false, unit = 'drip', done }: { p: Packet; /** Who tells about it, if not the 红包 itself. */ of?: Of; ended?: boolean; unit?: string; done: () => unknown } = $props();
  const parts = $derived(p.kind === 'lucky' || p.kind === 'equal'), away = $derived(p.currency !== 'drip');
  const list = $derived(of.raises ?? []), on = $derived(!!of.raise?.on && !ended && !!session.me?.user && !session.me.banned);
  const MOST = 1000, room = $derived(Math.max(0, MOST - p.count));

  let more = $state(''), picked = $state<number | null>(null), busy = $state(false), msg = $state(''), good = $state(false), sure = $state(false), wish = { form: '', id: '' }, box = $state<HTMLElement>(), timer: ReturnType<typeof setTimeout>;
  const each = $derived(of.raise?.each ? toCents(of.raise.each) : 0);
  /** About as much in each as the others have, until somebody says otherwise. A 均分 begins with one worth sending. */
  const count = $derived(Math.max(1, Math.min(room, picked ?? (p.kind === 'equal' ? Math.max(1, Math.ceil(100 / each)) : Math.round((toCents(more) || 0) / Math.max(1, toCents(p.total) / p.count)) || 1))));
  const sum = $derived(p.kind === 'equal' ? each * count : toCents(more));
  const step = (d: number) => { picked = Math.max(1, Math.min(room, count + d)); sure = false; };
  const WHY: Record<string, string> = { balance: t('余额不够'), held: t('有一部分雨额因为争议冻结了，不够付'), frozen: t('有争议没还清，先不能加'), expired: t('已经结束了'), closed: t('发的人没打开加注'), many: t('加满了：每人最多 10 次，一个红包最多 100 次'), most: t('加不进去了：太多了'), count: t('这个数分不成这么多份'), paused: t('红包先暂停了，付清再加'), banned: t('你的号被站长封了'), blocked: t('发的人不让你参加'), no_key: t('密钥不对了，换一个') };
  async function add() {
    msg = ''; good = false;
    const bad = !(sum >= 100) ? t('至少加 1') : p.kind === 'lucky' && sum < count ? WHY.count : '';
    if (bad) { msg = bad; shake(box); return; }
    if (!sure) { sure = true; clearTimeout(timer); timer = setTimeout(() => (sure = false), 4000); return; }
    sure = false; busy = true;
    const body = { amount: money(sum), ...(parts ? { count } : {}) }, form = JSON.stringify(body);
    // One number for one wish: sent again after a lost answer it counts once.
    if (wish.form !== form) wish = { form, id: crypto.randomUUID() };
    try { await api(`/packets/${p.code}/raise`, { body: { ...body, requestId: wish.id } }); wish = { form: '', id: '' }; more = ''; picked = null; refreshMe(); await done(); msg = t('加进去了'); good = true; }
    catch (e) { msg = (e instanceof ApiError && WHY[e.code]) || t('没成功，再试一次'); shake(box); } finally { busy = false; }
  }
  const time = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
</script>

{#snippet go(empty: boolean)}<button class={['small', { sure }]} disabled={busy || empty || (parts && !room)} onclick={add}>{busy ? t('在加…') : sure ? (away ? t('再点一次就加') : t('再点一次就扣')) : t('加进去')}</button>{/snippet}
{#if on || list.length}
  <h2 class="section-head">{t('加注')}{#if list.length}<span class="footnote aside">{t('一共加了 {0}', of.raised ?? '')}</span>{/if}</h2>
  <div class="group" bind:this={box}>
    {#if on}
      {#if p.kind === 'equal'}
        <div class="row"><Tile icon="plus" tint="#ff9500" /><span class="grow">{t('再加几份')}<span class="footnote">{t('每份 {0}，跟原来一样', of.raise?.each ?? '')}</span></span>
          <Stepper less={t('少一份')} more={t('多一份')} onstep={step} atMin={count <= 1}><b class="num n">{count}</b></Stepper></div>
        <div class="row"><span class="grow"><Amount value={money(sum)} {unit} size={20} /></span>{@render go(false)}</div>
      {:else}
        <div class="row"><Tile icon="plus" tint="#ff9500" /><input class="box" bind:value={more} oninput={() => (sure = false)} inputmode="decimal" placeholder={t('加多少')} aria-label={t('加多少')} onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing) add(); }} />{@render go(!more.trim())}</div>
        {#if p.kind === 'lucky' && toCents(more) > 0}<div class="row" transition:slide={unfold()}><Tile icon="people" tint="#0a84ff" /><span class="grow">{t('分成几份')}</span>
          <Stepper less={t('少一份')} more={t('多一份')} onstep={step} atMin={count <= 1}><b class="num n">{count}</b></Stepper></div>{/if}
      {/if}
    {/if}
    {#each list.slice(0, 5) as x (x.n)}<div class="row" in:fly={{ y: -16, duration: dur(420), easing: backOut }}>{#if avatar(x.avatar, 64)}<img class="av" src={avatar(x.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}<span class="grow"><b class="one">{x.username}</b><span class="footnote">{x.count ? t('多了 {0} 份 · {1}', x.count, time(x.at)) : time(x.at)}</span></span><Amount value={x.amount} {unit} /></div>{/each}
  </div>
  {#if on || msg}<p class={['footnote under', { bad: msg && !good }]} role="status">{msg || (away ? t('从你自己的账户付，有人抢到才扣。') : parts ? t('加注是送的，不能撤回。抢完了也能加，加了就又有得抢。最后没人抢的归发红包的人。') : p.kind === 'code' ? t('加注是送的，不能撤回。每个名次的奖金按比例变多，没发完的归发红包的人。') : t('加注是送的，不能撤回，也不会让你更容易赢。没发完的归发红包的人。'))}</p>{/if}
{/if}

<style>
  .box { flex: 1; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; }
  .small { flex: none; min-height: 36px; padding: 0 16px; border-radius: 18px; background: var(--fill); font-size: 15px; font-weight: 600; } .small:disabled { color: var(--label3); } .small.sure { color: #fff; background: var(--red); }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .n { min-width: 2.2ch; text-align: center; } .aside { margin-left: 8px; } .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; } .under { margin: 8px 16px 20px; } .bad { color: var(--red); }
</style>
