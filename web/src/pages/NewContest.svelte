<script lang="ts">
  // 比代码, for the one who sets it: the task, its tests, and what the best get.
  import { t } from '../lib/i18n.svelte';
  import { onMount, untrack } from 'svelte';
  import { fade, slide } from 'svelte/transition';
  import Amount from '../lib/Amount.svelte';
  import Icon from '../lib/Icon.svelte';
  import Menu from '../lib/Menu.svelte';
  import Tile from '../lib/Tile.svelte';
  import Stepper from '../lib/Stepper.svelte';
  import { dur, shake, unfold } from '../lib/motion';
  import { api, ApiError, money, toCents } from '../lib/api';
  import Field, { heavy } from '../lib/Field.svelte';
  import Seg from '../lib/Seg.svelte';
  import Md from '../lib/Md.svelte';
  import { bytesOf } from '../lib/contest';
  import { Bad, MAX_ALL, MAX_TEST, MAX_TESTS, paste, read, type Read, type Test } from '../lib/tests';
  import { session, refreshMe, go } from '../lib/state.svelte';
  import Dress from '../lib/Dress.svelte';
  import type { Cover } from '../lib/cover';

  const KEY = 'drip.newcontest';
  const was = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; } })() as { title: string; statement: string; tests: Test[] } | null;
  let title = $state(was?.title ?? ''), statement = $state(was?.statement ?? '');
  let tests = $state<Test[]>(was?.tests ?? [{ in: '', out: '', show: true }, { in: '', out: '', show: false }]);
  // Megabytes of tests do not fit in there, and to write them out at every key would be slow.
  $effect(() => {
    const now = { title, statement, tests: tests.map((x) => ({ in: x.in, out: x.out, show: x.show })) };
    const h = setTimeout(() => { const small = now.tests.reduce((n, x) => n + x.in.length + x.out.length, 0) < 1_000_000; try { localStorage.setItem(KEY, JSON.stringify(small ? now : { title, statement, tests: null })); } catch {} }, 700);
    return () => clearTimeout(h);
  });
  let view = $state<'write' | 'look'>('write');
  // Open for typing. What was imported stays folded, or a hundred of them would be a mile of boxes.
  let unfolded = $state.raw(untrack(() => new Set<Test>(tests.length <= 4 ? tests : [])));
  const fold = (x: Test) => { const s = new Set(unfolded); s.has(x) ? s.delete(x) : s.add(x); unfolded = s; };
  const some = (s: string) => /\S/.test(s);
  const blank = (x: Test) => !some(x.in) && !some(x.out);
  const short = (s: string) => { const h = s.slice(0, 300).trim(), l = h.slice(0, 60).split('\n')[0]; return l + (h.length > l.length ? '…' : ''); };

  let importing = $state(false), pasted = $state(''), said = $state(''), wrong = $state(false), over = $state(false), many = $state(false);
  let picker = $state<HTMLInputElement>();
  const say = (s: string, bad = false) => { said = s; wrong = bad; };
  function take({ tests: found, odd }: Read) {
    const fits = found.filter((x) => bytesOf(x.in) <= MAX_TEST && bytesOf(x.out) <= MAX_TEST && some(x.out)), had = tests.filter((x) => !blank(x));
    const add = fits.slice(0, MAX_TESTS - had.length), notes: string[] = [];
    if (!add.length && !found.length) { say(odd.length ? t('没有配成对的文件。要像 1.in 和 1.out 这样') : t('里面没有用例'), true); return; }
    many = true; tests = [...had, ...add]; setTimeout(() => (many = false));
    unfolded = new Set(); pasted = '';
    if (found.length > fits.length) notes.push(t('{0} 个太大或者没有输出，没要', found.length - fits.length));
    if (fits.length > add.length) notes.push(t('最多 {0} 个，后面 {1} 个没要', MAX_TESTS, fits.length - add.length));
    if (odd.length) notes.push(t('{0} 个文件没配上：{1}', odd.length, odd.slice(0, 3).join(' ') + (odd.length > 3 ? '…' : '')));
    say([t('导入了 {0} 个', add.length), ...notes].join(' · '), notes.length > 0);
  }
  async function files(list: Iterable<File> | null | undefined) {
    if (!list) return;
    try { take(await read(list)); }
    catch (x) { say(x instanceof Bad ? { zip: t('这个 zip 打不开'), big: t('文件太大了'), json: t('这个 JSON 认不出来') }[x.code] : t('文件没读出来，再试一次'), true); }
  }
  const typed = (s = pasted) => { const r = paste(s); r ? take({ tests: r, odd: [] }) : say(t('认不出来，看看格式'), true); };

  let score = $state<'first' | 'short'>('first'), ms = $state<'1000' | '2000' | '5000'>('2000');
  let cover = $state<Cover>('red'), link = $state(''), linkBad = $state('');
  let total = $state('10'), count = $state(3), split = $state<'steps' | 'even'>('steps');
  let ttl = $state<'1' | '6' | '24' | '72' | '168'>('24'), level = $state<'0' | '1' | '2' | '3'>('0'), pub = $state(true), everyone = $state(true), page = $state(''), pageAuto = $state(false), topic = $state('');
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
    : tests.some((x) => !some(x.out)) ? t('每个用例都要有输出')
    : size > MAX_ALL ? t('用例加起来最多 8 MB')
    : tests.some((x) => bytesOf(x.in) > MAX_TEST || bytesOf(x.out) > MAX_TEST) ? t('一个输入或输出最多 4 MB')
    : !(cents > 0) ? t('先填个总额')
    : cents < count ? t('每名至少 0.01')
    : cents > bal ? t('雨额不够，还差 {0}', money(cents - bal))
    : linkBad ? linkBad
    : topic.trim() && !topicId ? t('帖子链接认不出来') : '');
  const hint = $derived(!problem && tests.every((x) => x.show) ? t('用例全公开的话，别人直接把答案写死就能过。') : !problem && !tests.some((x) => x.show) ? t('用例全不公开的话，别人看不到例子。') : '');

  let busy = $state(false), err = $state(''), last = { form: '', id: '' };
  let button = $state<HTMLButtonElement>();
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (problem || busy) return;
    busy = true; err = '';
    const tail = JSON.stringify(tests), body = { title: title.trim(), statement, score, ms: Number(ms), cover, link, total: money(cents), count, even: split === 'even', ttlHours: Number(ttl), minLevel: Number(level), public: pub, topicId, ...(everyone ? {} : { raise: false }), ...(page.trim() ? { page: page.trim(), pageAuto } : {}) }, form = JSON.stringify(body) + tail;
    if (form !== last.form) last = { form, id: crypto.randomUUID() };
    try {
      const r = await api<{ code: string }>('/contests', { body: { ...body, requestId: last.id }, tail });
      try { localStorage.removeItem(KEY); } catch {}
      refreshMe(); go(`/r/${r.code}`);
    } catch (x) {
      const k = x instanceof ApiError ? x.code : '';
      err = ({ balance: t('雨额不够'), held: t('有一部分雨额因为争议冻结了，去雨额页看看'), frozen: t('有争议没还清，先不能发红包'), banned: t('你的号被站长封了'), no_judge: t('判题机现在不在线，发不了'), link: t('这个链接有人用了，换一个'), not_yet: t('这个功能还没对你开放') } as Record<string, string>)[k] ?? t('没发出去，再试一次');
      shake(button);
    } finally { busy = false; }
  }
