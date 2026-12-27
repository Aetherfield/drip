<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import Amount from '../lib/Amount.svelte';
  import Passwords from '../lib/Passwords.svelte';
  import SplitDemo from '../lib/SplitDemo.svelte';
  import { nameOf, type Human } from '../lib/human';
  import Menu from '../lib/Menu.svelte';
  import Tile from '../lib/Tile.svelte';
  import Stepper from '../lib/Stepper.svelte';
  import When from '../lib/When.svelte';
  import Slider from '../lib/Slider.svelte';
  import { onMount, untrack } from 'svelte';
  import { slide } from 'svelte/transition';
  import { shake, unfold } from '../lib/motion';
  import { api, ApiError, avatar, loginUrl } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';
  import Dress from '../lib/Dress.svelte';
  import Coin from '../lib/Coin.svelte';
  import { inPoints, type Points } from '../lib/points';
  import Seg from '../lib/Seg.svelte';
  import NewRiddle from './NewRiddle.svelte';
  import NewContest from './NewContest.svelte';
  import { rainOf, type Cover } from '../lib/cover';

  let { referee = null }: { /** The 判定器 to begin with. */ referee?: string | null } = $props();
  // Kinds that not everybody has yet.
  type What = 'packet' | 'riddle' | 'contest';
  const kinds = $derived([['packet', t('红包')], ...(session.me?.features?.includes('riddle') ? [['riddle', t('判定器')]] : []), ...(session.me?.features?.includes('contest') ? [['contest', t('比代码')]] : [])] as [What, string][]);
  let what = $state<What>(untrack(() => referee) ? 'riddle' : 'packet');
  let cover = $state<Cover>('red'), link = $state(''), linkBad = $state(''), page = $state(''), pageAuto = $state(false);

  let currency = $state('drip'), coin = $state<Points | null>(null);
  /** Paid by an account elsewhere: nothing is taken here. */
  const ldc = $derived(currency === 'ldc'), away = $derived(ldc || !!coin), k = $derived(coin?.step ?? 1);
  let hasMerchant = $state<boolean | null>(null);
  onMount(async () => { try { hasMerchant = !!(await api<{ pid: string | null }>('/merchant')).pid; } catch {} });
  let kind = $state<'lucky' | 'equal'>('lucky');
  let rule = $state<'double' | 'band' | 'cut'>('double');
  let spread = $state(20);
  type Way = 'double' | 'band' | 'cut' | 'equal';
  const way = $derived<Way>(kind === 'equal' ? 'equal' : rule);
  const setWay = (w: Way) => { if (w === 'equal') kind = 'equal'; else { kind = 'lucky'; rule = w; } };
  const WAYS = [['double', t('拼手气'), t('每份在 0.01 到剩余均值的两倍之间随机，微信那种')], ['band', t('拼手气，差不多'), t('每份都在均值上下浮动')], ['cut', t('拼手气，拉大差距'), t('可能有人拿走一大半，也可能只有 0.01')], ['equal', t('均分'), t('每人一样多')]] as const;
  /** Used when nothing else is written. */
  const WISH = t('恭喜发财，大吉大利');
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
  let tokensOk = $state(true), everyone = $state(true);
  type Check = Human['kind'];
  const CHECKS: Record<Check, string> = { cap: t('浏览器算道题，没有图'), turnstile: t('Cloudflare，偶尔点一下'), hcaptcha: t('更严，可能要选图'), recaptcha: t('Google 的，要打个勾，可能要选图'), geetest: t('国内的，拖滑块'), prosopo: t('要打个勾，可能要选图'), altcha: t('也是算题，没有图'), drip: t('拖一下就好'), friendly: t('德国的，自己算题'), yandex: t('俄国的，要打勾，没有中文'), mtcaptcha: t('要认字'), tencent: t('国内的，弹窗出题') };
  let on = $state<Check[]>([]); // those the 站长 offers
  let checks = $state<Check[]>([]);
  onMount(async () => { try { on = (await api<{ on: Check[] }>('/checks')).on; } catch {} });
  let busy = $state(false);
  let err = $state('');

  const cents = $derived.by(() => {
    const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(total.trim());
    return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : NaN;
  });
  const bal = $derived(Math.round(Number(session.me?.balance ?? 0) * 100));
  const f = (c: number) => (c / 100).toFixed(2);
  const nextHour = () => { const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); return new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
  const problem = $derived(
    !(cents > 0) ? t('先填个总额')
    : cents > 1e8 ? t('一个红包最多 1000000')
    : coin && !coin.account ? t('先填 {0} 的密钥', coin.host)
    : coin && cents % k ? t('总额要是 {0} 的整数倍', inPoints(k, k))
    : cents < count * k ? t('每份至少 {0}，{1} 份至少要 {2}', coin ? inPoints(k, k) : '0.01', count, coin ? inPoints(count * k, k) : f(count))
    : ldc && hasMerchant === false ? t('先配置你的 LDC 商户')
    : !away && cents > bal ? t('雨额不够，还差 {0}', f(cents - bal))
    : pwOn && pwBad ? pwBad
    : timeOn && !openAt ? t('选个开抢时间')
    : timeOn && +new Date(openAt) < Date.now() - 60_000 ? t('开抢时间已经过了')
    : timeOn && +new Date(openAt) > Date.now() + 7 * 86400_000 ? t('开抢时间最多定在 7 天内')
    : linkBad ? linkBad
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
          currency: coin ? 'points' : currency, ...(coin ? { points: coin.id } : {}), kind, rule, spread, total: f(cents), count, title: title.trim() || WISH, public: pub,
          passwords: pwOn ? pws : [], hint: pwOn ? hint.trim() : '', ttlHours: Number(ttl), topicId, openAt: timeOn && openAt ? new Date(openAt).toISOString() : null,
          minLevel: Number(level), tokensOk, ...(everyone ? {} : { raise: false }), ...(page.trim() ? { page: page.trim(), pageAuto } : {}), checks, cover, link,
      };
      const form = JSON.stringify(body);
      if (form !== last.form) last = { form, id: crypto.randomUUID() };
      const r = await api<{ code: string }>('/packets', { body: { ...body, requestId: last.id } });
      refreshMe();
      go(`/r/${r.code}`); // the envelope on this page becomes the one on the next
    } catch (e) {
      err = e instanceof ApiError && e.code === 'link' ? t('这个链接有人用了，换一个') : e instanceof ApiError && e.code === 'balance' ? (coin ? t('你在 {0} 的余额不够，要算上别的还没发完的', coin.host) : t('雨额不够')) : e instanceof ApiError && e.code === 'no_key' ? t('密钥不对了，换一个') : e instanceof ApiError && e.code === 'points_down' ? t('{0} 没回答，等会再试', coin?.host ?? '') : e instanceof ApiError && e.code === 'no_points' ? t('这种积分站长刚关了') : e instanceof ApiError && e.code === 'no_merchant' ? t('先配置你的 LDC 商户') : e instanceof ApiError && e.code === 'held' ? t('有一部分雨额因为争议冻结了，去雨额页看看') : e instanceof ApiError && e.code === 'check_off' ? t('选的验证刚被站长关了，重新选一下') : e instanceof ApiError && e.code === 'banned' ? t('你的号被站长封了') : e instanceof ApiError && e.code === 'frozen' ? t('有争议没还清，先不能发红包') : t('没发出去，再试一次');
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
  {#if kinds.length > 1}<div class="what"><Seg label={t('发什么')} bind:value={what} options={kinds} /></div>{/if}
  {#if what === 'riddle'}<div class="other"><NewRiddle start={referee} /></div>{:else if what === 'contest'}<div class="other"><NewContest /></div>{:else}
  <form onsubmit={submit}><div class="cols">
    <div class="col hero">
      <!-- What they will get. The wish is written right on it. -->
      <div class="env" data-cover={cover} style:--rain={rainOf(cover)} style="view-transition-name: packet">
        <div class="front"></div>
        <div class="flap">
          {#if avatar(session.me?.user?.avatar ?? null, 96)}<img src={avatar(session.me!.user!.avatar, 96)} alt="" width="44" height="44" />{/if}
          <span class="from">{t('{0} 的红包', session.me?.user?.username)}</span>
          <textarea rows="2" bind:value={title} maxlength="40" placeholder={WISH} aria-label={t('祝福')} onkeydown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}></textarea>
        </div>
        <span class="coin" aria-hidden="true">{t('拆')}</span>
      </div>
      <label class="sum">
        <input inputmode="decimal" aria-label={t('总额')} bind:value={total} style="width:{Math.max(1, total.length) + 0.12}ch" autocomplete="off" />{#if away}<span class="ldc">{coin?.unit ?? 'LDC'}</span>{:else}<span class="drop" aria-hidden="true"></span>{/if}
      </label>
      {#if k === 1}<SplitDemo {kind} {rule} {spread} {cents} {count} />{/if}
    </div>

    <div class="col main">
      <div class="group">
        <div class="row"><Tile icon="people" tint="#0a84ff" /><span class="k">{t('份数')}</span>
          <span class="grow"></span><Stepper less={t('少一份')} more={t('多一份')} onstep={step} atMin={count <= 1}>
            <input class="num count" inputmode="numeric" aria-label={t('份数')} value={count} style="width:{Math.max(2, String(count).length) + 0.6}ch" oninput={(e) => step(Number((e.target as HTMLInputElement).value || 1) - count)} /></Stepper></div>
        <div class="row"><Tile icon="sliders" tint="#ff9500" /><span class="k">{t('怎么分')}</span>
          <Menu label={t('怎么分')} bind:value={() => way, setWay} options={WAYS} /></div>
        {#if way === 'band'}<label class="row" transition:slide={unfold()}><span class="k num">±{spread}%</span>
          <Slider min={1} max={100} bind:value={spread} label={t('上下浮动百分比')} /></label>{/if}
        <Coin bind:currency bind:coin ldc {hasMerchant} />
      </div>

      <div class="group">
        <Dress bind:cover bind:link bind:problem={linkBad} bind:page bind:pageAuto />
        <label class="row"><Tile icon="grid" tint="#5e5ce6" /><span class="k grow">{t('出现在广场')}</span><input type="checkbox" class="switch" bind:checked={pub} /></label>
        <label class="row"><Tile icon="key" tint="#ff375f" /><span class="k grow">{t('口令')}{#if pwOn}<span class="footnote sub">{t('几个口令开同一个红包，每人只能抢一次。粘贴多行会拆开')}</span>{/if}</span><input type="checkbox" class="switch" bind:checked={pwOn} /></label>
        {#if pwOn}<div transition:slide={unfold()}>
          <Passwords bind:values={pws} bind:problem={pwBad} />
          <label class="row"><span class="k">{t('提示')}</span><input bind:value={hint} maxlength="100" placeholder={t('可选：口令藏在一楼最后一句')} /></label>
        </div>{/if}
        <div class="row"><Tile icon="lock" tint="#30b0c7" /><span class="k">{t('谁能抢')}</span>
          <Menu label={t('谁能抢')} bind:value={level} options={[['0', t('所有人')], ['1', t('{0} 级以上', 1)], ['2', t('{0} 级以上', 2)], ['3', t('{0} 级以上', 3)]]} /></div>
        {#if on.length}<div class="row"><Tile icon="gauge" tint="#ff9500" /><span class="k">{t('人机验证')}</span>
          <Menu label={t('人机验证')} bind:values={checks} none={t('不用')} options={on.map((k) => [k, nameOf(k), CHECKS[k]] as const)} /></div>{/if}
        {#if !away}<label class="row" transition:slide={unfold()}><Tile icon="plus" tint="#34c759" /><span class="k grow">{t('大家都能加注')}<span class="footnote sub">{t('谁都能往里多塞几份，没抢完的归你')}</span></span><input type="checkbox" class="switch" bind:checked={everyone} /></label>{/if}
        <label class="row"><Tile icon="terminal" tint="#8e8e93" /><span class="k grow">{t('允许令牌领')}{#if checks.length && tokensOk}<span class="footnote sub">{t('程序用令牌领不用过验证')}</span>{/if}</span><input type="checkbox" class="switch" bind:checked={tokensOk} /></label>
      </div>

      <div class="group">
        <label class="row"><Tile icon="clock" tint="#ff3b30" /><span class="k grow">{t('定时开抢')}</span><input type="checkbox" class="switch" bind:checked={timeOn} onchange={() => { if (timeOn && !openAt) openAt = nextHour(); }} /></label>
        {#if timeOn}<div class="row" transition:slide={unfold()}><span class="k grow">{t('开抢时间')}</span>
          <When label={t('开抢时间')} bind:value={openAt} days={7} /></div>{/if}
        <div class="row"><Tile icon="back" tint="#af52de" /><span class="k">{away ? t('多久后结束') : t('没抢完就退回')}</span>
          <Menu label={t('多久后退回')} bind:value={ttl} options={TTL} /></div>
        <label class="row"><Tile icon="link" tint="#007aff" /><span class="k">{t('帖子')}</span><input bind:value={topic} inputmode="url" placeholder={t('可选：linux.do/t/… 帖子链接')} /></label>
      </div>
    </div>

    <div class="col tail">
      <div class="cta">
        <button class="btn btn-send" bind:this={button} disabled={!!problem || busy}>{t('塞进红包')}</button>
        <p class={["status footnote", { bad: err || (!away && cents > bal) }]} role="status">
          {#if err}{err}{:else if problem}{problem}{:else if ldc}{t('有人抢到才从你的 Credit 扣，先确认余额够 {0}', f(cents))}{:else if coin}{t('有人抢到才从你在 {0} 的账户扣，先留够', coin.host)}{:else}{t('发完雨额还剩')} <Amount value={f(bal - cents)} />{/if}
        </p>
      </div>
    </div>
  </div></form>
  {/if}{/if}
</main>

<style>
  form, .other { margin-top: 16px; } .what { max-width: 420px; margin-top: 14px; }
  .col { --gap: 20px; }
  .group + .group { margin-top: 20px; }
  .main { margin-top: 24px; }
  .ban { margin: 12px 0 0; color: var(--red); }
  .k { flex: none; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .sub { margin-top: 2px; }
  .row input:not([type=checkbox], [type=range]) { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; padding: 6px 0; }
  .row input.count { flex: none; text-align: center; padding: 0; }

  .env { position: relative; width: 100%; max-width: 420px; height: 300px; margin: 0 auto; border-radius: 30px; overflow: hidden; color: #fff; background: linear-gradient(180deg, var(--e3) 30%, var(--e4) 60%, var(--e5)); box-shadow: 0 18px 44px light-dark(color-mix(in srgb, var(--e6) 30%, transparent), rgba(0, 0, 0, 0.5)); }
  .flap { position: absolute; inset: 0 0 auto; height: 72%; padding: 26px 24px 0; display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; background: linear-gradient(180deg, var(--e1), var(--e2)); z-index: 0; clip-path: ellipse(98% 100% at 50% 0); }
  .flap img { border-radius: 50%; }
  .from { font-size: 15px; opacity: 0.9; }
  textarea { width: 100%; margin: 4px 0 0; padding: 0; resize: none; border: 0; outline: none; background: transparent; color: #fff; font: inherit; font-size: 26px; line-height: 32px; font-weight: 700; text-align: center; caret-color: #ffe2a8; field-sizing: content; max-height: 64px; }
  textarea::placeholder { color: rgba(255, 255, 255, 0.62); }
  .coin { position: absolute; left: 50%; top: 72%; width: 72px; height: 72px; margin: -36px 0 0 -36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 28px; font-weight: 700; color: #7a4310; background: radial-gradient(circle at 35% 28%, #ffeec4, #f3cf86 55%, #e2b25c); box-shadow: 0 8px 20px rgba(90, 10, 5, 0.4), inset 0 0 0 3px rgba(255, 255, 255, 0.35); }
  .sum { display: flex; align-items: baseline; justify-content: center; margin: 22px 0 6px; font-size: 68px; line-height: 1.1; font-weight: 600; letter-spacing: -0.03em; font-variant-numeric: tabular-nums; cursor: text; }
  .sum input { max-width: 78%; padding: 0; border: 0; outline: none; background: transparent; font: inherit; letter-spacing: inherit; text-align: center; caret-color: var(--blue); }
  .sum .drop { width: 0.46em; height: 0.6em; margin-left: 0.14em; }
  .ldc { margin-left: 0.3em; font-size: 24px; letter-spacing: 0; color: var(--label2); }

  .cta { margin-top: 20px; }
  .btn-send { width: 100%; color: #fff; background: linear-gradient(180deg, #ee5145, #d8352a); box-shadow: 0 6px 18px light-dark(rgba(200, 40, 30, 0.22), rgba(0, 0, 0, 0.4)), inset 0 0.75px 0 rgba(255, 255, 255, 0.35); }
  .btn-send[disabled] { opacity: 1; color: var(--label3); background: var(--fill); box-shadow: none; }
  .status { text-align: center; margin: 10px 0 0; }
  .bad { color: var(--red); }
  /* On a phone it stays in reach; the list fades out under it. */
  @media (max-width: 879px) {
    .cta { position: sticky; bottom: 0; z-index: 5; margin-inline: calc(var(--pad) * -1); padding: 26px var(--pad) max(12px, env(safe-area-inset-bottom)); background: linear-gradient(transparent, var(--bg) 46%); pointer-events: none; }
    .cta > * { pointer-events: auto; }
  }
  @media (min-width: 880px) {
    .main { margin-top: 0; }
    .env { height: 340px; }
    .cta { max-width: 420px; margin-inline: auto; }
  }
</style>
