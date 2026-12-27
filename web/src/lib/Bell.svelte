<script lang="ts">
  // 有新红包私信我: one letter about the next one, then it is off again. A row, to stand in a group.
  import { t } from './i18n.svelte';
  import Tile from './Tile.svelte';
  import { api, loginUrl } from './api';
  import { refreshMe, session } from './state.svelte';
  let bad = $state(false);
  const me = $derived(session.me);
  async function set(on: boolean) {
    bad = false;
    try { await api('/tell', { body: { on } }); if (session.me) { session.me.tell = on; if (on) session.me.letters = 'on'; } } catch { bad = true; await refreshMe(); }
  }
</script>

{#if me && !me.user}
  <a class="row" href={loginUrl()}><Tile icon="bell" tint="#ff9500" /><span class="grow"><span>{t('有新红包私信我')}</span><span class="footnote">{t('登录后可以打开')}</span></span></a>
{:else if me?.letters === 'relogin'}
  <a class="row" href={loginUrl()}><Tile icon="bell" tint="#ff9500" /><span class="grow"><span>{t('有新红包私信我')}</span><span class="footnote">{t('重新登录一次就能打开')}</span></span></a>
{:else if me?.letters}
  <label class="row"><Tile icon="bell" tint="#ff9500" /><span class="grow"><span>{t('有新红包私信我')}</span>
      <span class="footnote" role="status">{bad ? t('没成功，再试一次') : me.tell ? t('有新的就在 LINUX DO 私信你一次，然后自动关掉') : t('只叫一次。一天最多叫 20 个人')}</span></span>
    <input type="checkbox" class="switch" checked={me.tell} onchange={(e) => set(e.currentTarget.checked)} /></label>
{/if}

<style>.grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }</style>
