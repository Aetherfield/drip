<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import { scale, slide } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import { api, ApiError, avatar, demo, embedded, loginUrl, money, toCents } from '../lib/api';
  import { mark } from '../lib/mark';
  import Oops_ from '../lib/Oops.svelte';
  import { oopsOf, type Oops } from '../lib/oops';
  import { dur, shake, unfold } from '../lib/motion';
  import type { IconName } from '../lib/icons';
  import CardFace from '../lib/CardFace.svelte';
  import Tile from '../lib/Tile.svelte';
  import { session, refreshMe } from '../lib/state.svelte';

  let { id }: { id: string } = $props();
  type O = { name: string; amount: string; app: string; site: string; owner: { username: string; avatar: string | null }; status: 'unpaid' | 'paid' | 'refunded'; expired: boolean; /** By the buyer; `still`: it can be taken back. */ cancelled?: boolean; still?: boolean; /** The shop. */ home: string; mine: boolean; own: boolean; /** 随机立减: up to this much, if paid now. */ promo?: string | null; /** What it came to. */ off?: string | null; /** Why nothing is taken off (worker/promo.ts, Say). */ noPromo?: string | null; back: string | null; via: 'drip' | 'ldc'; /** Takes LDC, straight to its own Credit app. */ ldc?: boolean; /** LDC that brings the 💧 I lack. */ topUp?: { need: string; gross: string } | null; canDispute: boolean; dispute: { reason: string; end: 'withdrawn' | 'refused' | 'refunded' | null; reply: string | null; due: string } | null };
  let o = $state<O | null>(null);
  let bad = $state<Oops | null>(null);
  let busy = $state(false);
  let msg = $state('');
  let button = $state<HTMLButtonElement>();
  const short = $derived(!!o && !!session.me?.user && Number(session.me.balance ?? 0) < Number(o.amount) && !o.own);
  const ERR: Record<string, string> = { balance: t('雨额不够'), frozen: t('有争议没还清，先不能付'), held: t('有一部分雨额因为争议冻结了，不够付'), expired: t('这笔订单过期了，回原来的站重新下单'), done: t('这笔已经付过了'), missing: t('这笔订单不在了'), card: t('卡号或 CVV 不对，或者这张卡现在不能付'), card_slow: t('这个网络试错太多次了，过一小时再试，或者登录付款'), card_day: t('今天用卡付满 {0} 雨额了，登录就能付', 50), card_once: t('单笔超过 {0} 雨额，要登录付', 20), off: t('这家店现在不收 LDC 了'), own: t('不能付给自己'), too_many: t('这笔试太多次了，回原来的站重新下单'), changed: t('要付的数变了，看一眼新的再点'), unpaid: t('你有太多转入没付，过一会儿再来') };

  // How to pay. The buyer's pick stands; until then, whatever works right now.
  type Way = 'drip' | 'ldc' | 'topup';
  let picked = $state<Way | null>(null);
  let more = $state(false);
  const user = $derived(!!session.me?.user);
  const ways = $derived.by(() => {
    if (!o) return [];
    const w: { id: Way; icon: IconName; tint: string; name: string; sub: string; off?: boolean }[] = [];
    w.push({ id: 'drip', icon: 'drop', tint: '#0a84ff', name: t('雨额'), off: short, sub: !user ? (byCard ? t('用户名加 CVV 就能付') : t('要先登录')) : short ? t('你有 {0}，不够付', session.me!.balance) : t('你有 {0}', session.me!.balance) });
    if (o.ldc && !o.own) w.push({ id: 'ldc', icon: 'card', tint: '#34c759', name: 'LDC', sub: t('去 Credit 付，直接到收款人的号') });
    // Seldom wanted where LDC goes straight there.
    if (o.topUp && (more || !o.ldc)) w.push({ id: 'topup', icon: 'swap', tint: '#ff9500', name: t('LDC 换成雨额再付'), sub: t('补 {0} 雨额，要付 {1} LDC（含 Credit 手续费）', o.topUp.need, o.topUp.gross) });
    return w;
  });
  const way = $derived<Way>(ways.find((w) => w.id === picked && !w.off)?.id ?? (user && !short ? 'drip' : ways.find((w) => w.id !== 'drip')?.id ?? 'drip'));

  // 用卡付: what is on the card, without logging in. Only on Drip itself, never in a frame of some other page.
  const byCard = $derived(!!o && !user && !embedded && toCents(o.amount) <= 20_00);
  /** One lies on the other: the picked one in front, whole; of those behind only the top shows. */
  const deck = $derived(user ? ways.filter((w) => w.id !== 'topup') : []);
  let who = $state(''), code = $state('');
  async function payCard() {
    if (busy || !o) return;
    if (!who.trim() || !/^\d{6}$/.test(code)) { msg = !who.trim() ? t('写上用户名或卡号') : t('CVV 是 6 位数字，在卡的背面'); shake(button); return; }
    busy = true; msg = '';
    try {
      const r = await api<{ back: string; off?: string | null; noPromo?: string | null }>(`/pay/${id}/card`, { body: { who: who.trim(), cvv: code } });
      code = ''; fresh = true; o.off = r.off; o.noPromo = r.noPromo; o.status = 'paid'; o.mine = true; o.back = r.back;
      setTimeout(() => location.assign(r.back), r.off || r.noPromo ? 3600 : 1600);
    } catch (e) { code = ''; msg = (e instanceof ApiError && ERR[e.code]) || t('没连上。先刷新看看付没付成，再试'); shake(button); }
    finally { busy = false; }
  }

  // The number of my own Credit order: it shows that I paid, logged in or not.
  const LEG = () => `drip.leg.${id}`, GONE = () => `drip.gone.${id}`;
  const leg = () => { try { return localStorage.getItem(LEG()); } catch { return null; } };
  let asked = $state(false);
  async function away(path: 'ldc' | 'topup') {
    if (busy || !o) return;
    busy = true; msg = '';
    try {
      const r = await api<{ id: string; action: string; fields: Record<string, string> }>(`/pay/${id}/${path}`, { body: path === 'topup' ? { gross: o.topUp!.gross } : {} });
      try { if (path === 'ldc') localStorage.setItem(LEG(), r.id); sessionStorage.setItem(GONE(), '1'); } catch {}
      if (demo.on) { busy = false; await load(); return; }
      const f = document.createElement('form');
      f.method = 'POST'; f.action = r.action;
      for (const [name, value] of Object.entries(r.fields)) f.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
      document.body.append(f); f.submit();
      // Still busy: this page is leaving. If the back button brings it up again, it asks what became of the payment.
    } catch (e) {
      busy = false; msg = (e instanceof ApiError && ERR[e.code]) || t('没连上，再试一次'); shake(button);
      if (e instanceof ApiError && ['changed', 'done', 'off', 'expired'].includes(e.code)) load();
    }
  }
  /** Back from Credit: it may take a moment until it says so. */
  async function followUp() {
    let was: string | null = null;
    try { was = sessionStorage.getItem(GONE()); sessionStorage.removeItem(GONE()); } catch {}
    if (!was || !o) return;
    busy = false;
    // Drip may have heard of it before the buyer is back.
    asked = o.status === 'unpaid';
    for (let i = 0; i < 6 && o.status === 'unpaid'; i++) {
      if (i) await new Promise((ok) => setTimeout(ok, 2200));
      const r = await api<{ status: string }>(`/pay/${id}/check`, { body: {} }).catch(() => null);
      if (r?.status === 'paid') { await Promise.all([load(), refreshMe()]); break; }
    }
    asked = false;
    if ((o as O).status === 'paid') { fresh = true; const to = o.back; if (to) setTimeout(() => { if (!asking) location.assign(to); }, 1800); }
    else { await Promise.all([load(), refreshMe()]); msg = t('还没看到付款。付了的话，过几分钟刷新这个页面'); }
  }

  async function load() { const c = leg(); try { o = await api<O>(`/pay/${id}${c ? `?c=${c}` : ''}`); } catch (e) { if (!o) bad = oopsOf(e, 'order'); else msg = t('没连上，刷新再试'); } }
  onMount(() => {
    const shown = (e: PageTransitionEvent) => { if (e.persisted) { busy = false; followUp(); } };
    addEventListener('pageshow', shown);
    begin();
    return () => removeEventListener('pageshow', shown);
  });
  async function begin() { if (session.loading) await refreshMe(); await load(); await followUp(); if (o && o.status === 'unpaid' && session.me?.user && !o.own) { await mark(); if (o.status === 'unpaid' && !busy) load(); } }
  /** Just paid here: the sum rolls down to what it really cost. */
  let fresh = $state(false);
  /** Why nothing is taken off. Only where it is no secret (worker/promo.ts). */
  const WHY: Record<string, string> = { sponsor: t('这家店有随机立减，但钱是你出的，自己付不减自己'), seller: t('这家店有随机立减，但这是你自己的店，自己买不减'), had: t('今天的随机立减你已经用过了，明天再来'), small: t('这笔太小，够不到随机立减'), level: t('随机立减要 LINUX DO 1 级以上'), spent: t('今天的随机立减发完了') };
  const paid = $derived(o?.off ? money(toCents(o.amount) - toCents(o.off)) : o?.amount ?? '');

  let asking = $state(false);
  let reason = $state('');
  const day = (s: string) => new Date(s).toLocaleDateString(locale(), { month: 'numeric', day: 'numeric' });
  async function dispute(open: boolean) {
    if (busy) return;
    busy = true; msg = '';
    try { await api(`/pay/${id}/dispute`, open ? { body: { reason } } : { method: 'DELETE', body: {} }); asking = false; reason = ''; await load(); }
    catch { msg = t('没成功，刷新看看这笔的状态'); } finally { busy = false; }
  }

  /** Not wanted after all. It can be taken back until the order would have run out. */
  async function cancel(undo = false) {
    if (busy || !o) return;
    busy = true; msg = '';
    try { await api(`/pay/${id}/cancel`, { body: { undo } }); await load(); }
    catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || t('没连上，再试一次'); if (e instanceof ApiError) await load(); }
    finally { busy = false; }
  }

  async function pay() {
    if (busy || !o) return;
    busy = true; msg = '';
    try {
      await Promise.race([mark(), new Promise((ok) => setTimeout(ok, 2500))]);
      const r = await api<{ back: string; balance: string; off?: string | null; noPromo?: string | null }>(`/pay/${id}`, { body: {} });
      if (session.me) session.me.balance = r.balance;
      fresh = true; o.off = r.off; o.noPromo = r.noPromo; o.status = 'paid'; o.mine = true; o.back = r.back;
      setTimeout(() => { if (!asking) location.assign(r.back); }, r.off ? 3600 : 1600);
    } catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || t('没连上。先刷新看看付没付成，再试'); shake(button); }
    finally { busy = false; }
  }
