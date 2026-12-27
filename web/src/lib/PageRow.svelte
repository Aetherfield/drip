<script lang="ts">
  // The way in to the 附带网页, among what else can be done with a 红包. The 站长 can take it away here.
  import { t } from './i18n.svelte';
  import Tile from './Tile.svelte';
  import { api, type Packet } from './api';
  import { flip, hostOf, page } from './page.svelte';
  import { session } from './state.svelte';
  let { p, reload }: { p: Packet; reload: () => unknown } = $props();
  const has = $derived(page.here && page.held?.code === p.code), admin = $derived(!!session.me?.isAdmin);
  let sure = $state(false), bad = $state(false);
  async function stop() {
    if (!sure) { sure = true; setTimeout(() => (sure = false), 4000); return; }
    sure = false; try { await api(`/admin/pages/${p.code}`, { body: { stop: !p.pageStopped } }); bad = false; await reload(); } catch { bad = true; }
  }
</script>

{#if has}<button class="row" aria-pressed={page.open} onclick={() => flip.to(!page.open)}><Tile icon="globe" tint="#e0453a" /><span class="grow">{t('附带网页')}<span class="footnote one">{hostOf(page.held!)}</span></span><span class="footnote">{page.open ? t('开着') : t('打开')}</span></button>
{:else if p.pageStopped && (p.isSender || admin)}<div class="row"><Tile icon="globe" tint="#8e8e93" /><span class="grow">{t('附带网页')}<span class="footnote">{t('被站长停用了，谁都看不到')}</span></span></div>{/if}
{#if admin && (has || p.pageStopped)}<button class="row" onclick={stop}><Tile icon="warn" tint="#ff3b30" /><span class={['grow', { red: sure }]}>{sure ? t('再点一次') : p.pageStopped ? t('恢复附带网页') : t('停用附带网页')}{#if bad}<span class="footnote">{t('没成功，再试一次')}</span>{/if}</span></button>{/if}

<style>.grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .red { color: var(--red); }</style>
