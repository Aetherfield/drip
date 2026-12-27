<script lang="ts">
  import { t, locale } from './lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { degraded, oops, route, session, refreshMe } from './lib/state.svelte';
  import { embedded, loginUrl } from './lib/api';
  import Amount from './lib/Amount.svelte';
  import Home from './pages/Home.svelte';
  import Square from './pages/Square.svelte';
  import Rank from './pages/Rank.svelte';
  import Judges from './pages/Judges.svelte';
  import Judge from './pages/Judge.svelte';
  import Write from './pages/Write.svelte';
  import PacketPage from './pages/Packet.svelte';
  import Mine from './pages/Mine.svelte';
  import Send from './pages/Send.svelte';
  import Wallet from './pages/Wallet.svelte';
  import MyMerchant from './pages/MyMerchant.svelte';
  import Connect from './pages/Connect.svelte';
  import Checks from './pages/Checks.svelte';
  import Devices from './pages/Devices.svelte';
  import Pay from './pages/Pay.svelte';
  import Pointer from './lib/Pointer.svelte';
  import { pointer } from './lib/snap.svelte';
  import Admin from './pages/Admin.svelte';
  import Invited from './pages/Invited.svelte';
  import Oops from './lib/Oops.svelte';
  import Water from './lib/Water.svelte';
  import Attached from './lib/Attached.svelte';
  import UserMenu from './lib/UserMenu.svelte';

  onMount(refreshMe);

  const code = $derived(/^\/r\/([a-z0-9]{4,16})\/?$/.exec(route.path)?.[1] ?? null);
  const payId = $derived(/^\/pay\/(drip_p_[0-9a-f]{32})\/?$/.exec(route.path)?.[1] ?? null);
  const inviteCode = $derived(/^\/i\/([a-z0-9]{16})\/?$/.exec(route.path)?.[1] ?? null);
  /** 判定器: its page, or writing one (new, another version of mine, a copy of somebody's), and sending with it. */
  const judge = $derived(/^\/judges\/([0-9a-f-]{36})(?:\/(edit|copy))?\/?$/.exec(route.path)), sendWith = $derived(/^\/send\/([0-9a-f-]{36})\/?$/.exec(route.path)?.[1] ?? null);
  // Pages that begin with who you are cannot begin. The first page, a 红包 and a payment speak for themselves.
  const failed = $derived(oops.now ?? (session.down && !session.me?.user && route.path !== '/' && !code && !payId ? session.down : null));
  const alert = $derived(!!(session.me?.notices?.length || session.me?.claims?.length));
  // The 红包 page names itself once it has loaded.
  const TITLES: Record<string, string> = { '/': t('Drip 红包'), '/square': t('广场 · Drip'), '/judges': t('判定器广场 · Drip'), '/rank': t('排行榜 · Drip'), '/judges/new': t('写判定器 · Drip'), '/send': t('发红包 · Drip'), '/wallet': t('雨额 · Drip'), '/mine': t('我的红包 · Drip'), '/merchant': t('LDC 商户 · Drip'), '/connect': t('接入 · Drip'), '/check': t('试试人机验证 · Drip'), '/devices': t('登录过的设备 · Drip'), '/admin': t('管理后台 · Drip') };
  $effect(() => { if (!code && !failed) { const name = payId ? t('付款 · Drip') : inviteCode ? t('邀请 · Drip') : sendWith ? t('发红包 · Drip') : judge?.[2] ? t('写判定器 · Drip') : judge ? t('判定器 · Drip') : TITLES[route.path]; if (name) document.title = name; } });
  const TABS = [['/square', t('广场')], ['/send', t('发红包')], ['/mine', t('我的红包')], ['/connect', t('接入')]] as const;
  const back = $derived.by(() => { const d = degraded.until ? new Date(degraded.until) : null; return d && +d > Date.now() ? d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : null; });
  $effect(() => { document.documentElement.toggleAttribute('data-spare', degraded.on && !failed); });
  let scrolled = $state(false);
  onMount(() => {
    const f = () => (scrolled = scrollY > 8);
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  });
</script>

