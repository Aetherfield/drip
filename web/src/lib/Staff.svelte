<script lang="ts">
  // Who else is an admin, and what every one of them did.
  import { onMount } from 'svelte';
  import { t, locale } from './i18n.svelte';
  import { api, ApiError, avatar } from './api';
  import { refreshMe, go } from './state.svelte';
  import InvitePanel from './InvitePanel.svelte';
  type A = { id: number; username: string; avatar: string | null; owner: boolean; me: boolean; since: string | null; by: string | null };
  type L = { id: number; user: string; what: string; body: string | null; status: number | null; at: string };
  let items = $state<A[]>([]), log = $state<L[]>([]), sure = $state(0), msg = $state('');
  async function load() { const r = await api<{ items: A[]; log: L[] }>('/admin/staff'); items = r.items; log = r.log; }
  onMount(() => { load().catch(() => {}); });
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const WHAT: [RegExp, string][] = [
    [/^POST ban/, t('封号或解封')], [/^POST adjust/, t('调余额')], [/^POST merchant\/test/, t('测商户密钥')], [/^POST merchant/, t('改商户')], [/^POST withdraw/, t('核对转出')], [/^POST disputes/, t('处理争议')], [/^POST human/, t('改人机验证')],
    [/^POST promo/, t('改随机立减')], [/^POST judges/, t('管判题机')], [/^POST staff\/end/, t('移除管理员')], [/^POST spare/, t('换用户脚本的密钥')],
  ];
  const name = (l: L) => WHAT.find(([re]) => re.test(l.what))?.[1] ?? l.what;
  /** What was sent with it, without the brackets. */
  function detail(l: L) { try { return Object.entries(JSON.parse(l.body ?? '{}')).map(([k, v]) => `${k === 'userId' || k === 'id' ? '#' : ''}${v === null ? '—' : typeof v === 'object' ? JSON.stringify(v) : v}`).join(' · '); } catch { return l.body ?? ''; } }
  async function end(a: A) {
    if (sure !== a.id) { sure = a.id; setTimeout(() => (sure = 0), 4000); return; }
    sure = 0; msg = '';
    try { await api('/admin/staff/end', { body: { id: a.id } }); if (a.me) { await refreshMe(); go('/wallet'); } else await load(); }
    catch (e) { msg = e instanceof ApiError && e.code === 'missing' ? t('他已经不是管理员了') : t('没成功，再试一次'); }
  }
</script>

<div class="group">
  {#each items as a (a.id)}
    <div class="row">{#if avatar(a.avatar, 64)}<img class="av" src={avatar(a.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}
      <span class="grow"><span>@{a.username}</span><span class="footnote">{a.owner ? t('站长') : t('@{0} 邀请的，{1}', a.by, when(a.since!))}</span></span>
      {#if !a.owner}<button class={['small', { red: sure === a.id }]} onclick={() => end(a)}>{sure === a.id ? t('再点一次') : a.me ? t('不当了') : t('移除')}</button>{/if}</div>
  {/each}
</div>
{#if msg}<p class="footnote under" role="status">{msg}</p>{/if}
<InvitePanel head={t('邀请')} />
<h2 class="section-head">{t('谁做了什么')}</h2>
{#if log.length}<div class="group">
  {#each log as l (l.id)}<div class="row"><span class="grow"><span>{name(l)}{#if l.status === null || l.status >= 400}<span class="no">{t('没成')}</span>{/if}</span><span class="footnote one">@{l.user} · {when(l.at)}{detail(l) && ` · ${detail(l)}`}</span></span></div>{/each}
</div>{:else}<p class="footnote under">{t('还没有记录。')}</p>{/if}

<style>
  .av { flex: none; width: 34px; height: 34px; border-radius: 50%; background: var(--fill); }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .small { flex: none; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; } .red { color: #fff; background: #d8352a; }
  .no { margin-left: 8px; font-size: 13px; color: var(--red); } .under { margin: 8px 16px; }
</style>
