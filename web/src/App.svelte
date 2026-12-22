<script lang="ts">
  import { onMount } from 'svelte';
  import { route, session, refreshMe } from './lib/state.svelte';
  import { loginUrl, avatar } from './lib/api';
  import Amount from './lib/Amount.svelte';
  import Home from './pages/Home.svelte';
  import Square from './pages/Square.svelte';
  import PacketPage from './pages/Packet.svelte';
  import Send from './pages/Send.svelte';
  import Wallet from './pages/Wallet.svelte';

  onMount(refreshMe);

  const code = $derived(/^\/r\/([a-z0-9]{4,16})\/?$/.exec(route.path)?.[1] ?? null);
  let scrolled = $state(false);
  onMount(() => {
    const f = () => (scrolled = scrollY > 8);
    addEventListener('scroll', f, { passive: true });
    return () => removeEventListener('scroll', f);
  });
</script>

<header class={["nav glass", { scrolled }]}>
  <a href="/" class="brand" aria-label="Drip 首页">
    <img src="/icon.svg" alt="" width="36" height="36" />
    <span>Drip</span>
  </a>
  <span class="spacer"></span>
  {#if session.me?.user}
    <a href="/wallet" class="pill" aria-label="雨额 {session.me.balance}"><Amount value={session.me.balance ?? '0.00'} /></a>
    <a href="/wallet" class="me" aria-label="我的">
      {#if avatar(session.me.user.avatar)}<img src={avatar(session.me.user.avatar)} alt="" width="36" height="36" />{:else}{session.me.user.username[0]}{/if}
    </a>
  {:else if !session.loading}
    <a href={loginUrl()} class="pill login">用 LINUX DO 登录</a>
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
{:else if code}
  {#key code}<PacketPage {code} />{/key}
{:else}
  <main class="page"><h1 class="large-title">找不到这个页面</h1><p><a href="/" style="color: var(--blue)">回首页</a></p></main>
{/if}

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
  .spacer { flex: 1; }
  .pill { display: inline-flex; align-items: center; height: 40px; padding: 0 16px; border-radius: 20px; background: rgba(255,255,255,0.7); font-size: 16px; }
  .pill.login { background: #000; color: #fff; font-weight: 600; font-size: 15px; }
  .me { width: 40px; height: 40px; border-radius: 50%; overflow: hidden; background: #dfe7ec; display: inline-flex; align-items: center; justify-content: center; font-weight: 700; }
  .me img { width: 100%; height: 100%; object-fit: cover; }
</style>
