<script lang="ts">
  // 比代码, for the one who sets it: the task, its tests, and what the best get.
  import { t } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { fade, slide } from 'svelte/transition';
  import Amount from '../lib/Amount.svelte';
  import Icon from '../lib/Icon.svelte';
  import Menu from '../lib/Menu.svelte';
  import Tile from '../lib/Tile.svelte';
  import Stepper from '../lib/Stepper.svelte';
  import { dur, shake, unfold } from '../lib/motion';
  import { api, ApiError, loginUrl, money, toCents } from '../lib/api';
  import { bytesOf } from '../lib/contest';
  import { session, refreshMe, go } from '../lib/state.svelte';

  const KEY = 'drip.newcontest';
  type Test = { in: string; out: string; show: boolean };
  const was = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } })() as { title: string; statement: string; tests: Test[] } | null;
  let title = $state(was?.title ?? ''), statement = $state(was?.statement ?? '');
  let tests = $state<Test[]>(was?.tests ?? [{ in: '', out: '', show: true }, { in: '', out: '', show: false }]);
  $effect(() => { const s = JSON.stringify({ title, statement, tests }); const h = setTimeout(() => { try { localStorage.setItem(KEY, s); } catch {} }, 500); return () => clearTimeout(h); });
  let score = $state<'short' | 'fuel'>('short');
  let total = $state('10'), count = $state(3), split = $state<'steps' | 'even'>('steps');
  let ttl = $state<'1' | '6' | '24' | '72' | '168'>('24'), level = $state<'0' | '1' | '2' | '3'>('0'), pub = $state(true), topic = $state('');
  let open = $state<boolean | null>(null);
  onMount(async () => { try { open = (await api<{ open: boolean }>('/contests/open')).open; } catch {} });

  const cents = $derived(toCents(total)), bal = $derived(Math.round(Number(session.me?.balance ?? 0) * 100));
  const topicId = $derived(Number(/\/t\/(?:[^/\s]+\/)?(\d+)/.exec(topic)?.[1] ?? 0) || null);
  const parts = $derived.by(() => {
    if (!(cents >= count)) return [];
    const w = (i: number) => (split === 'even' ? 1 : count - i), all = Array.from({ length: count }, (_, i) => w(i)).reduce((a, b) => a + b, 0), out = Array.from({ length: count }, (_, i) => 1 + Math.floor(((cents - count) * w(i)) / all));
    for (let l = cents - out.reduce((a, b) => a + b, 0), i = 0; l > 0; l--, i = (i + 1) % count) out[i]++;
    return out;
  });
  const size = $derived(tests.reduce((n, x) => n + bytesOf(x.in) + bytesOf(x.out), 0));
  const problem = $derived(
    open === false ? t('判题机现在不在线，发不了')
    : !title.trim() ? t('起个名字')
    : !statement.trim() ? t('写一下题目')
    : tests.some((x) => !x.out.trim()) ? t('每个用例都要有输出')
    : size > 262144 ? t('用例加起来最多 256 KB')
    : !(cents > 0) ? t('先填个总额')
    : cents < count ? t('每名至少 0.01')
    : cents > bal ? t('雨额不够，还差 {0}', money(cents - bal))
    : topic.trim() && !topicId ? t('帖子链接认不出来') : '');
  const hint = $derived(!problem && tests.every((x) => x.show) ? t('用例全公开的话，别人直接把答案写死就能过。') : '');

  let busy = $state(false), err = $state(''), last = { form: '', id: '' };
  let button = $state<HTMLButtonElement>();
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (problem || busy) return;
    busy = true; err = '';
    const body = { title: title.trim(), statement, tests, score, total: money(cents), count, even: split === 'even', ttlHours: Number(ttl), minLevel: Number(level), public: pub, topicId }, form = JSON.stringify(body);
    if (form !== last.form) last = { form, id: crypto.randomUUID() };
    try {
      const r = await api<{ code: string }>('/contests', { body: { ...body, requestId: last.id } });
      try { localStorage.removeItem(KEY); } catch {}
      refreshMe(); go(`/r/${r.code}`);
    } catch (x) {
      const k = x instanceof ApiError ? x.code : '';
      err = ({ balance: t('雨额不够'), held: t('有一部分雨额因为争议冻结了，去雨额页看看'), frozen: t('有争议没还清，先不能发红包'), banned: t('你的号被站长封了'), no_judge: t('判题机现在不在线，发不了') } as Record<string, string>)[k] ?? t('没发出去，再试一次');
      shake(button);
    } finally { busy = false; }
  }
</script>

