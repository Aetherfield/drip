<script lang="ts">
  import { faMinus, faPlus } from '@fortawesome/free-solid-svg-icons';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, ApiError, loginUrl } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';

  let lucky = $state(true);
  let total = $state('10');
  let count = $state(5);
  let title = $state('');
  let pub = $state(false);
  let pwOn = $state(false);
  let pw = $state('');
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
    : cents < count ? `每份至少 0.01，${count} 份至少要 ${f(count)}`
    : cents > bal ? `雨额不够，还差 ${f(cents - bal)}`
    : !title.trim() ? '写一句祝福'
    : pwOn && !pw.trim() ? '口令还没填'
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
          kind: lucky ? 'lucky' : 'equal', total: f(cents), count, title: title.trim(), public: pub,
          password: pwOn ? pw : null, topicId, openAt: timeOn && openAt ? new Date(openAt).toISOString() : null,
        },
      });
      await refreshMe();
      go(`/r/${r.code}`);
    } catch (e) {
      err = e instanceof ApiError && e.code === 'balance' ? '雨额不够' : '没发出去，再试一次';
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
    <div class="seg" role="radiogroup" aria-label="类型">
      <button type="button" role="radio" aria-checked={lucky} class={{ on: lucky }} onclick={() => (lucky = true)}>拼手气</button>
      <button type="button" role="radio" aria-checked={!lucky} class={{ on: !lucky }} onclick={() => (lucky = false)}>均分</button>
    </div>

    <div class="group">
      <label class="row"><span class="k">总额</span><input class="num big" inputmode="decimal" bind:value={total} /><span class="drop" aria-hidden="true"></span></label>
      <div class="row"><span class="k">份数</span>
        <span class="stepper">
          <button type="button" aria-label="少一份" onclick={() => step(-1)}><Icon icon={faMinus} size={14} /></button>
          <input class="num" inputmode="numeric" aria-label="份数" value={count} oninput={(e) => step(Number((e.target as HTMLInputElement).value || 1) - count)} />
          <button type="button" aria-label="多一份" onclick={() => step(1)}><Icon icon={faPlus} size={14} /></button>
        </span>
      </div>
      <label class="row"><span class="k">祝福</span><input bind:value={title} maxlength="40" placeholder="冬至快乐，见者有份" /></label>
    </div>
    <p class="footnote hint">
      {#if lucky}每人随机，最少 0.01{:else if cents > 0}每人 <span class="num">{f(Math.floor(cents / count))}</span>{/if}
    </p>

    <div class="group">
      <label class="row"><span class="k grow">出现在广场<span class="footnote sub">{pub ? '所有人都能在广场看到' : '关着时，只有拿到链接的人能抢'}</span></span><input type="checkbox" class="switch" bind:checked={pub} /></label>
      <label class="row"><span class="k">帖子</span><input bind:value={topic} inputmode="url" placeholder="可选：linux.do/t/… 帖子链接" /></label>
      <label class="row"><span class="k grow">口令</span><input type="checkbox" class="switch" bind:checked={pwOn} /></label>
      {#if pwOn}<label class="row"><input bind:value={pw} maxlength="64" placeholder="抢的人要输入这个" /></label>{/if}
      <label class="row"><span class="k grow">定时开抢</span><input type="checkbox" class="switch" bind:checked={timeOn} /></label>
      {#if timeOn}<label class="row"><input type="datetime-local" bind:value={openAt} /></label>{/if}
    </div>

    <p class={["status footnote", { bad: !!problem }]} role="status">
      {#if problem}{problem}{:else}发完雨额还剩 <Amount value={f(bal - cents)} />{/if}
    </p>
    {#if err}<p class="status bad">{err}</p>{/if}
    <button class="btn btn-dark send" disabled={!!problem || busy}>塞进红包 · <Amount value={Number.isFinite(cents) ? f(cents) : '0.00'} /></button>
    <p class="footnote center">没抢完的部分 24 小时后自动退回。</p>
  </form>
  {/if}
</main>

<style>
  form { display: flex; flex-direction: column; gap: 12px; margin-top: 20px; }
  .seg { display: grid; grid-template-columns: 1fr 1fr; padding: 2px; border-radius: 10px; background: var(--fill); }
  .seg button { height: 34px; border-radius: 8px; font-size: 15px; font-weight: 500; }
  .seg .on { background: #fff; box-shadow: 0 2px 6px rgba(0,0,0,0.12); font-weight: 600; }
  .k { flex: none; min-width: 64px; }
  .grow { flex: 1; display: flex; flex-direction: column; }
  .sub { margin-top: 2px; }
  .row input:not([type=checkbox]) { flex: 1; min-width: 0; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; padding: 6px 0; }
  .row input.big { font-size: 22px; }
  .row input[type=datetime-local] { text-align: left; }
  .stepper { margin-left: auto; display: inline-flex; align-items: center; gap: 4px; }
  .stepper button { width: 36px; height: 36px; border-radius: 18px; background: var(--fill); display: inline-flex; align-items: center; justify-content: center; }
  .stepper input { width: 64px !important; flex: none !important; text-align: center !important; }
  .hint { margin: -4px 16px 8px; min-height: 18px; }
  .switch { appearance: none; width: 51px; height: 31px; border-radius: 16px; background: rgba(120,120,128,0.16); position: relative; cursor: pointer; transition: background 0.25s; flex: none; margin: 0; }
  .switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 27px; height: 27px; border-radius: 50%; background: #fff; box-shadow: 0 3px 8px rgba(0,0,0,0.15); transition: transform 0.25s cubic-bezier(.2,.8,.2,1); }
  .switch:checked { background: var(--green); }
  .switch:checked::after { transform: translateX(20px); }
  .status { text-align: center; margin: 8px 0 0; }
  .bad { color: var(--red); }
  .send { width: 100%; }
  .center { text-align: center; margin: 0; }
</style>
