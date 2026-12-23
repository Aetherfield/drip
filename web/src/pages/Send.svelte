<script lang="ts">
  import { faMinus, faPlus } from '@fortawesome/free-solid-svg-icons';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import Passwords from '../lib/Passwords.svelte';
  import SplitRule from '../lib/SplitRule.svelte';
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
  const TTL = [['1', '1 小时'], ['6', '6 小时'], ['24', '1 天'], ['72', '3 天'], ['168', '7 天']] as const;
  let button = $state<HTMLButtonElement>();
  let timeOn = $state(false);
  let openAt = $state('');
  let topic = $state('');
  const topicId = $derived(Number(/\/t\/(?:[^/\s]+\/)?(\d+)/.exec(topic)?.[1] ?? 0) || null);
  let busy = $state(false);
  let err = $state('');

  const cents = $derived.by(() => {
    const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(total.trim());
    return m ? Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')) : NaN;
  });
  const bal = $derived(Math.round(Number(session.me?.balance ?? 0) * 100));
  const f = (c: number) => (c / 100).toFixed(2);
  const problem = $derived(
    !(cents > 0) ? '先填个总额'
    : cents > 1e8 ? '一个红包最多 1000000'
    : cents < count ? `每份至少 0.01，${count} 份至少要 ${f(count)}`
    : ldc && hasMerchant === false ? '先配置你的 LDC 商户'
    : !ldc && cents > bal ? `雨额不够，还差 ${f(cents - bal)}`
    : !title.trim() ? '写一句祝福'
    : pwOn && pwBad ? pwBad
    : timeOn && !openAt ? '选个开抢时间'
    : topic.trim() && !topicId ? '帖子链接认不出来'
    : '');
  const step = (d: number) => (count = Math.min(1000, Math.max(1, count + d)));

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    if (problem || busy) return;
    busy = true; err = '';
    try {
      const r = await api<{ code: string }>('/packets', {
        body: {
          currency, kind, rule, spread, total: f(cents), count, title: title.trim(), public: pub,
          passwords: pwOn ? pws : [], hint: pwOn ? hint.trim() : '', ttlHours: Number(ttl), topicId, openAt: timeOn && openAt ? new Date(openAt).toISOString() : null,
        },
      });
      refreshMe();
      go(`/r/${r.code}`, button);
    } catch (e) {
      err = e instanceof ApiError && e.code === 'balance' ? '雨额不够' : e instanceof ApiError && e.code === 'no_merchant' ? '先配置你的 LDC 商户' : e instanceof ApiError && e.code === 'held' ? '有一部分雨额因为争议冻结了，去雨额页看看' : e instanceof ApiError && e.code === 'frozen' ? '有争议没还清，先不能发红包' : '没发出去，再试一次';
      shake(button);
    } finally { busy = false; }
  }
</script>

