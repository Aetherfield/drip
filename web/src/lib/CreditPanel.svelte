<script lang="ts">
  import { t } from './i18n.svelte';
  import { fly } from 'svelte/transition';
  import Amount from './Amount.svelte';
  import Icon from './Icon.svelte';
  import { dur, shake } from './motion';
  import { api, ApiError, fee, money, toCents, type Credit } from './api';

  let { dir, credit, balance, ondone }: { dir: 'in' | 'out'; credit: Credit; balance: string; /** With what to say once the panel is gone; empty when it did not work. */ ondone: (said: string) => void } = $props();
  let amount = $state('');
  let busy = $state(false);
  let msg = $state('');
  let bad = $state(false);
  let button = $state<HTMLButtonElement>();

  const cents = $derived(toCents(amount));
  const rate = $derived(dir === 'in' ? credit.feeIn : credit.feeOut);
  // Everything but what is held can leave.
  const free = $derived(Math.max(0, toCents(balance) - (credit.held ? toCents(credit.held) : 0)));
  const cut = $derived(cents > 0 ? fee(cents, rate) : 0);
  const net = $derived(cents > 0 ? cents - cut : 0);
  const problem = $derived(
    !(cents > 0) ? ' '
    : cents < toCents(credit.min) ? t('最少 {0}', credit.min)
    : dir === 'out' && cents > toCents(balance) ? t('雨额不够')
    : dir === 'out' && cents > free ? t('现在最多转出 {0}', money(free))
    : dir === 'out' && cents > toCents(credit.leftToday) ? t('全站今天只剩 {0} 可以转出', credit.leftToday) : '');
  const ERR: Record<string, string> = { off: t('现在没开放'), unpaid: t('你有 5 笔没付的转入，过一小时再开新的'), min: t('金额太小'), daily: t('全站今天的转出额度用完了，明天再来'), balance: t('雨额不够'), frozen: t('有争议没还清，先不能转出'), held: t('有一部分雨额因为争议冻结了') };

  async function submit() {
    if (problem || busy) return;
    busy = true; msg = ''; bad = false;
    try {
      if (dir === 'in') {
        const r = await api<{ id: string; action: string; fields: Record<string, string> }>('/credit/deposit', { body: { amount: money(cents) } });
        try { sessionStorage.setItem('drip.deposit', r.id); } catch {}
        // Credit's cashier takes a form post.
        const f = Object.assign(document.createElement('form'), { method: 'POST', action: r.action });
        for (const [name, value] of Object.entries(r.fields)) f.append(Object.assign(document.createElement('input'), { type: 'hidden', name, value }));
        document.body.append(f);
        f.submit();
        return;
      }
      const r = await api<{ status: string; note: string | null; net: string }>('/credit/withdraw', { body: { amount: money(cents) } });
      bad = r.status === 'failed';
      const said = r.status === 'done' ? t('转出去了，{0} LDC 会先进 Credit 的待到账', r.net)
        : r.status === 'failed' ? t('Credit 没收：{0}。雨额已退回', r.note ?? '')
        : t('Credit 没有明确答复，几分钟内会自动查清：要么到账，要么退回');
      if (r.status !== 'failed') amount = '';
      if (bad) msg = said;
      ondone(bad ? '' : said);
    } catch (e) {
      bad = true; msg = e instanceof ApiError ? (ERR[e.code] ?? t('出错了，等会再试')) : t('网络不太好');
    } finally { busy = false; if (bad) shake(button); }
  }
</script>

<form class="panel" onsubmit={(e) => { e.preventDefault(); submit(); }}>
  <div class="group">
    <label class="row"><span class="k">{dir === 'in' ? t('付多少 LDC') : t('转出多少')}</span><input class="num" inputmode="decimal" bind:value={amount} placeholder="0.00" />{#if dir === 'out'}<button type="button" class="all" onclick={() => (amount = money(Math.min(free, toCents(credit.leftToday))))}>{t('全部')}</button>{/if}</label>
    <div class="row"><span class="k">{t('Credit 手续费 {0}%', rate)}</span><span class="num v">{money(cut)}</span></div>
    <div class="row"><span class="k headline">{dir === 'in' ? t('到账雨额') : t('对方到账 LDC')}</span><span class="v">{#if dir === 'in'}<Amount value={money(net)} tween />{:else}<span class="num">{money(net)}</span>{/if}</span></div>
  </div>
  {#if dir === 'out' && credit.held}<p class="footnote">{t('有 {0} 雨额因为争议冻结了，原因在上面。', credit.held)}</p>{/if}
  <p class="footnote">
    {#if dir === 'in'}{t('手续费是 Credit 从收款里扣的，本站不另外收。付款时会跳到 Credit 输支付密码。付完在 Credit 发起争议，会按原价扣回 {0} 雨额，不够扣就冻结账号。', cents > 0 ? money(cents) : t('付的'))}
    {:else}{t('全站今天还能转出 {0} / {1}。', credit.leftToday, credit.dailyOut)}{/if}
  </p>
  {#if dir === 'out'}
    <a class="keep" href="/send">
      <span class="ic"><Icon icon="drop" size={20} /></span>
      <span class="say"><span class="headline">{t('不如发个红包')}</span><span class="footnote">{cents > 0 && !problem ? t('转出要被扣掉 {0}，只到账 {1}。发成红包一分不扣，{2} 全到大家手里。', money(cut), money(net), money(cents)) : t('转出要扣 {0}%。发成红包一分不扣，全到大家手里，雨额也能接着流动。', rate)}</span></span>
    </a>
  {/if}
  <button class="btn btn-dark" bind:this={button} disabled={!!problem || busy}>{busy ? t('稍等…') : problem.trim() || (dir === 'in' ? t('去 Credit 付款') : t('确认转出'))}</button>
  {#if msg}<p class={['footnote', { bad }]} role="status" in:fly={{ y: 8, duration: dur(260) }}>{msg}</p>{/if}
</form>

<style>
  .panel { display: flex; flex-direction: column; gap: 12px; padding: 16px 0 4px; }
  .k { flex: none; }
  .row input { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 22px; }
  .v { margin-left: auto; }
  .all { min-height: 44px; padding: 0 4px; color: var(--blue); font-size: 15px; }
  p { margin: 0 16px; }
  .keep { display: flex; align-items: center; gap: 14px; padding: 14px 16px; border-radius: var(--r-card); background: color-mix(in srgb, var(--blue) 12%, var(--card)); }
  .ic { flex: none; width: 40px; height: 40px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; background: linear-gradient(180deg, #5ac8fa, #0a7aff); color: #fff; }
  .say { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
  .bad { color: var(--red); }
</style>
