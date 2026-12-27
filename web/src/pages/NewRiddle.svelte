<script lang="ts">
  // Sending with a 判定器: pick one, say how much, fill in what it asks for. Writing one is elsewhere (Write.svelte).
  import { t } from '../lib/i18n.svelte';
  import { onMount, untrack } from 'svelte';
  import { slide } from 'svelte/transition';
  import Amount from '../lib/Amount.svelte';
  import Icon from '../lib/Icon.svelte';
  import Menu from '../lib/Menu.svelte';
  import Tile from '../lib/Tile.svelte';
  import Code from '../lib/Code.svelte';
  import Dress from '../lib/Dress.svelte';
  import Params from '../lib/Params.svelte';
  import RefereeCard from '../lib/RefereeCard.svelte';
  import Coin from '../lib/Coin.svelte';
  import { inPoints, type Points } from '../lib/points';
  import { shake, unfold } from '../lib/motion';
  import { api, ApiError, money, toCents } from '../lib/api';
  import { LANGS, type Lang } from '../lib/contest';
  import { awaited, formOf, keysOf, shown, valuesOf, type Form, type Problem, type Referee, type RefereePage } from '../lib/riddle';
  import type { Cover } from '../lib/cover';
  import { session, refreshMe, go } from '../lib/state.svelte';
  let { start }: { start: string | null } = $props();

  let r = $state<RefereePage | null>(null), form = $state<Form>({}), choices = $state<{ name: string; items: Referee[] }[] | null>(null), up = $state<boolean | null>(null), lost = $state('');
  let title = $state(''), note = $state(''), total = $state('10'), ttl = $state<'1' | '6' | '24' | '72' | '168'>('24'), level = $state<'0' | '1' | '2' | '3'>('0'), pub = $state(true), topic = $state(''), cover = $state<Cover>('red'), link = $state(''), linkBad = $state('');
  let currency = $state('drip'), coin = $state<Points | null>(null), everyone = $state(false), page = $state(''), pageAuto = $state(false);
  /** Its page has no address that can be shown: the HTML is with us, or it follows from the form. */
  const brings = $derived(!!r && typeof r.decl.page !== 'string' && (!!r.decl.page || r.page));
  const k = $derived(coin?.step ?? 1), word = $derived(coin?.unit ?? '');
  const show = (n: number) => (coin ? `${inPoints(n, coin.step)} ${coin.unit}` : money(n));
  let noted = false;
  const HOURS = [1, 6, 24, 72, 168] as const;
  async function choose(id: string) {
    lost = ''; currency = 'drip';
    try {
      const x = await api<RefereePage>(`/referees/${id}`), k = x.decl.rules, d = k?.deadline, h = d ? d.value * ({ minutes: 1 / 60, hours: 1, days: 24 })[d.unit] : 24;
      r = x; form = formOf(x.decl.params); title = k?.title ?? x.name; if (!noted) note = k?.note ?? '';
      page = typeof x.decl.page === 'string' ? x.decl.page : ''; pageAuto = k?.pageAutoOpen ?? (!x.decl.page && x.page);
      if (k?.total?.default) total = money(k.total.default); else if (k?.total?.min && toCents(total) < k.total.min) total = money(k.total.min);
      ttl = String(HOURS.find((y) => y >= h) ?? 168) as typeof ttl;
      got = null; tried = null;
    } catch { lost = t('这个判定器用不了了，换一个'); list(); }
  }
  async function list() {
    if (choices) return;
    const of = (tab: string) => api<{ items: Referee[] }>(`/referees?tab=${tab}&sort=top`).then((x) => x.items, () => []);
    const [mine, picked, all] = await Promise.all([of('mine'), of('picked'), of('all')]), seen = new Set<string>(), once = (l: Referee[], n: number) => l.filter((x) => !x.down && !seen.has(x.id) && seen.add(x.id)).slice(0, n);
    choices = [{ name: t('我的##judges'), items: once(mine, 4) }, { name: t('精选'), items: once(picked, 6) }, { name: t('大家在用的'), items: once(all, 6) }].filter((x) => x.items.length);
  }
  onMount(async () => { if (start) choose(start); else list(); try { up = (await api<{ open: boolean }>('/riddles/ready')).open; } catch {} });

  const cents = $derived(toCents(total)), bal = $derived(Math.round(Number(session.me?.balance ?? 0) * 100)), topicId = $derived(Number(/\/t\/(?:[^/\s]+\/)?(\d+)/.exec(topic)?.[1] ?? 0) || null);
  // What the code makes of the form: asked for once nobody has typed for a moment, and not twice for the same.
  type Fill = { problems: Problem[]; hints?: Record<string, string>; warnings?: Record<string, string>; summary?: string[] };
  let got = $state<Fill | null>(null), asking = $state(false), turn = 0, sending = false;
  const body = $derived(r ? { referee: r.id, title: title.trim() || r.name, total: cents > 0 ? money(cents) : '', params: valuesOf(shown(r.decl.params, form), form, k), keys: keysOf(shown(r.decl.params, form), form), ...(coin ? { currency: 'points', points: coin.id } : {}) } : null), key = $derived(JSON.stringify(body));
  const empty = $derived(r ? shown(r.decl.params, form).filter((p) => p.required !== false && p.type !== 'switch' && p.default === undefined && !(p.key in (body?.params ?? {})) && !(p.key in (body?.keys ?? {}))).map((p) => p.label) : []);
  $effect(() => {
    key; const n = ++turn;
    if (!r || !(cents > 0) || empty.length || up === false || (!r.decl.check && !r.decl.explain)) { got = null; return; }
    const h = setTimeout(async () => {
      if (sending) return;
      asking = true;
      try { const x = await api<{ id?: string; problems?: Problem[] }>('/riddles/fill', { body: untrack(() => body)! }), y = x.id ? await awaited<Fill>(api, x.id, () => n === turn) : (x as Fill); if (n === turn && y) got = y; } catch {} finally { if (n === turn) asking = false; }
    }, 700);
    return () => clearTimeout(h);
  });
  let input = $state(''), lang = $state<Lang>('py'), trying = $state(false), tried = $state<null | { err?: string; why?: string; message?: string | null; added?: number; settled?: boolean; view?: string | null; own?: string | null; logs?: string[]; problems?: Problem[] }>(null), tryErr = $state('');
  async function tryIt() {
    if (trying || !input.trim() || !body) return;
    trying = true; tryErr = ''; const n = ++turn;
    try { const x = await api<{ id?: string; problems?: Problem[] }>('/riddles/try', { body: { ...body, input, ...(r!.takes === 'code' ? { lang } : {}) } }); if (x.problems) got = x as Fill; else tried = await awaited(api, x.id!, () => n === turn); if (!x.problems && !tried && n === turn) tryErr = t('判题机没回话，等会再试'); }
    catch (e) { tryErr = e instanceof ApiError && e.code === 'no_judge' ? t('判题机现在不在线') : t('没成功，再试一次'); } finally { trying = false; }
  }
  const problem = $derived(up === false ? t('判题机现在不在线，发不了') : !r ? t('先挑一个判定器') : !(cents > 0) ? t('先填个总额') : coin && !coin.account ? t('先填 {0} 的密钥', coin.host) : coin && cents % coin.step ? t('奖池要是 {0} 的整数倍', show(coin.step)) : !coin && cents > bal ? t('雨额不够，还差 {0}', money(cents - bal)) : empty.length ? t('还没填：{0}', empty.join(t('、'))) : !title.trim() ? t('起个名字') : got?.problems.length ? got.problems[0].message : linkBad ? linkBad : topic.trim() && !topicId ? t('帖子链接认不出来') : '');
  let busy = $state(false), err = $state(''), last = { form: '', trial: '', id: '' }, button = $state<HTMLButtonElement>();
  async function submit() {
    if (problem || busy || !body) return;
    busy = sending = true; err = ''; turn++;
    const rest = { title: body.title, note, total: body.total, ttlHours: Number(ttl), minLevel: Number(level), public: pub, topicId, cover, link, page: page.trim() || (brings ? true : null), pageAuto, raise: everyone && !!r?.decl.raise && !coin, ...(coin ? { currency: 'points', points: coin.id } : {}) }, now = JSON.stringify([body, rest]);
    try {
      // The same again after a lost answer is the same 红包.
      if (now !== last.form) {
        const x = await api<{ id?: string; problems?: Problem[] }>('/riddles/open', { body }), y = x.id ? await awaited<{ ok?: boolean; problems?: Problem[] }>(api, x.id) : x;
        if (!y) { err = t('判题机没回话，等会再试'); return; }
        if (y.problems?.length) { got = { problems: y.problems }; shake(button); return; }
        last = { form: now, trial: x.id!, id: crypto.randomUUID() };
      }
      const z = await api<{ code: string }>('/riddles', { body: { ...rest, trial: last.trial, requestId: last.id } }); refreshMe(); go(`/r/${z.code}`);
    } catch (x) {
      const c = x instanceof ApiError ? x.code : '';
      if (c === 'late' || c === 'link') last.form = '';
      err = ({ balance: coin ? t('你在 {0} 的余额不够，要算上别的还没发完的', coin.host) : t('雨额不够'), no_key: t('密钥不对了，换一个'), points_down: t('{0} 没回答，等会再试', coin?.host ?? ''), no_points: t('这种积分站长刚关了'), held: t('有一部分雨额因为争议冻结了，去雨额页看看'), frozen: t('有争议没还清，先不能发红包'), banned: t('你的号被站长封了'), no_judge: t('判题机现在不在线，发不了'), link: t('这个链接有人用了，换一个'), not_yet: t('这个功能还没对你开放'), missing: t('这个判定器用不了了，换一个') } as Record<string, string>)[c] ?? t('没发出去，再试一次');
      shake(button);
    } finally { busy = sending = false; }
  }
