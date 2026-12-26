<script lang="ts">
  // What a 红包 is sent in: 雨额, LDC from one's own Credit app, or 三方积分 with a key of one's own.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { shake, unfold } from './motion';
  import { api, ApiError } from './api';
  import Menu from './Menu.svelte';
  import Tile from './Tile.svelte';
  import type { Points } from './points';
  /** `coin`: the 三方积分, if it is one. `ldc`: may it be LDC. */
  let { currency = $bindable(), coin = $bindable(null), ldc = false, hasMerchant = null, points = true }: { currency: string; coin?: Points | null; ldc?: boolean; hasMerchant?: boolean | null; points?: boolean } = $props();
  let all = $state<Points[]>([]), key = $state(''), busy = $state(false), msg = $state(''), change = $state(false), row = $state<HTMLElement>(), left = $state('');
  onMount(async () => { try { all = (await api<{ items: Points[] }>('/points')).items; } catch {} });
  $effect(() => { coin = points ? all.find((p) => p.id === currency) ?? null : null; });
  $effect(() => { if (!points && currency !== 'drip' && currency !== 'ldc') currency = 'drip'; });
  const options = $derived([['drip', t('雨额')], ...(ldc ? [['ldc', 'LDC']] : []), ...(points ? all.map((p) => [p.id, p.name, p.host]) : [])] as [string, string, string?][]);
  async function save() {
    if (!coin || busy || !key.trim()) return;
    busy = true; msg = '';
    try { const r = await api<{ account: string; available: string }>(`/points/${coin.id}/key`, { body: { key } }); const x = all.find((p) => p.id === currency)!; x.account = r.account; left = r.available; key = ''; change = false; }
    catch (e) { msg = e instanceof ApiError && e.code === 'bad_key' ? t('{0} 说这个密钥不对', coin.host) : e instanceof ApiError && e.code === 'points_down' ? t('{0} 没回答，等会再试', coin.host) : t('没存上，再试一次'); shake(row); }
    finally { busy = false; }
  }
</script>

{#if options.length > 1}<div class="row"><Tile icon="card" tint="#34c759" /><span class="k grow">{t('用什么发')}{#if currency === 'ldc'}<span class="footnote sub">{#if hasMerchant === false}{t('要先')}<a href="/merchant" class="go">{t('填好自己的 Credit 应用')}</a>{:else}{t('从你的 Credit 直接付，对方到账要扣手续费')}{/if}</span>{:else if coin?.account}<span class="footnote sub">{t('从 @{0} 在 {1} 的账户直接付', coin.account, coin.host)}{left ? t('，有 {0}', left) : ''} <button type="button" class="go" onclick={() => (change = !change)}>{t('换密钥')}</button></span>{/if}</span>
  <Menu label={t('用什么发')} bind:value={currency} {options} /></div>
{#if coin && (!coin.account || change)}<div class="key" transition:slide={unfold()} bind:this={row}>
  <label><span class="footnote">{t('去 {0} 生成一个密钥，填在这里。加密存，只用来付你发的红包', coin.host)}</span><input type="password" bind:value={key} autocomplete="off" maxlength="400" placeholder={t('密钥')} onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }} /></label>
  <button type="button" class="small" disabled={busy || !key.trim()} onclick={save}>{busy ? t('在查…') : t('存')}</button>
  {#if msg}<p class="footnote bad" role="status">{msg}</p>{/if}</div>{/if}{/if}

<style>
  .k { flex: 1; min-width: 0; display: flex; flex-direction: column; } .sub { margin-top: 2px; } .go { color: var(--blue); }
  .key { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 10px; padding: 4px 16px 14px; } label { flex: 1 1 200px; display: flex; flex-direction: column; gap: 6px; }
  input { height: 42px; padding: 0 12px; border: 0; border-radius: 12px; outline: none; background: var(--fill); font-size: 16px; } .small { min-height: 42px; padding: 0 18px; border-radius: 21px; background: var(--fill); font-weight: 600; } .bad { flex-basis: 100%; margin: 0; color: var(--red); }
</style>
