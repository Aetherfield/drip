<script lang="ts">
  // Who has a new function by now. Moved on here, without anything being deployed.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import Menu from './Menu.svelte';
  import { api } from './api';
  import { refreshMe } from './state.svelte';
  type Level = 'off' | 'max' | 'pro' | 'all';
  const NAME: Record<string, [string, string]> = { page: [t('附带网页'), t('关掉以后，已经发出去的照常有')], write: [t('写判定器'), t('关掉以后，写好的照常能用')], riddle: [t('用判定器发红包'), t('关掉以后，已经发出去的照常能玩')], contest: [t('发比代码'), t('关掉以后，已经发出去的照常能玩')], cover: [t('选红包封面'), t('石墨要 Pro，彩雨要 Max')], link: [t('自己起红包链接'), ''], face: [t('换卡面'), t('至少要 Pro')] };
  let on = $state<Record<string, Level> | null>(null), msg = $state('');
  onMount(async () => { try { on = (await api<{ items: Record<string, Level> }>('/admin/flags')).items; } catch { msg = t('没连上，刷新再试'); } });
  async function set(name: string, level: Level) { try { on = (await api<{ items: Record<string, Level> }>('/admin/flags', { body: { name, level } })).items; msg = ''; refreshMe(); } catch { msg = t('没成功，再试一次'); } }
</script>

{#if on}<div class="group">{#each Object.entries(on) as [k, v] (k)}<div class="row"><span class="grow"><span>{NAME[k]?.[0] ?? k}</span>{#if NAME[k]?.[1]}<span class="footnote">{NAME[k][1]}</span>{/if}</span><Menu label={NAME[k]?.[0] ?? k} bind:value={() => v, (x) => set(k, x)} options={[['off', t('关')], ['max', t('只有 Max')], ['pro', t('Pro 和 Max')], ['all', t('所有人')]]} /></div>{/each}</div>{/if}
<p class="footnote under" role="status">{msg || t('改了马上生效，不用重新部署。')}</p>

<style>.grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .under { margin: 8px 16px; }</style>
