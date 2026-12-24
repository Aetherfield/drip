<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import Passwords from '../lib/Passwords.svelte';
  import SplitRule from '../lib/SplitRule.svelte';
  import Stepper from '../lib/Stepper.svelte';
  import Seg from '../lib/Seg.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { shake, unfold } from '../lib/motion';
  import { api, ApiError, loginUrl } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';

  let currency = $state<'drip' | 'ldc'>('drip');
  const ldc = $derived(currency === 'ldc');
  let hasMerchant = $state<boolean | null>(null);
  onMount(async () => { try { hasMerchant = !!(await api<{ pid: string | null }>('/merchant')).pid; } catch {} });
  let kind = $state<'lucky' | 'equal'>('lucky');
  const lucky = $derived(kind === 'lucky');
  let rule = $state<'double' | 'band' | 'cut'>('double');
  let spread = $state(20);
  let total = $state('10');
  let count = $state(5);
  let title = $state('');
  let pub = $state(false);
  let pwOn = $state(false);
  let pws = $state<string[]>([]);
  let pwBad = $state('');
  let hint = $state('');
  let ttl = $state<'1' | '6' | '24' | '72' | '168'>('24');
  const TTL = [['1', t('1 小时')], ['6', t('6 小时')], ['24', t('1 天')], ['72', t('3 天')], ['168', t('7 天')]] as const;
  let button = $state<HTMLButtonElement>();
  let timeOn = $state(false);
  let openAt = $state('');
  let topic = $state('');
  const topicId = $derived(Number(/\/t\/(?:[^/\s]+\/)?(\d+)/.exec(topic)?.[1] ?? 0) || null);
  let level = $state<'0' | '1' | '2' | '3'>('0');
  let tokensOk = $state(true);
  let busy = $state(false);
  let err = $state('');

  const cents = $derived.by(() => {
    const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(total.trim());
    return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : NaN;
  });
  const bal = $derived(Math.round(Number(session.me?.balance ?? 0) * 100));
  const f = (c: number) => (c / 100).toFixed(2);
  const nextHour = () => { const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); return new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
  const when = (o: Intl.DateTimeFormatOptions) => (openAt ? new Date(openAt).toLocaleString(locale(), o) : '--');
  const problem = $derived(
    !(cents > 0) ? t('先填个总额')
    : cents > 1e8 ? t('一个红包最多 1000000')
    : cents < count ? t('每份至少 0.01，{0} 份至少要 {1}', count, f(count))
    : ldc && hasMerchant === false ? t('先配置你的 LDC 商户')
    : !ldc && cents > bal ? t('雨额不够，还差 {0}', f(cents - bal))
    : !title.trim() ? t('写一句祝福')
    : pwOn && pwBad ? pwBad
    : timeOn && !openAt ? t('选个开抢时间')
    : topic.trim() && !topicId ? t('帖子链接认不出来')
    : '');
  const step = (d: number) => (count = Math.min(1000, Math.max(1, count + d)));

  // One number per 红包. Sending the same form again, after a lost answer, cannot make a second one.
  let last = { form: '', id: '' };
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (problem || busy) return;
    busy = true; err = '';
    try {
      const body = {
          currency, kind, rule, spread, total: f(cents), count, title: title.trim(), public: pub,
          passwords: pwOn ? pws : [], hint: pwOn ? hint.trim() : '', ttlHours: Number(ttl), topicId, openAt: timeOn && openAt ? new Date(openAt).toISOString() : null,
          minLevel: Number(level), tokensOk,
      };
      const form = JSON.stringify(body);
      if (form !== last.form) last = { form, id: crypto.randomUUID() };
      const r = await api<{ code: string }>('/packets', { body: { ...body, requestId: last.id } });
      refreshMe();
      go(`/r/${r.code}`, button);
    } catch (e) {
      err = e instanceof ApiError && e.code === 'balance' ? t('雨额不够') : e instanceof ApiError && e.code === 'no_merchant' ? t('先配置你的 LDC 商户') : e instanceof ApiError && e.code === 'held' ? t('有一部分雨额因为争议冻结了，去雨额页看看') : e instanceof ApiError && e.code === 'banned' ? t('你的号被站长封了') : e instanceof ApiError && e.code === 'frozen' ? t('有争议没还清，先不能发红包') : t('没发出去，再试一次');
      shake(button);
    } finally { busy = false; }
  }
</script>

