<script lang="ts">
  import { t, locale } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { demo, loginUrl } from './api';
  import Lake from './Lake.svelte';
  import type { Kind, Oops } from './oops';

  let { oops, retry = () => location.reload() }: { oops: Oops; retry?: () => void } = $props();
  type Text = { code: string; title: string; text: string; act?: 'login' | 'retry' };
  // Tonight or tomorrow, on the reader's own clock.
  const back = $derived.by(() => {
    const d = oops.until ? new Date(oops.until) : null;
    if (!d || !(+d > Date.now())) return null;
    const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    return d.toDateString() === new Date().toDateString() ? time : t('明天 {0}', time);
  });
  // It looks by itself whether we are back; not all at the same moment.
  onMount(() => {
    if (oops.kind !== 'down' || demo.on) return;
    let h: ReturnType<typeof setTimeout>;
    const next = () => { const wait = oops.until ? +new Date(oops.until) - Date.now() : 0; h = setTimeout(look, Math.min(Math.max(wait, 45_000) + Math.random() * 30_000, 2 ** 31 - 1)); };
    const look = async () => { try { if (document.visibilityState === 'visible' && (await fetch('/api/up')).ok) { location.reload(); return; } } catch {} next(); };
    const seen = () => { if (document.visibilityState === 'visible' && !(oops.until && +new Date(oops.until) > Date.now())) { clearTimeout(h); h = setTimeout(look, 1000); } };
    next();
    document.addEventListener('visibilitychange', seen);
    return () => { clearTimeout(h); document.removeEventListener('visibilitychange', seen); };
  });
  const TEXT: Record<Kind, Text> = {
    page: { code: '404', title: t('这里什么都没有'), text: t('链接可能少了一截，或者这个页面搬走了。') },
    packet: { code: '404', title: t('找不到这个红包'), text: t('链接最后那 8 位不对。复制来的话，看看结尾是不是少了。') },
    order: { code: '404', title: t('找不到这笔订单'), text: t('可能过期了，或者对方关掉了收款。') },
    login: { code: '400', title: t('没登录上'), text: t('登录页开得太久，或者在两个标签里都点了登录。再来一次就好。'), act: 'login' },
    cancel: { code: '401', title: t('你没有同意登录'), text: t('没关系，不登录也能逛广场、看红包。要抢的时候再登录。'), act: 'login' },
    inactive: { code: '403', title: t('这个号登录不了'), text: t('LINUX DO 说它还没激活，或者被停用了。') },
    connect: { code: '502', title: t('LINUX DO 没有回应'), text: t('登录要经过它。过一会再试。'), act: 'login' },
    pay: { code: '400', title: t('这笔付款打不开'), text: t('那个站传来的信息不对，要它的站长去改。把下面这句发给他。') },
    admin: { code: '403', title: t('这里只有管理员能进'), text: t('你要是站长，先用站长的号登录。') },
    server: { code: '500', title: t('服务器出错了'), text: t('过一会再试。刚才要是在发红包或者转出，先看一眼记录，别急着再点一次。'), act: 'retry' },
    down: { code: '503', title: t('站点目前炸了'), text: t('不是你的问题。钱和红包都在，只是暂时打不开。'), act: 'retry' },
    offline: { code: '0', title: t('没连上'), text: t('看看网络，或者过一会再试。'), act: 'retry' },
  };
  const it = $derived(TEXT[oops.kind] ?? TEXT.server);
  const storm = $derived(it.code[0] === '5');
</script>