<Water />
<header class={["nav glass", { scrolled }]} style="view-transition-name: nav">
  <a href="/" class="brand" aria-label={t('Drip 首页')}>
    <img src="/icon.svg" alt="" width="36" height="36" />
    <span>Drip</span>
  </a>
  <nav class="tabs" aria-label={t('页面')}>
    {#each TABS as [to, name] (to)}<a href={to} aria-current={route.path === to || (to === '/square' && (route.path.startsWith('/judges') || route.path === '/rank')) || (to === '/send' && sendWith) ? 'page' : undefined}>{name}</a>{/each}
  </nav>
  <span class="spacer"></span>
  {#if session.me?.user}
    <a href="/wallet" class="pill" aria-label={t('雨额 {0}{1}', session.me.balance, alert ? t('，有争议要看') : '')}>{#if alert}<i class="alert"></i>{/if}<Amount value={session.me.balance ?? '0.00'} tween /></a>
    <UserMenu />
  {:else if !session.loading}
    <a href={loginUrl()} class="pill login">{embedded ? t('在 Drip 打开') : t('用 LINUX DO 登录')}</a>
    <UserMenu />
  {/if}
</header>
{#if degraded.on && !failed}<p class="spare" role="status"><i></i>{back ? t('降级运行中，功能照常，可能慢一点。大约 {0} 恢复', back) : t('降级运行中，功能照常，可能慢一点')}</p>{/if}

{#if failed}
  {#key failed}<Oops oops={failed} />{/key}
{:else if route.path === '/'}
  <Home />
{:else if route.path === '/square'}
  <Square />
{:else if route.path === '/rank'}
  <Rank />
{:else if route.path === '/judges'}
  <Judges />
{:else if route.path === '/judges/new'}
  <Write />
{:else if judge?.[2]}
  {#key route.path}<Write id={judge[1]} copy={judge[2] === 'copy'} />{/key}
{:else if judge}
  {#key judge[1]}<Judge id={judge[1]} />{/key}
{:else if route.path === '/send' || sendWith}
  {#key sendWith}<Send referee={sendWith} />{/key}
{:else if route.path === '/wallet'}
  <Wallet />
{:else if route.path === '/mine'}
  <Mine />
{:else if route.path === '/merchant'}
  <MyMerchant />
{:else if route.path === '/connect'}
  <Connect />
{:else if payId}
  {#key payId}<Pay id={payId} />{/key}
{:else if inviteCode}
  {#key inviteCode}<Invited code={inviteCode} />{/key}
{:else if route.path === '/check'}
  <Checks />
{:else if route.path === '/devices'}
  <Devices />
{:else if route.path === '/admin'}
  <Admin />
{:else if code}
  {#key code}<PacketPage {code} />{/key}
{:else}
  <Oops oops={{ kind: 'page' }} />
{/if}

<Attached />

{#if pointer.on && pointer.possible && !pointer.away}<Pointer />{/if}

<style>
  /* Capsule nav. Inner items are circles/capsules with radius = 26 - 6 = 20, so corners stay concentric. */
  .nav {
    position: fixed; z-index: 20; top: max(10px, env(safe-area-inset-top)); left: calc(50vw + (env(safe-area-inset-left) - env(safe-area-inset-right)) / 2); transform: translateX(-50%);
    width: min(720px, calc(100% - 20px - env(safe-area-inset-left) - env(safe-area-inset-right))); height: 52px; padding: 6px; border-radius: 26px;
    display: flex; align-items: center; gap: 6px;
    transition: box-shadow 0.3s ease;
  }
  .brand { display: flex; align-items: center; gap: 8px; height: 40px; padding-right: 12px; border-radius: 20px; font-weight: 700; font-size: 19px; }
  .brand img { display: block; border-radius: 50%; width: 40px; height: 40px; }
  .brand img { transition: transform 0.5s cubic-bezier(0.3, 1.8, 0.4, 1); }
  @media (hover: hover) { .brand:hover img { transform: rotate(-14deg) scale(1.06); } }
  .brand:active img { transform: scale(0.88); }
  .nav.scrolled { box-shadow: 0 10px 34px rgba(0, 0, 0, 0.2), inset 0 0.5px 0 var(--shine); }
  .spacer { flex: 1; }
  .spare { position: absolute; z-index: 1; top: calc(max(10px, env(safe-area-inset-top)) + 62px); left: 50vw; transform: translateX(-50%); margin: 0; display: flex; align-items: center; gap: 8px; width: max-content; max-width: calc(100% - 32px); padding: 6px 14px; border-radius: 16px; background: color-mix(in srgb, var(--orange, #ff9500) 16%, var(--bg)); font-size: 13px; line-height: 20px; }
  .spare i { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--orange, #ff9500); }
  .tabs { display: none; }
  @media (min-width: 880px) {
    .nav { width: min(1112px, calc(100% - 20px - env(safe-area-inset-left) - env(safe-area-inset-right))); }
    .tabs { display: flex; gap: 2px; }
    .tabs a { display: inline-flex; align-items: center; height: 40px; padding: 0 16px; border-radius: 20px; font-size: 15px; font-weight: 500; color: var(--label2); transition: background 0.25s ease, color 0.25s ease; }
    .tabs a[aria-current] { background: var(--fill); color: var(--label); font-weight: 600; }
  }
  .pill { display: inline-flex; align-items: center; height: 40px; padding: 0 16px; border-radius: 20px; background: var(--fill); font-size: 16px; }
  .alert { width: 9px; height: 9px; margin-right: 8px; border-radius: 50%; background: var(--red); flex: none; }
  .pill.login { background: var(--ink); color: var(--on-ink); font-weight: 600; font-size: 15px; }
</style>
