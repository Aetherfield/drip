<script lang="ts">
  // 游戏, for the one who makes it: the code that decides, the page that shows it, a try, and what is in the pot.
  import { t } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import Amount from '../lib/Amount.svelte';
  import Code from '../lib/Code.svelte';
  import Icon from '../lib/Icon.svelte';
  import Md from '../lib/Md.svelte';
  import Menu from '../lib/Menu.svelte';
  import Seg from '../lib/Seg.svelte';
  import Stepper from '../lib/Stepper.svelte';
  import Tile from '../lib/Tile.svelte';
  import TryGame from '../lib/TryGame.svelte';
  import { shake, unfold } from '../lib/motion';
  import { api, ApiError, loginUrl, money, toCents } from '../lib/api';
  import { bytesOf } from '../lib/contest';
  import { samples } from '../lib/game';
  import { session, refreshMe, go } from '../lib/state.svelte';

  const KEY = 'drip.newgame', SAMPLES = samples();
  type Draft = { title: string; about: string; source: string; page: string; open: boolean };
  const was = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Draft | null; } catch { return null; } })();
  const first: Draft = was ?? { title: SAMPLES[0].name, ...SAMPLES[0] };
  let title = $state(first.title), about = $state(first.about), source = $state(first.source), page = $state(first.page), open = $state(first.open);
  $effect(() => { const s = JSON.stringify({ title, about, source, page, open }); const h = setTimeout(() => { try { localStorage.setItem(KEY, s); } catch {} }, 600); return () => clearTimeout(h); });
  let undo = $state<Draft | null>(null);
  function use(x: (typeof SAMPLES)[number]) { undo = { title, about, source, page, open }; title = x.name; about = x.about; source = x.source; page = x.page; open = x.open; trying = 0; }
  let view = $state<'code' | 'page'>('code'), text = $state<'write' | 'look'>('write'), help = $state(false), trying = $state(0), msg = $state('');

  let total = $state('10'), count = $state(50);
  let ttl = $state<'1' | '6' | '24'>('6'), level = $state<'0' | '1' | '2' | '3'>('0'), pub = $state(true), topic = $state('');
  let up = $state<boolean | null>(null);
  onMount(async () => { try { up = (await api<{ open: boolean }>('/games/open')).open; } catch {} });
  const cents = $derived(toCents(total)), bal = $derived(Math.round(Number(session.me?.balance ?? 0) * 100));
  const topicId = $derived(Number(/\/t\/(?:[^/\s]+\/)?(\d+)/.exec(topic)?.[1] ?? 0) || null);
  const problem = $derived(
    up === false ? t('跑游戏的机器现在不在线，发不了')
    : !title.trim() ? t('起个名字')
    : !source.trim() ? t('还没写代码')
    : bytesOf(source) > 131072 ? t('代码最多 128 KB')
    : bytesOf(page) > 524288 ? t('页面最多 512 KB')
    : !(cents > 0) ? t('先填个总额')
    : cents < count ? t('奖池至少要够每人 0.01')
    : cents > bal ? t('雨额不够，还差 {0}', money(cents - bal))
    : topic.trim() && !topicId ? t('帖子链接认不出来') : '');
  let busy = $state(false), err = $state(''), last = { form: '', id: '' };
  let button = $state<HTMLButtonElement>();
  async function submit() {
    if (problem || busy) return;
    busy = true; err = '';
    const body = { title: title.trim(), about, source, page, open, total: money(cents), count, ttlHours: Number(ttl), minLevel: Number(level), public: pub, topicId }, form = JSON.stringify(body);
    if (form !== last.form) last = { form, id: crypto.randomUUID() };
    try {
      const r = await api<{ code: string }>('/games', { body: { ...body, requestId: last.id } });
      try { localStorage.removeItem(KEY); } catch {}
      refreshMe(); go(`/r/${r.code}`);
    } catch (x) {
      const k = x instanceof ApiError ? x.code : '';
      err = ({ balance: t('雨额不够'), held: t('有一部分雨额因为争议冻结了，去雨额页看看'), frozen: t('有争议没还清，先不能发红包'), banned: t('你的号被站长封了'), no_judge: t('跑游戏的机器现在不在线，发不了'), full: t('现在同时在开的游戏满了，等一局结束再来'), own_full: t('你已经开着两局了，等一局结束') } as Record<string, string>)[k] ?? t('没发出去，再试一次');
      shake(button);
    } finally { busy = false; }
  }
  const WORDS: [string, string][] = [
    ['onJoin(p)', t('有人第一次坐下。p.id p.name p.online，也可以往 p 上放你自己的东西')], ['onOpen(p)', t('有人打开页面，刷新也算。在这里把现在的样子发给他')], ['onAct(p, d)', t('他的页面 drip.send(d) 了')], ['onTick()', t('每秒一次')],
    ['onLeave(p)', t('他关了页面')], ['onEnd()', t('时间到了，最后一次机会付钱')], ['onBoom(p, d)', t('他刚才那步跑太久或者爆内存，已经撤销了')],
    ['say(d)  tell(p, d)', t('发给所有人、发给一个人')], ['pay(p, 1.5)', t('从奖池付给他。不够付返回 false')], ['pot  players', t('奖池还有多少、所有玩家')], ['end()', t('结束，剩下的退给你')],
  ];