<main class="page">
  <h1 class="large-title">发红包</h1>
  {#if !session.me?.user && !session.loading}
    <p class="subhead">发红包要先登录。</p>
    <a class="btn btn-dark" href={loginUrl()}>用 LINUX DO 登录</a>
  {:else}
  <form onsubmit={submit}>
    <Seg label="发什么" bind:value={currency} options={[['drip', '雨额'], ['ldc', 'LDC']]} />
    {#if ldc}<p class="footnote hint" transition:slide={unfold()}>
      {#if hasMerchant === false}要先<a href="/merchant" class="go">填好自己的 Credit 应用</a>。{:else}从你的 Credit 直接付给抢到的人，本站不经手也不垫付。Credit 会从到账里扣手续费，还占你的每日限额。{/if}
    </p>{/if}
    <Seg label="类型" bind:value={kind} options={[['lucky', '拼手气'], ['equal', '均分']]} />

    <div class="group">
      <label class="row"><span class="k">总额</span><input class="num big" inputmode="decimal" bind:value={total} />{#if ldc}<span class="footnote">LDC</span>{:else}<span class="drop" aria-hidden="true"></span>{/if}</label>
      <div class="row"><span class="k">份数</span>
        <span class="stepper">
          <button type="button" aria-label="少一份" onclick={() => step(-1)}><Icon icon={faMinus} size={14} /></button>
          <input class="num" inputmode="numeric" aria-label="份数" value={count} oninput={(e) => step(Number((e.target as HTMLInputElement).value || 1) - count)} />
          <button type="button" aria-label="多一份" onclick={() => step(1)}><Icon icon={faPlus} size={14} /></button>
        </span>
      </div>
      <label class="row"><span class="k">祝福</span><input bind:value={title} maxlength="40" placeholder="冬至快乐，见者有份" /></label>
    </div>
    {#if lucky}<div transition:slide={unfold()}><SplitRule bind:rule bind:spread {cents} {count} /></div>
    {:else if cents > 0}<p class="footnote hint">每人 <span class="num">{f(Math.floor(cents / count))}</span></p>{/if}

    <div class="group">
      <label class="row"><span class="k grow">出现在广场<span class="footnote sub">{pub ? '所有人都能在广场看到' : '关着时，只有拿到链接的人能抢'}</span></span><input type="checkbox" class="switch" bind:checked={pub} /></label>
      <label class="row"><span class="k">帖子</span><input bind:value={topic} inputmode="url" placeholder="可选：linux.do/t/… 帖子链接" /></label>
      <label class="row"><span class="k grow">口令<span class="footnote sub">{pwOn ? '几个口令开同一个红包，每人只能抢一次。粘贴多行会拆开' : '知道口令的人才能抢'}</span></span><input type="checkbox" class="switch" bind:checked={pwOn} /></label>
      {#if pwOn}<div transition:slide={unfold()}>
        <Passwords bind:values={pws} bind:problem={pwBad} />
        <label class="row line"><span class="k">提示</span><input bind:value={hint} maxlength="100" placeholder="可选：口令藏在一楼最后一句" /></label>
      </div>{/if}
      <label class="row"><span class="k grow">定时开抢</span><input type="checkbox" class="switch" bind:checked={timeOn} /></label>
      {#if timeOn}<label class="row line" transition:slide={unfold()}><input type="datetime-local" bind:value={openAt} /></label>{/if}
    </div>

    <Seg label="多久后退回" bind:value={ttl} options={TTL} small />
    <p class="footnote hint">{ldc ? '没抢完的部分不会扣你的 LDC，' : '没抢完的部分，'}开抢 {TTL.find(([v]) => v === ttl)?.[1]}后{ldc ? '红包结束' : '自动退回'}</p>

    <p class={["status footnote", { bad: !!problem }]} role="status">
      {#if problem}{problem}{:else if ldc}有人抢到才从你的 Credit 扣，先确认余额够 {f(cents)}{:else}发完雨额还剩 <Amount value={f(bal - cents)} />{/if}
    </p>
    {#if err}<p class="status bad">{err}</p>{/if}
    <button class="btn btn-dark send" bind:this={button} disabled={!!problem || busy}>塞进红包 · <Amount value={Number.isFinite(cents) ? f(cents) : '0.00'} unit={currency} /></button>
  </form>
  {/if}
</main>

<style>
  form { display: flex; flex-direction: column; gap: 12px; margin-top: 20px; }
  .go { color: var(--blue); }
  .k { flex: none; min-width: 64px; }
  .line { box-shadow: inset 0 0.5px 0 var(--sep); }
  .stepper button { transition: transform 0.35s cubic-bezier(0.3, 1.8, 0.4, 1); }
  .stepper button:active { transform: scale(0.8); }
  .grow { flex: 1; display: flex; flex-direction: column; }
  .sub { margin-top: 2px; }
  .row input:not([type=checkbox]) { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; padding: 6px 0; }
  .row input.big { font-size: 22px; }
  .row input[type=datetime-local] { text-align: left; }
  .stepper { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; }
  .stepper button { width: 36px; height: 36px; border-radius: 18px; background: var(--fill); display: inline-flex; align-items: center; justify-content: center; }
  .stepper input { width: 64px !important; flex: none !important; text-align: center !important; }
  .hint { margin: -4px 16px 8px; min-height: 18px; }
  .status { text-align: center; margin: 8px 0 0; }
  .bad { color: var(--red); }
  .send { width: 100%; }
</style>
