<script lang="ts">
  // The 站长's userscript: at Credit it shows how much of his LDC is his to spend.
  import { t } from './i18n.svelte';
  import { api } from './api';
  import Secret from './Secret.svelte';
  let key = $state(''), busy = $state(false), bad = $state(false);
  async function make() { busy = true; bad = false; try { key = (await api<{ key: string }>('/admin/spare', { body: {} })).key; } catch { bad = true; } finally { busy = false; } }
</script>

<h2 class="section-head">{t('用户脚本')}</h2>
<div class="group">
  <a class="row" href="/drip-credit.user.js" target="_blank" rel="noopener"><span class="grow">{t('安装脚本')}</span><span class="footnote">Tampermonkey</span></a>
  <button class="row" disabled={busy} onclick={make}><span class="grow">{key ? t('再换一个密钥') : t('生成密钥')}</span></button>
</div>
{#if key}<Secret items={[[t('密钥'), key]]} ondone={() => (key = '')} />{/if}
<p class="footnote under">{bad ? t('没成功，再试一次') : t('装上以后，credit.linux.do 上会显示你能花多少 LDC。密钥只能读要留多少，换新的，旧的就作废。')}</p>

<style>
  .grow { flex: 1; text-align: left; } .under { margin: 8px 16px 20px; }
</style>
