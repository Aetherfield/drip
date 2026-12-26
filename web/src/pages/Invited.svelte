<script lang="ts">
  // Somebody opened an invitation. Looking at it changes nothing: only 接受 does.
  import { onMount } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import { api, ApiError, embedded, loginUrl } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';
  import CardIssue from '../lib/CardIssue.svelte';
  import Icon from '../lib/Icon.svelte';
  import { TIER, type Look } from '../lib/card';
  let { code }: { code: string } = $props();
  type Stand = 'ok' | 'taken' | 'have' | 'other' | 'self' | 'full' | 'over';
  let x = $state<{ look: Look; by: string; stand: Stand | null } | null>(null), bad = $state('');
  const WHY: Record<string, string> = {
    taken: t('你已经接受过这个邀请了'), have: t('你已经有了，不用再接受'), other: t('这个邀请是给别人的'), self: t('这是你自己发的邀请，发给别人吧'), full: t('名额满了，来晚了一步'), over: t('这个邀请已经结束了'),
    missing: t('没有这个邀请，看看链接是不是少了一截'), banned: t('你的号被封了，不能接受邀请'),
  };
  async function load() { try { x = await api(`/invites/${code}`); } catch (e) { bad = (e instanceof ApiError && WHY[e.code]) || t('没连上，刷新再试'); } }
  onMount(async () => { if (session.loading) await refreshMe(); await load(); });
  async function accept() {
    try { await api(`/invites/${code}/accept`, { body: {} }); refreshMe(); return true; }
    catch (e) { bad = (e instanceof ApiError && WHY[e.code]) || t('没连上，刷新再试'); return false; }
  }
  const what = $derived(!x ? '' : x.look === 'staff' ? t('管理员') : `${t('雨额')} ${TIER[x.look]}`);
  const say = $derived(bad || (x?.stand && x.stand !== 'ok' ? WHY[x.stand] : ''));
</script>

<main class="page">
  {#if say || (x && !x.stand)}
    <section>
      <Icon icon={say ? 'mail' : 'gift'} size={34} />
      {#if say}<h1 class="title2">{say}</h1><a class="btn btn-dark" href={x?.stand === 'taken' || x?.stand === 'have' ? '/wallet' : '/'}>{x?.stand === 'taken' || x?.stand === 'have' ? t('看我的卡') : t('回首页')}</a>
      {:else}<p class="subhead">@{x!.by} {x!.look === 'staff' ? t('邀请你当') : t('邀请你用')}</p><h1 class="large-title">{what}</h1><a class="btn btn-dark" href={loginUrl()}>{embedded ? t('在 Drip 打开') : t('登录后拆开')}</a>{/if}
    </section>
  {/if}
</main>
{#if x?.stand === 'ok' && !bad && session.me?.user && session.me.card}
  <CardIssue look={x.look} inviter={x.by} name={session.me.user.username} number={session.me.card.number} balance={session.me.balance ?? '0.00'} to={undefined}
    onaccept={accept} ondone={(yes) => { if (!bad) go(yes ? (x!.look === 'staff' ? '/admin' : '/wallet') : '/'); }} />
{/if}

<style>
  section { display: flex; flex-direction: column; align-items: center; gap: 8px; max-width: 420px; margin: 8vh auto 0; padding: 36px 22px 24px; border-radius: 28px; background: var(--card); text-align: center; }
  section > * { margin: 0; } section :global(svg) { color: var(--blue); margin-bottom: 8px; }
  .title2 { text-wrap: balance; }
  .btn { width: 100%; margin-top: 18px; }
</style>
