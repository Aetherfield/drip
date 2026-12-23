<script lang="ts">
  import { onMount } from 'svelte';
  import { route, session, refreshMe } from './lib/state.svelte';
  import { embedded, loginUrl } from './lib/api';
  import Amount from './lib/Amount.svelte';
  import Home from './pages/Home.svelte';
  import Square from './pages/Square.svelte';
  import PacketPage from './pages/Packet.svelte';
  import Send from './pages/Send.svelte';
  import Wallet from './pages/Wallet.svelte';
  import MyMerchant from './pages/MyMerchant.svelte';
  import Connect from './pages/Connect.svelte';
  import Pay from './pages/Pay.svelte';
  import Pointer from './lib/Pointer.svelte';
  import { pointer } from './lib/pointer.svelte';
  import Admin from './pages/Admin.svelte';
  import UserMenu from './lib/UserMenu.svelte';

  onMount(refreshMe);

  const code = $derived(/^\/r\/([a-z0-9]{4,16})\/?$/.exec(route.path)?.[1] ?? null);
  const payId = $derived(/^\/pay\/(drip_p_[0-9a-f]{32})\/?$/.exec(route.path)?.[1] ?? null);
  const alert = $derived(!!(session.me?.notices?.length || session.me?.claims?.length));
  // The 红包 page names itself once it has loaded.
  const TITLES: Record<string, string> = { '/': 'Drip 红包', '/square': '广场 · Drip', '/send': '发红包 · Drip', '/wallet': '雨额 · Drip', '/merchant': 'LDC 商户 · Drip', '/connect': '接入 · Drip', '/admin': '管理后台 · Drip' };
  $effect(() => { if (!code) document.title = payId ? '付款 · Drip' : TITLES[route.path] ?? 'Drip 红包'; });
  let scrolled = $state(false);
  onMount(() => {
    const f = () => (scrolled = scrollY > 8);
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  });
</script>

<header class={["nav glass", { scrolled }]} style="view-transition-name: nav">
  <a href="/" class="brand" aria-label="Drip 首页">
    <img src="/icon.svg" alt="" width="36" height="36" />
    <span>Drip</span>
  </a>
  <span class="spacer"></span>
  {#if session.me?.user}
    <a href="/wallet" class="pill" aria-label="雨额 {session.me.balance}{alert ? '，有争议要看' : ''}">{#if alert}<i class="alert"></i>{/if}<Amount value={session.me.balance ?? '0.00'} tween /></a>
    <UserMenu />
  {:else if !session.loading}
    <a href={loginUrl()} class="pill login">{embedded ? '在 Drip 打开' : '用 LINUX DO 登录'}</a>
  {/if}
</header>

{#if route.path === '/'}
  <Home />
{:else if route.path === '/square'}
  <Square />
{:else if route.path === '/send'}
  <Send />
{:else if route.path === '/wallet'}
  <Wallet />
{:else if route.path === '/merchant'}
  <MyMerchant />
{:else if route.path === '/connect'}
  <Connect />
{:else if payId}
  {#key payId}<Pay id={payId} />{/key}
{:else if route.path === '/admin'}
  <Admin />
{:else if code}
  {#key code}<PacketPage {code} />{/key}
{:else}
  <main class="page"><h1 class="large-title">找不到这个页面</h1><p><a href="/" style="color: var(--blue)">回首页</a></p></main>
{/if}

{#if pointer.on && pointer.possible}<Pointer />{/if}

<style>
  /* Capsule nav. Inner items are circles/capsules with radius = 26 - 6 = 20, so corners stay concentric. */
  .nav {
    position: fixed; z-index: 20; top: max(10px, env(safe-area-inset-top)); left: 50%; transform: translateX(-50%);
    width: min(720px, calc(100% - 20px)); height: 52px; padding: 6px; border-radius: 26px;
    display: flex; align-items: center; gap: 6px;
    transition: box-shadow 0.3s ease;
  }
  .brand { display: flex; align-items: center; gap: 8px; height: 40px; padding-right: 12px; border-radius: 20px; font-weight: 700; font-size: 19px; letter-spacing: -0.02em; }
  .brand img { display: block; border-radius: 50%; width: 40px; height: 40px; }
  .brand img { transition: transform 0.5s cubic-bezier(0.3, 1.8, 0.4, 1); }
  @media (hover: hover) { .brand:hover img { transform: rotate(-14deg) scale(1.06); } }
  .brand:active img { transform: scale(0.88); }
  .nav.scrolled { box-shadow: 0 10px 34px rgba(0, 0, 0, 0.2), inset 0 0.5px 0 var(--shine); }
  .spacer { flex: 1; }
  .pill { display: inline-flex; align-items: center; height: 40px; padding: 0 16px; border-radius: 20px; background: var(--fill); font-size: 16px; }
  .alert { width: 9px; height: 9px; margin-right: 8px; border-radius: 50%; background: var(--red); flex: none; }
  .pill.login { background: var(--ink); color: var(--on-ink); font-weight: 600; font-size: 15px; }
</style>