</script>

  <form onsubmit={submit}><div class="cols">
    <div class="col">
      <div class="group">
        <label class="row"><span class="k">{t('名字')}</span><input bind:value={title} maxlength="40" placeholder={t('比如：最短的回文判断')} /></label>
        <div class="row"><span class="k grow">{t('题目')}</span><Seg small label={t('题目')} bind:value={view} options={[['write', t('写')], ['look', t('看效果')]]} /></div>
        {#if view === 'write'}<textarea rows="9" bind:value={statement} maxlength="8000" aria-label={t('题目')} placeholder={t('输入是什么，要输出什么，数据有多大。\n\n可以用 Markdown，图片写 ![](https://…)')}></textarea>
        {:else}<div class="look">{#if statement.trim()}<Md text={statement} />{:else}<span class="footnote">{t('还没写')}</span>{/if}</div>{/if}
      </div>
      <div class="head"><h2 class="section-head">{t('用例')} <span class="footnote num">{tests.length}</span></h2><span class="grow"></span>
        {#if tests.length > 2}<button type="button" class="small" onclick={() => { const on = !tests.some((x) => x.show); for (const x of tests) x.show = on; }}>{tests.some((x) => x.show) ? t('全不公开') : t('全公开')}</button>{/if}
        {#if tests.length > 4}<button type="button" class="small" onclick={() => { many = true; tests = [{ in: '', out: '', show: true }]; unfolded = new Set(tests); say(''); setTimeout(() => (many = false)); }}>{t('清空')}</button>{/if}
        <button type="button" class="small" aria-expanded={importing} onclick={() => (importing = !importing)}>{t('批量导入')}</button></div>
      {#if importing}
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class={['group drops', { over }]} transition:slide={unfold()} ondragover={(e) => { e.preventDefault(); over = true; }} ondragleave={() => (over = false)} ondrop={(e) => { e.preventDefault(); over = false; files(e.dataTransfer?.files); }}>
          <button type="button" class="row" onclick={() => picker!.click()}><Tile icon="plus" tint="#007aff" /><span class="grow two"><span>{t('选文件，或者拖进来')}</span><span class="footnote">{t('一堆 1.in 1.out，或者 zip、JSON')}</span></span></button>
          <input type="file" multiple hidden bind:this={picker} onchange={(e) => { files([...(e.currentTarget.files ?? [])]); e.currentTarget.value = ''; }} />
          <textarea class="code" rows="10" bind:value={pasted} aria-label={t('粘贴用例')} placeholder={t('或者粘贴：\n\n1 2\n---\n3\n===\n5 6\n---\n11')} spellcheck="false" autocapitalize="off" onpaste={(e) => { const s = e.clipboardData?.getData('text/plain') ?? ''; if (heavy(s)) { e.preventDefault(); typed(pasted + s); } }}></textarea>
          {#if pasted.trim()}<div class="row" transition:slide={unfold()}><span class="grow"></span><button type="button" class="small go" onclick={() => typed()}>{t('导入')}</button></div>{/if}
        </div>
      {/if}
      {#if said}<p class={['footnote under tight', { bad: wrong }]} role="status">{said}</p>{/if}
      {#each tests as x, i (x)}
        <div class="group test" transition:slide={many ? { duration: 0 } : unfold()}>
          <div class="row"><button type="button" class="open" aria-expanded={unfolded.has(x)} onclick={() => fold(x)}><span class="num">{t('第 {0} 个', i + 1)}</span>{#if !unfolded.has(x)}<span class="footnote code">{short(x.in) || t('（空）')} → {short(x.out) || '?'}</span>{/if}</button><label class="pub"><span class="footnote">{x.show ? t('公开') : t('不公开')}</span><input type="checkbox" class="switch" bind:checked={x.show} aria-label={t('公开')} /></label>
            {#if tests.length > 1}<button type="button" class="del" aria-label={t('删掉')} onclick={() => (tests = tests.filter((y) => y !== x))}><Icon icon="xmark" size={14} /></button>{/if}</div>
          {#if unfolded.has(x)}<div class="io" transition:slide={many ? { duration: 0 } : unfold()}><Field bind:value={x.in} label={t('输入')} placeholder={t('输入')} /><Field bind:value={x.out} label={t('输出')} placeholder={t('应该输出')} /></div>{/if}
        </div>
      {/each}
      {#if tests.length < MAX_TESTS}<button type="button" class="btn btn-plain add" onclick={() => { tests.push({ in: '', out: '', show: false }); fold(tests.at(-1)!); }}><Icon icon="plus" size={14} /> {t('加一个')}</button>{/if}
      <p class="footnote under">{t('行尾的空格和最后的空行不算错。')}</p>
    </div>
    <div class="col">
      <div class="group">
        <div class="row"><Tile icon="gauge" tint="#ff9500" /><span class="k">{t('比什么')}</span><Menu label={t('比什么')} bind:value={score} options={[['first', t('谁先做出来'), t('错一次多算 20 分钟')], ['short', t('代码最短'), t('数源代码的字节')]]} /></div>
        <div class="row"><Tile icon="clock" tint="#5e5ce6" /><span class="k">{t('每个用例限时')}</span><Menu label={t('每个用例限时')} bind:value={ms} options={[['1000', t('1 秒')], ['2000', t('2 秒')], ['5000', t('5 秒')]]} /></div>
        <label class="row"><Tile icon="drop" tint="#0a84ff" /><span class="k grow">{t('奖金')}</span><input class="num" inputmode="decimal" bind:value={total} /><span class="drop"></span></label>
        <div class="row"><Tile icon="crown" tint="#f5a300" /><span class="k grow">{t('发前几名')}</span><Stepper less={t('少一名')} more={t('多一名')} onstep={(d) => (count = Math.min(100, Math.max(1, count + d)))} atMin={count <= 1}><span class="num n">{count}</span></Stepper></div>
        {#if count > 1}<div class="row" transition:slide={unfold()}><Tile icon="sliders" tint="#5e5ce6" /><span class="k">{t('怎么分')}</span><Menu label={t('怎么分')} bind:value={split} options={[['steps', t('越前越多')], ['even', t('一样多')]]} /></div>{/if}
        {#if parts.length}<div class="bars" aria-hidden="true">{#each parts.slice(0, 20) as x, i (i)}<span in:fade={{ duration: dur(200) }}><i style="height:{Math.max(6, (x / parts[0]) * 54)}px"></i>{#if count <= 8}<small class="num">{money(x)}</small>{/if}</span>{/each}</div>{/if}
      </div>
      <div class="group">
        <Dress bind:cover bind:link bind:problem={linkBad} bind:page bind:pageAuto />
        <div class="row"><Tile icon="clock" tint="#ff3b30" /><span class="k">{t('多久截止')}</span><Menu label={t('多久截止')} bind:value={ttl} options={[['1', t('1 小时')], ['6', t('6 小时')], ['24', t('1 天')], ['72', t('3 天')], ['168', t('7 天')]]} /></div>
        <div class="row"><Tile icon="lock" tint="#30b0c7" /><span class="k">{t('谁能参加')}</span><Menu label={t('谁能参加')} bind:value={level} options={[['0', t('所有人')], ['1', t('{0} 级以上', 1)], ['2', t('{0} 级以上', 2)], ['3', t('{0} 级以上', 3)]]} /></div>
        <label class="row"><Tile icon="grid" tint="#5e5ce6" /><span class="k grow">{t('出现在广场')}</span><input type="checkbox" class="switch" bind:checked={pub} /></label>
        <label class="row"><Tile icon="plus" tint="#34c759" /><span class="k grow">{t('大家都能加注')}<span class="footnote">{t('每个名次的奖金一起变多，没发完的归你')}</span></span><input type="checkbox" class="switch" bind:checked={everyone} /></label>
        <label class="row"><Tile icon="link" tint="#007aff" /><span class="k">{t('帖子')}</span><input bind:value={topic} inputmode="url" placeholder={t('可选：linux.do/t/… 帖子链接')} /></label>
      </div>
      <button class="btn send" bind:this={button} disabled={!!problem || busy}>{busy ? t('在发…') : t('开始比赛')}</button>
      <p class={['footnote status', { bad: err }]} role="status">{#if err || problem || hint}{err || problem || hint}{:else}{t('发完雨额还剩')} <Amount value={money(bal - cents)} />{/if}</p>
      <p class="footnote status">{t('有人交了以后就不能提前结束。没人拿的名次，截止时退给你。')}</p>
    </div>
  </div></form>

<style>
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
  .io { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); border-top: 0.5px solid var(--sep); }
  .io > :global(* + *) { border-left: 0.5px solid var(--sep); }
  .pub { display: flex; align-items: center; gap: 10px; }
  .del { width: 34px; height: 34px; margin-right: -8px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: var(--label2); background: var(--fill); }
  .add { width: 100%; gap: 8px; }
  .under { margin: 8px 16px 20px; }
  .tight { margin-bottom: 12px; }
  .look { min-height: 120px; padding: 16px; border-top: 0.5px solid var(--sep); }
  .head { display: flex; align-items: flex-end; gap: 8px; padding-right: 4px; }
  .head .small { margin-bottom: 6px; }
  .small { flex: none; min-height: 32px; padding: 0 13px; border-radius: 16px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .go { color: #fff; background: var(--blue); }
  .drops { margin-bottom: 12px; transition: box-shadow 0.2s ease; }
  .drops.over { box-shadow: 0 0 0 3px var(--blue); }
  .drops button.row { width: 100%; text-align: left; }
  .two { display: flex; flex-direction: column; }
  .open { flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 10px; min-height: 40px; align-items: center; text-align: left; }
  .open .num { flex: none; }
  .open .code { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bars { display: flex; align-items: flex-end; justify-content: center; gap: 8px; padding: 6px 16px 14px; }
  .bars span { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 12px; color: var(--label2); }
  .bars i { display: block; width: 22px; border-radius: 6px; background: linear-gradient(180deg, #ffd35c, #e0900b); transition: height 0.4s cubic-bezier(0.3, 1.5, 0.4, 1); }
  .send { width: 100%; margin-top: 20px; color: #fff; background: linear-gradient(180deg, #ee5145, #d8352a); }
  .send[disabled] { opacity: 1; color: var(--label3); background: var(--fill); }
  .status { margin: 10px 0 0; text-align: center; }
  .bad { color: var(--red); }
</style>
