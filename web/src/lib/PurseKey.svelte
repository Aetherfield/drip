<script lang="ts">
  // The browser in a container at the 站长's home: it tells Drip what his Credit account holds. See tools/credit-box.
  import { t } from './i18n.svelte';
  import { api } from './api';
  import Secret from './Secret.svelte';
  let key = $state(''), busy = $state(false), note = $state(''), sure = $state(false);
  async function run(f: () => Promise<void>) { busy = true; note = ''; try { await f(); } catch { note = t('没成功，再试一次'); } finally { busy = false; } }
  const make = () => run(async () => { sure = false; key = (await api<{ key: string }>('/admin/purse', { body: {} })).key; });
  const stop = () => (sure ? run(async () => { await api('/admin/purse', { method: 'DELETE' }); sure = false; key = ''; note = t('停了。容器可以关掉了'); }) : void (sure = true));
</script>

<h2 class="section-head">{t('余额容器')}</h2>
<div class="group">
  <a class="row" href="https://github.com/Aetherfield/drip/tree/main/tools/credit-box" target="_blank" rel="noopener"><span class="grow">{t('怎么装')}</span><span class="footnote">Docker</span></a>
  <button class="row" disabled={busy} onclick={make}><span class="grow">{key ? t('再换一个密钥') : t('生成密钥')}</span></button>
  <button class="row" disabled={busy} onclick={stop}><span class="grow stop">{sure ? t('再点一次就停用') : t('停用')}</span></button>
</div>
{#if key}<Secret items={[[t('密钥'), key]]} ondone={() => (key = '')} />{/if}
<p class="footnote under" role="status">{note || t('在你家里开着一个浏览器，每 5 分钟把 Credit 余额报给这里。不够留，或者读不到了，会私信你。密钥只能报余额，什么都读不到。')}</p>

<style>
  .grow { flex: 1; text-align: left; } .stop { color: var(--red); } .under { margin: 8px 16px 20px; }
</style>