</script>

{#if !r}
  {#if lost}<p class="footnote bad" role="status">{lost}</p>{/if}
  <p class="footnote top">{t('挑一个判定器，它决定谁能拿、拿多少。')} <a class="blue" href="/judges">{t('去判定器广场看看')}</a>{#if session.me?.features?.includes('write')} · <a class="blue" href="/judges/new">{t('自己写一个')}</a>{/if}</p>
  {#if choices === null}<div class="list" aria-busy="true"><div class="bone" style="height: 128px; border-radius: 22px"></div></div>
  {:else}{#each choices as g (g.name)}<h2 class="section-head">{g.name}</h2><div class="list">{#each g.items as x (x.id)}<RefereeCard r={x} onpick={() => choose(x.id)} />{/each}</div>{:else}<p class="subhead">{t('还没有能用的判定器。')}</p>{/each}{/if}
{:else}
<div class="cols">
  <div class="col">
    <div class="group picked"><div class="row"><Tile icon="terminal" tint="#5e5ce6" /><span class="grow"><b>{r.name}</b><span class="footnote">{r.author.username}{t(' · 第 {0} 版', r.n)}</span></span><a class="small" href="/judges/{r.id}">{t('看代码')}</a><button type="button" class="small" onclick={() => { r = null; list(); }}>{t('换一个')}</button></div>
      {#if r.about}<p class="footnote about">{r.about}</p>{/if}</div>
    <label class="sum group"><span class="footnote">{t('奖池')}</span><span class="big"><input inputmode="decimal" aria-label={t('奖池')} bind:value={total} style="width:{Math.max(1, total.length) + 0.15}ch" autocomplete="off" />{#if coin}<span class="footnote">{coin.unit}</span>{:else}<span class="drop"></span>{/if}</span></label>
    {#if r.decl.points || r.decl.raise}<div class="group">
      {#if r.decl.points}<Coin bind:currency bind:coin />{/if}
      {#if r.decl.raise && !coin}<label class="row" transition:slide={unfold()}><Tile icon="plus" tint="#ff9500" /><span class="grow">{t('大家都能加注')}<span class="footnote">{t('谁都能往奖池里加，没发完的归你。你自己随时能加')}</span></span><input type="checkbox" class="switch" bind:checked={everyone} /></label>{/if}</div>{/if}
    {#if r.decl.params.length}<h2 class="section-head">{t('变量')}{#if asking}<span class="footnote aside">{t('在算…')}</span>{/if}</h2>
      <Params list={r.decl.params} never={r.decl.never} bind:form unit={word} problems={got?.problems} hints={got?.hints} warnings={got?.warnings} />{/if}
    {#if got?.summary?.length}<div class="group facts" transition:slide={unfold()}>{#each got.summary as s}<p>{s}</p>{/each}</div>{/if}
    <h2 class="section-head">{t('先试一次')}</h2>
    <div class="group">
      {#if r.takes === 'code'}<div class="row"><span class="grow">{t('交一段代码')}</span><Menu label={t('语言')} bind:value={lang} options={LANGS} /></div><Code bind:value={input} max={65536} rows={4} ontoobig={() => {}} label={t('试着交')} />{/if}
      <div class="row">{#if r.takes === 'text'}<input class="box left" bind:value={input} maxlength="200" aria-label={t('试着交')} placeholder={r.decl.rules?.prompt ?? t('交点什么试试')} onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); tryIt(); } }} />{:else}<span class="grow"></span>{/if}<button type="button" class="small go" disabled={trying || !input.trim() || !(cents > 0) || !!empty.length} onclick={tryIt}>{trying ? t('在跑…') : t('跑一下')}</button></div>
      {#if tried}<div class="out" transition:slide={unfold()}>{#if tried.err}<b class="bad">{t('代码出错了')}</b><pre class="code copy">{tried.err}</pre>{:else}<b class={{ good: (tried.added ?? 0) > 0 }}>{tried.why ? t('程序没跑成') : (tried.added ?? 0) > 0 ? t('会给 {0}', show(tried.added!)) : t('没给钱')}{tried.settled ? t('，然后结算') : ''}</b>{#if tried.message}<span>{tried.message}</span>{/if}{#if tried.view}<span class="footnote">{t('大家看到：{0}', tried.view)}</span>{/if}{#if tried.own}<span class="footnote">{t('他自己看到：{0}', tried.own)}</span>{/if}{/if}{#if tried.logs?.length}<pre class="code copy">{tried.logs.join('\n')}</pre>{/if}</div>{/if}
    </div>
    <p class={['footnote under', { bad: tryErr }]} role="status">{tryErr || t('假装有个人第一次来交，不发钱，也不留记录。')}</p>
  </div>
  <div class="col">
    <div class="group">
      <label class="row"><Tile icon="mail" tint="#e5473b" /><span class="k">{t('名字')}</span><input class="box" bind:value={title} maxlength="40" /></label>
      <textarea rows="4" bind:value={note} oninput={() => (noted = true)} maxlength="2000" aria-label={t('说明')} placeholder={t('告诉大家怎么玩，可以不写。能用 Markdown')}></textarea>
    </div>
    <div class="group">
      <Dress bind:cover bind:link bind:problem={linkBad} bind:page bind:pageAuto {brings} />
      <label class="row"><Tile icon="grid" tint="#5e5ce6" /><span class="grow">{t('出现在广场')}</span><input type="checkbox" class="switch" bind:checked={pub} /></label>
      <div class="row"><Tile icon="lock" tint="#30b0c7" /><span class="k">{t('谁能参加')}</span><Menu label={t('谁能参加')} bind:value={level} options={[['0', t('所有人')], ['1', t('{0} 级以上', 1)], ['2', t('{0} 级以上', 2)], ['3', t('{0} 级以上', 3)]]} /></div>
      <div class="row"><Tile icon="back" tint="#af52de" /><span class="k">{t('多久后结束')}</span><Menu label={t('多久后结束')} bind:value={ttl} options={[['1', t('1 小时')], ['6', t('6 小时')], ['24', t('1 天')], ['72', t('3 天')], ['168', t('7 天')]]} /></div>
      <label class="row"><Tile icon="link" tint="#007aff" /><span class="k">{t('帖子')}</span><input class="box" bind:value={topic} inputmode="url" placeholder={t('可选：linux.do/t/… 帖子链接')} /></label>
    </div>
    <button class="btn send" bind:this={button} disabled={!!problem || busy} onclick={submit}>{busy ? t('在发…') : t('塞进红包')}</button>
    <p class={['footnote status', { bad: err }]} role="status">{#if err || problem}{err || problem}{:else if coin}{t('有人赢到才从你在 {0} 的账户扣，先留够', coin.host)}{:else}{t('没发完的会退回来。发完雨额还剩')} <Amount value={money(bal - cents)} />{/if}</p>
    {#if r.decl.network}<p class="footnote status">{t('判定时会问别的网站，对方没回答就判不了。')}</p>{/if}
    {#if !r.own}<p class="footnote status">{t('谁拿多少由 {0} 写的代码说了算，Drip 没审过。他自己不能领你这个红包。', r.author.username)}</p>{/if}
  </div>
</div>{/if}

<style>
  .top { margin: 0 0 8px; } .blue { color: var(--blue); } .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); gap: 14px; }
  .group + .group { margin-top: 16px; } .k { flex: none; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .aside { margin-left: 8px; }
  .about { margin: -2px 16px 14px; } .sum { display: flex; flex-direction: column; align-items: center; margin-top: 16px; padding: 14px 16px 16px; cursor: text; } .big { display: flex; align-items: baseline; font-size: 52px; line-height: 1.1; font-weight: 600; letter-spacing: -0.03em; } .big input { max-width: 78vw; padding: 0; border: 0; outline: none; background: transparent; font: inherit; letter-spacing: inherit; text-align: center; }
  .facts { padding: 12px 16px; } .facts p { margin: 2px 0; font-size: 15px; }
  .box { flex: 1; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; } .left { text-align: left; }
  textarea { display: block; width: 100%; padding: 14px 16px; border: 0; border-top: 0.5px solid var(--sep); outline: none; background: transparent; color: var(--label); font: inherit; line-height: 1.5; resize: vertical; } .group > :global(textarea.code) { border-top: 0.5px solid var(--sep); }
  .small { flex: none; display: inline-flex; align-items: center; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; } .small[disabled] { opacity: 0.45; } .go { color: #fff; background: var(--blue-fill); }
  .out { display: flex; flex-direction: column; gap: 4px; padding: 0 16px 14px; } pre { margin: 0; font-size: 13px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 200px; overflow: auto; }
  .under { margin: 8px 16px 18px; } .bad { color: var(--red); } .good { color: light-dark(#1f8a3b, #30d158); }
  .send { width: 100%; margin-top: 20px; color: #fff; background: #e0453a; } .send[disabled] { opacity: 1; color: var(--label3); background: var(--fill); } .status { margin: 10px 0 0; text-align: center; }
  @media (max-width: 879px) { .col + .col { margin-top: 20px; } }
</style>
