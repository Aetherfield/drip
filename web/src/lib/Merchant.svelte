<script lang="ts">
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { api, ApiError } from './api';
  import { shake, unfold } from './motion';

  type M = { pid: string; hasSecret: boolean; feeIn: number; feeOut: number; dailyOut: string; min: string; depositOn: boolean; withdrawOn: boolean; usedToday: string; pendingOut: number; stuck: { id: string; user: string; amount: string; at: string; pid: string | null }[]; blocked: 'mint_on' | 'minted' | null };
  let m = $state<M | null>(null);
  let secret = $state('');
  let busy = $state(false);
  let msg = $state('');
  let bad = $state(false);
  let button = $state<HTMLButtonElement>();
  const ERR: Record<string, string> = {
    bad_input: t('有格子没填对：费率是 0–50 的整数，金额最多两位小数'), need_secret: t('换 Client ID 要连密钥一起填'),
    pending_out: t('还有转出没查清，等它们结束再换 Client ID'), mint_on: t('测试雨额还开着，不能开转入转出'), minted: t('账上还有测试雨额，要先清空'),
  };
  const BLOCK = {
    mint_on: t('现在谁都能白领测试雨额。先关掉它、清空测试数据，才能打开转入和转出，不然假雨额会被换成你的真 LDC。'),
    minted: t('账上还有领过的测试雨额。先清空测试数据，才能打开转入和转出。'),
  };
  const say = (text: string, b = false) => { msg = text; bad = b; if (b) shake(button); };

  onMount(async () => { m = await api<M>('/admin/merchant'); });
  async function save() {
    if (!m) return;
    busy = true; msg = '';
    try {
      m = await api<M>('/admin/merchant', { body: { ...m, feeIn: Number(m.feeIn), feeOut: Number(m.feeOut), secret } });
      secret = ''; say(t('保存好了'));
    } catch (e) { say(e instanceof ApiError ? (ERR[e.code] ?? e.code) : t('没存上'), true); }
    finally { busy = false; }
  }
  let sure = $state('');
  async function settle(id: string, paid: boolean) {
    const k = id + paid;
    if (sure !== k) { sure = k; setTimeout(() => { if (sure === k) sure = ''; }, 4000); return; }
    busy = true; sure = '';
    try { m = await api<M>(`/admin/withdraw/${id}`, { body: { paid } }); } catch { say(t('没存上'), true); } finally { busy = false; }
  }
  async function test() {
    busy = true; msg = '';
    try {
      const r = await api<{ ok: boolean; why: string | null }>('/admin/merchant/test', { body: {} });
      r.ok ? say(t('Credit 认得这组密钥')) : say(t('不对劲：{0}', r.why ?? t('没有答复')), true);
    } catch (e) { say(e instanceof ApiError && e.code === 'need_secret' ? t('先存好 Client ID 和密钥') : t('没连上'), true); }
    finally { busy = false; }
  }
</script>

{#if !m}
  <div class="bone" style="height: 320px" aria-busy="true"></div>
{:else}
  <form onsubmit={(e) => { e.preventDefault(); save(); }}>
    {#if m.blocked}<p class="warn" transition:slide={unfold()}>{BLOCK[m.blocked]}</p>{/if}
    {#if m.stuck.length}
      <h2 class="section-head">{t('一天还没查清的转出')}</h2>
      <div class="group">
        {#each m.stuck as o (o.id)}
          <div class="row"><span class="grow st"><span>{o.user} · {o.amount} LDC</span><span class="footnote copy whole">{o.id}</span></span>
            <button type="button" class="small" disabled={busy} onclick={() => settle(o.id, true)}>{sure === o.id + true ? t('确认付过了') : t('付过了')}</button>
            <button type="button" class="small" disabled={busy} onclick={() => settle(o.id, false)}>{sure === o.id + false ? t('确认退回') : t('退回')}</button></div>
        {/each}
      </div>
      <p class="footnote under">{t('先去 Credit 用订单号查一下有没有付出去。付过了却点退回，这笔就亏了。')}</p>
    {/if}
    <h2 class="section-head">{t('Credit 集市应用')}</h2>
    <div class="group">
      <label class="row"><span class="k">Client ID</span><input bind:value={m.pid} autocomplete="off" spellcheck="false" placeholder={t('还没填')} /></label>
      <label class="row"><span class="k">{t('密钥')}</span><input type="text" class="masked" data-1p-ignore data-lpignore="true" data-bwignore spellcheck="false" autocapitalize="off" bind:value={secret} autocomplete="off" placeholder={m.hasSecret ? t('已存好，要换才填') : 'Client Secret'} /></label>
    </div>
    <p class="footnote under">{t('在 credit.linux.do 的集市单独建一个应用，')}<b>{t('不要开测试模式')}</b>{t('：开着时别人付不了款，只有你自己能付，而且不扣钱也算到账。密钥加密后存库，存进去就不再显示。')}</p>

    <h2 class="section-head">{t('费率和上限')}</h2>
    <div class="group">
      <label class="row"><span class="k">{t('转入手续费')}</span><input class="num" type="number" min="0" max="50" step="1" bind:value={m.feeIn} /><span class="unit">%</span></label>
      <label class="row"><span class="k">{t('转出手续费')}</span><input class="num" type="number" min="0" max="50" step="1" bind:value={m.feeOut} /><span class="unit">%</span></label>
      <label class="row"><span class="k">{t('每日转出上限')}</span><input class="num" inputmode="decimal" bind:value={m.dailyOut} /><span class="unit">LDC</span></label>
      <label class="row"><span class="k">{t('单笔最少')}</span><input class="num" inputmode="decimal" bind:value={m.min} /><span class="unit">LDC</span></label>
    </div>
    <p class="footnote under">{t('要和你的 Credit 等级一致。转入填低了，差价由你垫；转出那格只影响显示，实际扣多少看 Credit 的分发费率。今天已转出 {0}{1}。你自己在 Credit 花掉的也占这个上限，站里看不到。', m.usedToday, m.pendingOut ? t('，{0} 笔还没查清', m.pendingOut) : '')}</p>

    <div class="group">
      <label class="row"><span class="grow">{t('开放转入')}</span><input type="checkbox" class="switch" bind:checked={m.depositOn} disabled={!!m.blocked} /></label>
      <label class="row"><span class="grow">{t('开放转出')}</span><input type="checkbox" class="switch" bind:checked={m.withdrawOn} disabled={!!m.blocked} /></label>
    </div>
    <div class="two">
      <button type="button" class="btn btn-plain" disabled={busy || !m.hasSecret} onclick={test}>{t('测一下密钥')}</button>
      <button class="btn btn-dark" bind:this={button} disabled={busy}>{t('保存')}</button>
    </div>
    {#if msg}<p class={['footnote under', { bad }]} role="status">{msg}</p>{/if}
  </form>
{/if}

<style>
  .st { display: flex; flex-direction: column; min-width: 0; overflow-wrap: anywhere; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; }
  form { max-width: 560px; }
  .section-head:first-of-type { margin-top: 12px; }
  .warn { margin: 0 0 8px; padding: 14px 16px; border-radius: var(--r-card); background: color-mix(in srgb, #ff9500 16%, var(--card)); font-size: 15px; }
  .k { flex: none; min-width: 104px; }
  .grow { flex: 1; }
  .row input:not(.switch) { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  input[type='number'] { appearance: textfield; -moz-appearance: textfield; }
  .unit { width: 34px; font-size: 13px; color: var(--label2); }
  .under { margin: 8px 16px 20px; }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 16px; }
  .two + .under { margin-top: 12px; }
  .bad { color: var(--red); }
</style>