<svelte:head><title>{it.title} · Drip</title></svelte:head>
<Lake {storm} />
<main>
  <!-- Every one of these numbers has a zero in it, and every zero is a drop. -->
  <p class="big" role="img" aria-label={it.code === '0' ? it.title : it.code}>
    {#each it.code as d, i (i)}{#if d === '0'}<span class="drop0" style="--i:{i}"><img src="/drop.svg" alt="" /><i></i></span>{:else}<span class="d" style="--i:{i}">{d}</span>{/if}{/each}
  </p>
  <h1 class="rise" style="--i:2">{it.title}</h1>
  <p class="text rise" style="--i:3">{it.text}</p>
  {#if oops.kind === 'down'}<p class="detail glass rise" style="--i:4">{back ? t('大约 {0} 恢复，这个页面会自己回来', back) : t('好了以后这个页面会自己回来')}</p>{/if}
  {#if oops.detail}<p class="detail glass rise copy" style="--i:4">{oops.kind === 'server' ? t('出错编号 {0}', oops.detail) : oops.detail}</p>{/if}
  <div class="acts rise" style="--i:5">
    {#if it.act === 'login'}<a class="btn btn-dark" href={loginUrl(oops.back ?? '/')}>{t('再登录一次')}</a>
    {:else if it.act === 'retry'}<button class="btn btn-dark" onclick={retry}>{t('再试一次')}</button>{/if}
    <a class={['btn', it.act ? 'glass' : 'btn-dark']} href="/">{t('回首页')}</a>
  </div>
</main>

<style>
  main { min-height: 100svh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 84px 20px 40px; text-align: center; color: #fff; }
  .big { display: flex; align-items: center; justify-content: center; gap: 0.06em; margin: 0 0 12px; font-size: clamp(110px, 30vw, 190px); line-height: 1; font-weight: 800; letter-spacing: -0.04em; color: #fff; text-shadow: 0 8px 40px rgba(10, 40, 80, 0.28); user-select: none; }
  .d { animation: up 0.7s cubic-bezier(0.2, 1.3, 0.3, 1) calc(var(--i) * 70ms) both; }
  @keyframes up { from { transform: translateY(30px); opacity: 0; } }
  .drop0 { position: relative; width: 0.56em; height: 0.74em; margin: 0 0.05em; }
  .drop0 img { width: 100%; height: 100%; display: block; transform-origin: 50% 100%; filter: drop-shadow(0 10px 24px rgba(10, 50, 110, 0.35)); animation: land 0.95s calc(var(--i) * 130ms + 120ms) both; }
  @keyframes land { 0% { transform: translateY(-70vh) scale(0.9, 1.1); opacity: 0; animation-timing-function: cubic-bezier(0.5, 0, 0.9, 0.6); } 20% { opacity: 1; } 48% { transform: none; animation-timing-function: ease-out; } 60% { transform: scale(1.16, 0.8); } 76% { transform: scale(0.94, 1.07); } 89% { transform: scale(1.02, 0.98); } 100% { transform: none; } }
  .drop0 i { position: absolute; left: -30%; right: -30%; bottom: -9%; height: 22%; border-radius: 50%; border: 2px solid rgba(255, 255, 255, 0.8); opacity: 0; animation: ring 1.1s cubic-bezier(0.15, 0.6, 0.3, 1) calc(var(--i) * 130ms + 560ms); }
  @keyframes ring { from { transform: scale(0.2); opacity: 0.9; } to { transform: scale(1.5); opacity: 0; } }
  h1, .text { text-shadow: 0 1px 14px rgba(8, 28, 56, 0.55); }
  h1 { margin: 0; font-size: 30px; line-height: 1.2; font-weight: 700; text-wrap: balance; }
  .text { max-width: 420px; margin: 10px 0 0; font-size: 17px; line-height: 1.45; text-wrap: balance; }
  .detail { max-width: min(440px, 100%); margin: 18px 0 0; padding: 10px 16px; border-radius: 18px; font-size: 14px; overflow-wrap: anywhere; color: var(--label); }
  .acts { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; margin-top: 28px; }
  .acts .btn { padding: 0 26px; }
  .acts .glass { color: var(--label); }
  @media (max-height: 480px) { main { padding: 66px 20px 14px; } .big { font-size: 78px; margin-bottom: 4px; } h1 { font-size: 22px; } .text { font-size: 15px; margin-top: 4px; } .detail { margin-top: 8px; } .acts { margin-top: 14px; } }
</style>