</script>

<main class="page split">
  <h1 class="large-title">{t('游戏')}</h1>
  <p class="subhead lead">{t('你写代码定规则，谁赢由它说了算，雨额从奖池里付。')}</p>
  {#if !session.me?.user && !session.loading}<a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>
  {:else}
  <div class="cols">
    <div class="col">
      <div class="picks">{#each SAMPLES as x (x.id)}<button type="button" class="small" onclick={() => use(x)}>{x.name}</button>{/each}
        {#if undo}<button type="button" class="small back" transition:slide={{ ...unfold(), axis: 'x' }} onclick={() => { ({ title, about, source, page, open } = undo!); undo = null; }}>{t('换回我的')}</button>{/if}</div>
      <div class="group">
        <label class="row"><span class="k">{t('名字')}</span><input bind:value={title} maxlength="40" /></label>
        <div class="row"><span class="k grow">{t('怎么玩')}</span><Seg small label={t('怎么玩')} bind:value={text} options={[['write', t('写')], ['look', t('看效果')]]} /></div>
        {#if text === 'write'}<textarea rows="6" bind:value={about} maxlength="4000" aria-label={t('怎么玩')} placeholder={t('可以用 Markdown')}></textarea>{:else}<div class="look"><Md text={about} /></div>{/if}
      </div>
      <div class="head"><Seg small label={t('代码')} bind:value={view} options={[['code', t('规则')], ['page', t('页面')]]} /><span class="grow"></span><button type="button" class="small" aria-expanded={help} onclick={() => (help = !help)}>{t('怎么写')}</button></div>
      {#if help}<div class="group words" transition:slide={unfold()}>{#each WORDS as [k, v] (k)}<div class="row"><code class="code copy">{k}</code><span class="footnote grow">{v}</span></div>{/each}
        <div class="row"><span class="footnote">{t('页面里只有一个 drip：drip.send(d) 发给规则，drip.on = (d) => {} 收，drip.me 是自己，drip.height(600) 改高度。页面上不了网，图片写成 data: 放进去。')}</span></div></div>{/if}
      {#key view}<div class="group">{#if view === 'code'}<Code bind:value={source} rows={22} max={131072} label={t('规则')} ontoobig={() => (msg = t('代码最多 128 KB'))} />
        {:else}<Code bind:value={page} rows={22} max={524288} label={t('页面')} placeholder={t('一整个 HTML。空着就用 Drip 自带的聊天框')} ontoobig={() => (msg = t('页面最多 512 KB'))} />{/if}</div>{/key}
      <p class="footnote under" role="status">{msg || t('JavaScript。变量就是存档：机器重启了，游戏会原样接着跑。每一步最多跑一秒左右。')}</p>
    </div>
    <div class="col">
      <div class="group">
        <label class="row"><Tile icon="drop" tint="#0a84ff" /><span class="k grow">{t('奖池')}</span><input class="num" inputmode="decimal" bind:value={total} /><span class="drop"></span></label>
        <div class="row"><Tile icon="people" tint="#5e5ce6" /><span class="k grow">{t('最多几个人')}</span><Stepper less={t('少一个')} more={t('多一个')} onstep={(d) => (count = Math.min(200, Math.max(1, count + d)))} atMin={count <= 1}><span class="num n">{count}</span></Stepper></div>
        <div class="row"><Tile icon="clock" tint="#ff3b30" /><span class="k">{t('最多开多久')}</span><Menu label={t('最多开多久')} bind:value={ttl} options={[['1', t('1 小时')], ['6', t('6 小时')], ['24', t('1 天')]]} /></div>
      </div>
      <div class="group">
        <label class="row"><Tile icon="terminal" tint="#1c1c1e" /><span class="grow two"><span>{t('代码公开')}</span><span class="footnote">{open ? t('谁都能看规则怎么写的') : t('结束以后才公开，现在只给指纹')}</span></span><input type="checkbox" class="switch" bind:checked={open} /></label>
        <div class="row"><Tile icon="lock" tint="#30b0c7" /><span class="k">{t('谁能参加')}</span><Menu label={t('谁能参加')} bind:value={level} options={[['0', t('所有人')], ['1', t('{0} 级以上', 1)], ['2', t('{0} 级以上', 2)], ['3', t('{0} 级以上', 3)]]} /></div>
        <label class="row"><Tile icon="grid" tint="#5e5ce6" /><span class="k grow">{t('出现在广场')}</span><input type="checkbox" class="switch" bind:checked={pub} /></label>
        <label class="row"><Tile icon="link" tint="#007aff" /><span class="k">{t('帖子')}</span><input bind:value={topic} inputmode="url" placeholder={t('可选：linux.do/t/… 帖子链接')} /></label>
      </div>
      <button type="button" class="btn btn-plain try" onclick={() => (trying = trying ? 0 : 1)}><Icon icon="dice" size={18} /> {trying ? t('收起试玩') : t('试玩')}</button>
      <button type="button" class="btn send" bind:this={button} disabled={!!problem || busy} onclick={submit}>{busy ? t('在发…') : t('开一局')}</button>
      <p class={['footnote status', { bad: err }]} role="status">{#if err || problem}{err || problem}{:else}{t('发完雨额还剩')} <Amount value={money(bal - cents)} />{/if}</p>
      <p class="footnote status">{t('别人坐下以后就不能提前结束。没付出去的，结束时退给你。你自己可以进去看，但赢了不给钱。')}</p>
    </div>
  </div>
  {#if trying}<section class="stage" transition:slide={unfold()}><TryGame {source} {page} pot={cents > 0 ? cents : 1000} /></section>{/if}
  {/if}
</main>

<style>
  .lead { margin: 6px 0 18px; }
  .group + .group { margin-top: 16px; }
  .k { flex: none; }
  .grow { flex: 1; min-width: 0; }
  .row input:not(.switch) { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; }
  .row input.num { flex: 0 1 120px; }
  .n { min-width: 34px; text-align: center; }
  textarea { display: block; width: 100%; padding: 14px 16px; border: 0; border-top: 0.5px solid var(--sep); outline: none; background: transparent; color: var(--label); font: inherit; line-height: 1.5; resize: vertical; }
  .look { min-height: 120px; padding: 16px; border-top: 0.5px solid var(--sep); }
  .picks { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 14px; }
  .small { flex: none; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; white-space: nowrap; }
  .back { color: var(--blue); }
  .head { display: flex; align-items: center; gap: 8px; margin: 20px 4px 10px; }
  .words { margin-bottom: 12px; }
  .words .row { align-items: flex-start; min-height: 0; padding-block: 9px; }
  .words code { flex: none; width: 138px; font-size: 13px; line-height: 18px; }
  .under { margin: 8px 16px 20px; }
  .two { display: flex; flex-direction: column; }
  .try { width: 100%; gap: 8px; margin-top: 20px; }
  .send { width: 100%; margin-top: 12px; color: #fff; background: linear-gradient(180deg, #ee5145, #d8352a); }
  .send[disabled] { opacity: 1; color: var(--label3); background: var(--fill); }
  .status { margin: 10px 0 0; text-align: center; }
  .bad { color: var(--red); }
  .stage { margin-top: 28px; }
</style>