</script>

{#snippet no()}<button class="link no" disabled={busy} onclick={() => cancel()}>{t('取消')}</button>{/snippet}
{#if bad}
  <Oops_ oops={bad} retry={() => { bad = null; load(); }} />
{:else}
<main class="page">
  {#if !o}
    <div class="bone" style="height: 340px" aria-busy="true"></div>
  {:else}
    <section class="card pane">
      {#if avatar(o.owner.avatar, 96)}<img src={avatar(o.owner.avatar, 96)} alt="" width="56" height="56" />{/if}
      <h1 class="title2">{o.app}</h1>
      <p class="footnote">{t('{0} · 收款人 @{1}', o.site, o.owner.username)}</p>
      {#if o.off}
        <span class="off" in:scale={{ start: 0.3, duration: dur(fresh ? 620 : 0), delay: dur(120), easing: backOut }}><Icon icon="gift" size={14} /> {t('随机立减')} <Amount value={o.off} /></span>
        <div class="sum"><Amount value={paid} size={52} tween from={fresh ? o.amount : undefined} /></div>
        <s class="footnote">{t('原价 {0}', o.amount)}</s>
      {:else}<div class="sum"><Amount value={o.amount} size={52} unit={o.status === 'unpaid' ? (way === 'ldc' ? 'ldc' : 'drip') : o.via} /></div>{/if}
      <p class="subhead">{o.name}</p>
      {#if o.status === 'paid'}
        <p class="done"><Icon icon="check" size={14} /> {o.mine ? (o.off ? t('付好了，立减已退回你的雨额') : t('付好了')) : t('这笔已经付过了')}</p>
        {#if o.mine && !o.off && o.noPromo && WHY[o.noPromo]}<p class="footnote">{WHY[o.noPromo]}</p>{/if}
        {#if o.back}<a class="btn btn-dark" href={o.back}>{t('回到 {0}', new URL(o.back).host)}</a>{/if}
        {#if o.via === 'ldc' && o.mine}<p class="footnote">{t('付的是 LDC，直接到了收款人的 Credit。有问题去 Credit 的订单里发起争议。')}</p>{/if}
        {#if o.dispute}
          <div class="say">
            <span class="headline">{o.dispute.end === null ? t('争议中') : o.dispute.end === 'refused' ? t('卖家拒绝了争议') : t('争议已撤销')}</span>
            <span class="subhead">{t('原因：')}<span class="copy">{o.dispute.reason}</span></span>
            {#if o.dispute.reply}<span class="subhead">{t('卖家：')}<span class="copy">{o.dispute.reply}</span></span>{/if}
            {#if o.dispute.end === null}<span class="footnote">{o.mine ? t('卖家 {0} 前没处理，就自动退给你。', day(o.dispute.due)) : t('{0} 前没处理，会自动退给买家。', day(o.dispute.due))}</span>{/if}
          </div>
          {#if o.mine && o.dispute.end === null}<button class="btn btn-plain" disabled={busy} onclick={() => dispute(false)}>{t('解决了，撤销争议')}</button>{/if}
        {/if}
        {#if o.canDispute}
          {#if asking}
            <textarea bind:value={reason} maxlength="200" rows="3" placeholder={t('哪里有问题？卖家会看到')} aria-label={t('争议原因')}></textarea>
            <button class="btn btn-red" disabled={busy || !reason.trim()} onclick={() => dispute(true)}>{t('发起争议')}</button>
          {:else}<button class="link" onclick={() => (asking = true)}>{t('东西没给或不对？发起争议')}</button>{/if}
        {/if}
      {:else if o.status === 'refunded'}<p class="done">{t('已退款')}</p>
      {:else if o.cancelled}
        <p class="done" role="status">{t('取消了，没有扣钱')}</p>
        <a class="btn btn-dark" href={o.home}>{t('回到 {0}', o.site)}</a>
        {#if o.still}<button class="link" bind:this={button} disabled={busy} onclick={() => cancel(true)}>{t('点错了，接着付')}</button>{/if}
        {#if leg()}<p class="footnote">{t('刚才要是已经在 Credit 付了，这笔还是算付好。')}</p>{/if}
      {:else if o.expired}<p class="footnote">{t('这笔订单过期了，回原来的站重新下单。')}</p>
      {:else if asked}
        <p class="done wait" role="status"><i class="spin"></i>{t('在问 Credit 付好没有…')}</p>
      {:else if !session.loading}
        {#if deck.length}
          <div class="deck" role="radiogroup" aria-label={t('怎么付')} style:--n={deck.length - 1}>
            {#each deck as w (w.id)}
              <button class={['pick', { front: w.id === (way === 'topup' ? 'drip' : way), off: w.off }]} role="radio" aria-checked={way === w.id} aria-label="{w.name}，{w.sub}" disabled={w.off || busy} onclick={() => { picked = w.id; msg = ''; }}>
                {#if w.id === 'drip'}<CardFace tier={session.me!.card?.tier ?? 'drip'} face={session.me!.card?.face} name={session.me!.user!.username} number={session.me!.card?.number} />{#if w.off}<span class="lack">{t('还差 {0}', money(toCents(o.amount) - toCents(session.me!.balance ?? '0')))}</span>{/if}
                {:else}<span class="ldc"><b>LDC</b><span>{t('去 Credit 付，直接到收款人的号')}</span></span>{/if}
              </button>
            {/each}
          </div>
          <p class="have">{t('余额')} <Amount value={session.me!.balance ?? '0.00'} /></p>
        {/if}
        {#if user ? ways.some((w) => w.id === 'topup') : ways.length > 1}
          <div class="ways" role="radiogroup" aria-label={t('怎么付')}>
            {#each user ? ways.filter((w) => w.id === 'topup') : ways as w (w.id)}
              <button class={['way', { on: way === w.id }]} role="radio" aria-checked={way === w.id} disabled={w.off || busy} onclick={() => { picked = w.id; msg = ''; }} transition:slide={unfold()}>
                <Tile icon={w.icon} tint={w.tint} /><span class="grow"><span>{w.name}</span><span class="footnote">{w.sub}</span></span>
                <span class="dot">{#if way === w.id}<span in:scale={{ start: 0.2, duration: dur(320), easing: backOut }}><Icon icon="check" size={13} /></span>{/if}</span>
              </button>
            {/each}
          </div>
        {/if}
        {#if o.ldc && o.topUp && !more}<button class="link" onclick={() => (more = true)}>{t('还有别的付法')}</button>{/if}
        {#if way === 'drip'}
          {#if byCard}
            <form class="bycard" onsubmit={(e) => { e.preventDefault(); payCard(); }}>
              <label><span>{t('用户名或卡号')}</span><input bind:value={who} maxlength="60" autocapitalize="off" autocomplete="off" spellcheck="false" /></label>
              <label><span>CVV</span><input class="num" bind:value={code} inputmode="numeric" maxlength="6" autocomplete="off" placeholder="••••••" /></label>
              <button class="btn btn-dark" bind:this={button} disabled={busy}>{busy ? t('在付…') : t('用卡付 {0} 雨额', o.amount)}</button>
            </form>
            <a class="link" href={loginUrl()}>{t('用 LINUX DO 登录后付款')}</a>
          {:else if !user}<a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录后付款')}</a>
          {:else if short}<a class="btn btn-dark" href="/wallet">{t('去转入')}</a>
          {:else}
            {#if o.promo}<span class="off may" in:scale={{ start: 0.7, duration: dur(420), easing: backOut }}><Icon icon="gift" size={14} /> {t('今天随机立减，最高')} <Amount value={o.promo} /></span>{:else if o.noPromo && WHY[o.noPromo]}<p class="footnote">{WHY[o.noPromo]}</p>{/if}
            <button class="btn btn-dark" bind:this={button} disabled={busy} onclick={pay}>{busy ? t('在付…') : t('确认付款')}</button>
          {/if}
          {@render no()}
          <p class="footnote">{o.own ? t('这是你自己的应用，付了余额不变，适合试一下。') : t('雨额直接付给收款人。有问题，7 天内可以在这个页面发起争议。')}</p>
        {:else if way === 'ldc'}
          <button class="btn btn-dark" bind:this={button} disabled={busy} onclick={() => away('ldc')}>{busy ? t('在去 Credit…') : t('去 Credit 付 {0} LDC', o.amount)}</button>
          {@render no()}
          <p class="footnote">{t('LDC 不经过 Drip。付完会自己回来，有问题在 Credit 里发起争议。')}</p>
        {:else}
          <button class="btn btn-dark" bind:this={button} disabled={busy} onclick={() => away('topup')}>{busy ? t('在去 Credit…') : t('去 Credit 付 {0} LDC', o.topUp!.gross)}</button>
          {@render no()}
          <p class="footnote">{t('先换成你的雨额，到账就自动付掉这笔。要是订单那时过期了，雨额留在你这里。')}</p>
        {/if}
      {/if}
      {#if msg}<p class="footnote bad" role="status">{msg}</p>{/if}
    </section>
  {/if}
</main>
{/if}

<style>
  .card { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 32px 20px 24px; border-radius: 28px; text-align: center; max-width: 420px; margin: 0 auto; }
  .card img { border-radius: 50%; }
  .card p { margin: 0; overflow-wrap: anywhere; }
  .card .btn { width: 100%; margin-top: 16px; }
  .sum { margin: 14px 0 2px; }
  .off { display: inline-flex; align-items: center; gap: 6px; margin-top: 12px; padding: 6px 14px; border-radius: 16px; font-size: 15px; font-weight: 700; color: #fff; background: linear-gradient(170deg, #ff5b45, #e5352b); box-shadow: 0 6px 16px rgba(229, 53, 43, 0.3); }
  .off :global(.drop) { filter: brightness(0) invert(1); }
  .off + .sum { margin-top: 6px; }
  .may { color: var(--red); background: color-mix(in srgb, var(--red) 13%, transparent); box-shadow: none; }
  .may :global(.drop) { filter: none; }
  .done { display: inline-flex; align-items: center; gap: 6px; margin-top: 12px; font-weight: 600; }
  .say { display: flex; flex-direction: column; gap: 4px; width: 100%; margin-top: 16px; padding: 14px 16px; border-radius: 16px; background: var(--fill); text-align: left; overflow-wrap: anywhere; }
  .ways { display: flex; flex-direction: column; gap: 8px; width: 100%; margin-top: 18px; }
  .way { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 60px; padding: 9px 14px; border-radius: 18px; background: var(--fill); text-align: left; box-shadow: inset 0 0 0 0 var(--blue); transition: box-shadow 0.25s ease, transform 0.35s cubic-bezier(0.3, 1.6, 0.5, 1), opacity 0.25s ease; }
  .way.on { box-shadow: inset 0 0 0 2px var(--blue); }
  .way:active { transform: scale(0.98); }
  .way:disabled { opacity: 0.45; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .dot { flex: none; display: grid; place-items: center; width: 24px; height: 24px; border-radius: 50%; box-shadow: inset 0 0 0 1.5px var(--label3, var(--label2)); color: #fff; }
  .on .dot { background: var(--blue); box-shadow: none; }
  .dot span { display: grid; }
  .deck { position: relative; width: 100%; max-width: 340px; margin-top: 20px; }
  .deck::before { content: ''; display: block; padding-top: calc(100% / 1.586 + var(--n) * 58px); }
  .pick { position: absolute; left: 0; right: 0; top: 0; aspect-ratio: 1.586; border-radius: var(--r-bank); overflow: hidden; text-align: left; box-shadow: 0 -2px 14px rgba(0, 0, 0, 0.18); transition: transform 0.5s cubic-bezier(0.3, 1.25, 0.4, 1), filter 0.25s ease; }
  .pick.front { z-index: 2; transform: translateY(calc(var(--n) * 58px)); }
  .pick:not(.front):not(:disabled):active { transform: translateY(-4px); }
  .pick.off { filter: grayscale(0.85) brightness(0.8); }
  .lack { position: absolute; right: 16px; top: 13px; padding: 3px 11px; border-radius: 13px; background: rgba(0, 0, 0, 0.6); color: #fff; font-size: 14px; font-weight: 600; }
  .have { display: flex; align-items: baseline; justify-content: center; gap: 6px; margin-top: 12px !important; font-weight: 600; }
  .link.no { min-width: 88px; margin-top: 0; color: var(--label2); }
  .ldc { position: absolute; inset: 0; display: flex; flex-direction: column; justify-content: space-between; padding: 16px 20px; color: #fff; background: #14523f; font-size: 14px; }
  .ldc b { font-size: 17px; line-height: 1.3; }
  .bycard { width: 100%; margin-top: 18px; display: flex; flex-direction: column; gap: 8px; }
  .bycard label { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 16px; border-radius: 16px; background: var(--fill); }
  .bycard input { flex: 1; min-width: 0; height: 48px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  .bycard label:focus-within { box-shadow: inset 0 0 0 2px var(--blue); }
  .bycard .num { letter-spacing: 0.12em; }
  .bycard .btn { margin-top: 8px; }
  a.link { display: inline-flex; align-items: center; }
  .wait { gap: 10px; min-height: 50px; }
  .spin { width: 18px; height: 18px; border-radius: 50%; border: 2.5px solid var(--fill); border-top-color: var(--blue); animation: spin 0.8s linear infinite; }
  @keyframes spin { to { transform: rotate(1turn); } }
  .link { min-height: 44px; margin-top: 4px; color: var(--blue); font-size: 15px; }
  textarea { width: 100%; margin-top: 12px; padding: 12px 14px; border: 0; border-radius: 16px; background: var(--fill); font: inherit; resize: vertical; }
  .bad { color: var(--red); }
</style>