<main class="page split">
  <h1 class="large-title">{t('发红包')}</h1>
  {#if !session.me?.user && !session.loading}
    <p class="subhead">{t('发红包要先登录。')}</p>
    <a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>
  {:else}
  {#if session.me?.banned}<p class="subhead ban">{t('你的号被站长封了，不能抢也不能发红包：{0}。雨额还是你的，可以转出。', session.me.banned.reason)}</p>{/if}
  <form onsubmit={submit}><div class="cols"><div class="col">
    <Seg label={t('发什么')} bind:value={currency} options={[['drip', t('雨额')], ['ldc', 'LDC']]} />
    {#if ldc}<p class="footnote hint" transition:slide={unfold()}>
      {#if hasMerchant === false}{t('要先')}<a href="/merchant" class="go">{t('填好自己的 Credit 应用')}</a>{t('。')}{:else}{t('从你的 Credit 直接付给抢到的人，本站不经手也不垫付。Credit 会从到账里扣手续费，还占你的每日限额。')}{/if}
    </p>{/if}
    <Seg label={t('类型')} bind:value={kind} options={[['lucky', t('拼手气')], ['equal', t('均分')]]} />

    <div class="group">
      <label class="row"><span class="k">{t('总额')}</span><input class="num big" inputmode="decimal" bind:value={total} />{#if ldc}<span class="footnote">LDC</span>{:else}<span class="drop" aria-hidden="true"></span>{/if}</label>
      <div class="row"><span class="k">{t('份数')}</span>
        <input class="num" inputmode="numeric" aria-label={t('份数')} value={count} oninput={(e) => step(Number((e.target as HTMLInputElement).value || 1) - count)} />
        <Stepper less={t('少一份')} more={t('多一份')} onstep={step} atMin={count <= 1} />
      </div>
      <label class="row"><span class="k">{t('祝福')}</span><input bind:value={title} maxlength="40" placeholder={t('冬至快乐，见者有份')} /></label>
    </div>
    {#if lucky}<div transition:slide={unfold()}><SplitRule bind:rule bind:spread {cents} {count} /></div>
    {:else if cents > 0}<p class="footnote hint">{t('每人')} <span class="num">{f(Math.floor(cents / count))}</span></p>{/if}

    </div><div class="col">
    <div class="group">
      <label class="row"><span class="k grow">{t('出现在广场')}<span class="footnote sub">{pub ? t('所有人都能在广场看到') : t('关着时，只有拿到链接的人能抢')}</span></span><input type="checkbox" class="switch" bind:checked={pub} /></label>
      <label class="row"><span class="k">{t('帖子')}</span><input bind:value={topic} inputmode="url" placeholder={t('可选：linux.do/t/… 帖子链接')} /></label>
      <label class="row"><span class="k grow">{t('口令')}<span class="footnote sub">{pwOn ? t('几个口令开同一个红包，每人只能抢一次。粘贴多行会拆开') : t('知道口令的人才能抢')}</span></span><input type="checkbox" class="switch" bind:checked={pwOn} /></label>
      {#if pwOn}<div transition:slide={unfold()}>
        <Passwords bind:values={pws} bind:problem={pwBad} />
        <label class="row"><span class="k">{t('提示')}</span><input bind:value={hint} maxlength="100" placeholder={t('可选：口令藏在一楼最后一句')} /></label>
      </div>{/if}
      <div class="row wrap"><span class="k grow">{t('谁能抢')}<span class="footnote sub">{level === '0' ? t('不限信任等级') : t('LINUX DO 信任等级 {0} 级以上', level)}</span></span><Seg small label={t('谁能抢')} bind:value={level} options={[['0', t('都行')], ['1', '1+'], ['2', '2+'], ['3', '3+']]} /></div>
      <label class="row"><span class="k grow">{t('允许令牌领')}<span class="footnote sub">{tokensOk ? t('hb 这类程序也能领，名单上会标出来') : t('只能在网页上手动领')}</span></span><input type="checkbox" class="switch" bind:checked={tokensOk} /></label>
      <label class="row"><span class="k grow">{t('定时开抢')}</span><input type="checkbox" class="switch" bind:checked={timeOn} onchange={() => { if (timeOn && !openAt) openAt = nextHour(); }} /></label>
      {#if timeOn}<div class="row" transition:slide={unfold()}><span class="k grow">{t('开抢时间')}</span>
        <!-- Two pills as in iOS; the browser's own field lies over them, unseen, and opens its picker. -->
        <span class="when"><b>{when({ month: 'short', day: 'numeric' })}</b><b class="num">{when({ hour: '2-digit', minute: '2-digit' })}</b>
          <input type="datetime-local" aria-label={t('开抢时间')} bind:value={openAt} onclick={(e) => { try { e.currentTarget.showPicker(); } catch {} }} /></span></div>{/if}
    </div>

    <Seg label={t('多久后退回')} bind:value={ttl} options={TTL} small />
    <p class="footnote hint">{t('{0}开抢 {1}后{2}', ldc ? t('没抢完的部分不会扣你的 LDC，') : t('没抢完的部分，'), TTL.find(([v]) => v === ttl)?.[1], ldc ? t('红包结束') : t('自动退回'))}</p>

    <p class={["status footnote", { bad: !ldc && cents > bal }]} role="status">
      {#if problem}{problem}{:else if ldc}{t('有人抢到才从你的 Credit 扣，先确认余额够 {0}', f(cents))}{:else}{t('发完雨额还剩')} <Amount value={f(bal - cents)} />{/if}
    </p>
    {#if err}<p class="status bad">{err}</p>{/if}
    <button class="btn btn-dark send" bind:this={button} disabled={!!problem || busy}>{t('塞进红包 ·')} <Amount value={Number.isFinite(cents) ? f(cents) : '0.00'} unit={currency} /></button>
  </div></div></form>
  {/if}
</main>

<style>
  form { display: flex; flex-direction: column; gap: 12px; margin-top: 20px; }
  @media (min-width: 880px) { .col { display: flex !important; flex-direction: column; gap: 12px; } }
  .ban { margin: 12px 0 0; color: var(--red); }
  .go { color: var(--blue); }
  .k { flex: none; min-width: 64px; }
  .grow { flex: 1; display: flex; flex-direction: column; }
  .sub { margin-top: 2px; }
  .wrap { flex-wrap: wrap; }
  .row input:not([type=checkbox]) { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; padding: 6px 0; }
  .row input.big { font-size: 22px; }
  .when { border-radius: 17px; position: relative; display: inline-flex; gap: 6px; }
  .when b { padding: 6px 12px; border-radius: 17px; background: var(--fill); font-size: 17px; line-height: 22px; font-weight: 400; }
  .row .when input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .when input::-webkit-calendar-picker-indicator { position: absolute; inset: 0; width: 100%; height: 100%; }
  .when:focus-within b { color: var(--blue); }
  .hint { margin: -4px 16px 8px; min-height: 18px; }
  .status { text-align: center; margin: 8px 0 0; }
  .bad { color: var(--red); }
  .send { width: 100%; }
</style>