<main class="page split">
  <h1 class="large-title">{t('比代码')}</h1>
  <p class="subhead lead">{t('出一道题，大家交代码，截止时按名次发奖。')}</p>
  {#if !session.me?.user && !session.loading}<a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>
  {:else}
  <form onsubmit={submit}><div class="cols">
    <div class="col">
      <div class="group">
        <label class="row"><span class="k">{t('名字')}</span><input bind:value={title} maxlength="40" placeholder={t('比如：最短的回文判断')} /></label>
        <textarea rows="7" bind:value={statement} maxlength="8000" aria-label={t('题目')} placeholder={t('题目：输入是什么，要输出什么，数据有多大')}></textarea>
      </div>
      <h2 class="section-head">{t('用例')}</h2>
      {#each tests as x, i (x)}
        <div class="group test" transition:slide={unfold()}>
          <div class="row"><span class="grow num">{t('第 {0} 个', i + 1)}</span><label class="pub"><span class="footnote">{x.show ? t('公开') : t('不公开')}</span><input type="checkbox" class="switch" bind:checked={x.show} aria-label={t('公开')} /></label>
            {#if tests.length > 1}<button type="button" class="del" aria-label={t('删掉')} onclick={() => (tests = tests.filter((y) => y !== x))}><Icon icon="xmark" size={14} /></button>{/if}</div>
          <div class="io"><textarea class="code" rows="3" bind:value={x.in} aria-label={t('输入')} placeholder={t('输入')} spellcheck="false" autocapitalize="off"></textarea><textarea class="code" rows="3" bind:value={x.out} aria-label={t('输出')} placeholder={t('应该输出')} spellcheck="false" autocapitalize="off"></textarea></div>
        </div>
      {/each}
      {#if tests.length < 20}<button type="button" class="btn btn-plain add" onclick={() => tests.push({ in: '', out: '', show: false })}><Icon icon="plus" size={14} /> {t('加一个')}</button>{/if}
      <p class="footnote under">{t('行尾的空格和最后的空行不算错。')}</p>
    </div>
    <div class="col">
      <div class="group">
        <div class="row"><Tile icon="gauge" tint="#ff9500" /><span class="k">{t('比什么')}</span><Menu label={t('比什么')} bind:value={score} options={[['short', t('代码最短'), t('数源代码的字节')], ['fuel', t('跑得最省'), t('数执行的指令，机器快慢不影响')]]} /></div>
        <label class="row"><Tile icon="drop" tint="#0a84ff" /><span class="k grow">{t('奖金')}</span><input class="num" inputmode="decimal" bind:value={total} /><span class="drop"></span></label>
        <div class="row"><Tile icon="crown" tint="#f5a300" /><span class="k grow">{t('发前几名')}</span><Stepper less={t('少一名')} more={t('多一名')} onstep={(d) => (count = Math.min(100, Math.max(1, count + d)))} atMin={count <= 1}><span class="num n">{count}</span></Stepper></div>
        {#if count > 1}<div class="row" transition:slide={unfold()}><Tile icon="sliders" tint="#5e5ce6" /><span class="k">{t('怎么分')}</span><Menu label={t('怎么分')} bind:value={split} options={[['steps', t('越前越多')], ['even', t('一样多')]]} /></div>{/if}
        {#if parts.length}<div class="bars" aria-hidden="true">{#each parts.slice(0, 20) as x, i (i)}<span in:fade={{ duration: dur(200) }}><i style="height:{Math.max(6, (x / parts[0]) * 54)}px"></i>{#if count <= 8}<small class="num">{money(x)}</small>{/if}</span>{/each}</div>{/if}
      </div>
      <div class="group">
        <div class="row"><Tile icon="clock" tint="#ff3b30" /><span class="k">{t('多久截止')}</span><Menu label={t('多久截止')} bind:value={ttl} options={[['1', t('1 小时')], ['6', t('6 小时')], ['24', t('1 天')], ['72', t('3 天')], ['168', t('7 天')]]} /></div>
        <div class="row"><Tile icon="lock" tint="#30b0c7" /><span class="k">{t('谁能参加')}</span><Menu label={t('谁能参加')} bind:value={level} options={[['0', t('所有人')], ['1', t('{0} 级以上', 1)], ['2', t('{0} 级以上', 2)], ['3', t('{0} 级以上', 3)]]} /></div>
        <label class="row"><Tile icon="grid" tint="#5e5ce6" /><span class="k grow">{t('出现在广场')}</span><input type="checkbox" class="switch" bind:checked={pub} /></label>
        <label class="row"><Tile icon="link" tint="#007aff" /><span class="k">{t('帖子')}</span><input bind:value={topic} inputmode="url" placeholder={t('可选：linux.do/t/… 帖子链接')} /></label>
      </div>
      <button class="btn send" bind:this={button} disabled={!!problem || busy}>{busy ? t('在发…') : t('开始比赛')}</button>
      <p class={['footnote status', { bad: err }]} role="status">{#if err || problem || hint}{err || problem || hint}{:else}{t('发完雨额还剩')} <Amount value={money(bal - cents)} />{/if}</p>
      <p class="footnote status">{t('有人交了以后就不能提前结束。没人拿的名次，截止时退给你。')}</p>
    </div>
  </div></form>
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
  textarea.code { font-family: var(--code); font-size: 14px; white-space: pre; }
  @media (max-width: 879px) { textarea.code { font-size: 16px; } }
  .test { margin-bottom: 12px; }
  .io { display: grid; grid-template-columns: 1fr 1fr; }
  .io textarea + textarea { border-left: 0.5px solid var(--sep); }
  .pub { display: flex; align-items: center; gap: 10px; }
  .del { width: 34px; height: 34px; margin-right: -8px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: var(--label2); background: var(--fill); }
  .add { width: 100%; gap: 8px; }
  .under { margin: 8px 16px 20px; }
  .bars { display: flex; align-items: flex-end; justify-content: center; gap: 8px; padding: 6px 16px 14px; }
  .bars span { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 12px; color: var(--label2); }
  .bars i { display: block; width: 22px; border-radius: 6px; background: linear-gradient(180deg, #ffd35c, #e0900b); transition: height 0.4s cubic-bezier(0.3, 1.5, 0.4, 1); }
  .send { width: 100%; margin-top: 20px; color: #fff; background: linear-gradient(180deg, #ee5145, #d8352a); }
  .send[disabled] { opacity: 1; color: var(--label3); background: var(--fill); }
  .status { margin: 10px 0 0; text-align: center; }
  .bad { color: var(--red); }
</style>
