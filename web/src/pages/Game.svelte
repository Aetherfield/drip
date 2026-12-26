<script lang="ts">
  // 游戏, for those who play: sit down, and the game's own page takes over. What is said goes by the Table (worker/table.ts).
  import { t } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { fly, slide } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import Amount from '../lib/Amount.svelte';
  import GameFrame from '../lib/GameFrame.svelte';
  import Icon from '../lib/Icon.svelte';
  import Md from '../lib/Md.svelte';
  import Tile from '../lib/Tile.svelte';
  import { dur, shake, unfold } from '../lib/motion';
  import { api, ApiError, avatar, demo, loginUrl, money, type Packet } from '../lib/api';
  import { PLAIN, type Game } from '../lib/game';
  import { session, refreshMe } from '../lib/state.svelte';

  let { p, reload }: { p: Packet; reload: () => void } = $props();
  let g = $state<Game | null>(null), bad = $state(false), now = $state(Date.now());
  let me = $state<{ id: number; name: string } | null>(null), on = $state(false), frame = $state<GameFrame | null>(null);
  let pot = $state<number | null>(null), msg = $state(''), busy = $state(false), slow = $state(false), full = $state(false), pageBad = $state('');
  let won = $state<{ id: number; amount: string }[]>([]), done = $state(false), n = 0;
  let button = $state<HTMLButtonElement>();
  // svelte-ignore state_referenced_locally — one packet for the life of this page
  const SAT = `drip.sat.${p.code}`;
  const own = $derived(p.isSender), over = $derived(p.over || g?.state === 'over' || now >= +new Date(p.expiresAt) + 5000);
  const left = $derived(pot ?? (g ? Math.round((Number(p.total) - Number(g.given)) * 100) : null));

  async function load() { try { g = await api<Game>(`/games/${p.code}`); bad = false; } catch { bad = !g; } }
  load();
  const ERR: Record<string, string> = { expired: t('已经结束了'), not_open: t('还没开始'), level: t('你的信任等级不够。刚升级的话，重新登录一次'), blocked: t('发的人不让你参加'), banned: t('你的号被站长封了'), full: t('人满了'), login: t('要先登录') };

  let ws: WebSocket | null = null, stop = false, wait = 1000, again: ReturnType<typeof setTimeout>;
  async function sit() {
    if (busy) return;
    busy = true; msg = '';
    try {
      const r = await api<{ seat: number; name: string; ticket: string }>(`/games/${p.code}/join`, { body: {} });
      me = { id: r.seat, name: r.name };
      try { sessionStorage.setItem(SAT, '1'); } catch {}
      if (demo.on) { on = true; return; }
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/games/live?k=${r.ticket}`);
      ws.onopen = () => (wait = 1000);
      ws.onmessage = (e) => heard(JSON.parse(e.data));
      ws.onclose = (e) => { on = false; if (e.code === 4001) { msg = t('在别的地方打开了，刷新可以拿回来'); return; } retry(); };
    } catch (e) {
      const k = e instanceof ApiError ? e.code : '';
      msg = ERR[k] ?? t('没连上，再试一次');
      if (me && !ERR[k]) retry(); else shake(button);
      if (k === 'expired') { reload(); load(); }
    } finally { busy = false; }
  }
  const retry = () => { if (stop || over || done) return; clearTimeout(again); again = setTimeout(sit, (wait = Math.min(wait * 2, 20000))); };
  let soon: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => { soon ??= setTimeout(() => { soon = undefined; reload(); load(); }, 400 + Math.random() * 1600); };
  function heard(m: { d?: unknown; on?: boolean; pot?: number; paid?: [number, number][]; left?: number; over?: boolean; slow?: boolean }) {
    if ('d' in m) frame?.hear(m.d);
    if (typeof m.on === 'boolean') on = m.on;
    if (typeof m.pot === 'number') pot = m.pot;
    if (m.paid) {
      for (const [seat, c] of m.paid) if (seat === me?.id) { const x = { id: ++n, amount: money(c) }; won = [...won, x]; setTimeout(() => (won = won.filter((y) => y !== x)), 4200); refreshMe(); }
      refresh();
    }
    if (m.slow) { slow = true; setTimeout(() => (slow = false), 2000); }
    if (m.over) { done = true; refresh(); }
  }
  const send = (d: unknown) => { if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(d)); };
  onMount(() => {
    const h = setInterval(() => (now = Date.now()), 1000);
    // Not there yet: the machine takes a game within half a minute.
    const k = setInterval(() => { if (document.visibilityState === 'visible' && g && (g.state === 'waiting' || own)) load(); }, 5000);
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') full = false; };
    addEventListener('keydown', esc);
    return () => { stop = true; clearInterval(h); clearInterval(k); clearTimeout(again); clearTimeout(soon); removeEventListener('keydown', esc); ws?.close(); };
  });
  // Whoever sat here before the page was loaded again sits down by themselves.
  let back = false;
  $effect(() => { if (!back && session.me?.user && g && !over) { back = true; try { if (sessionStorage.getItem(SAT)) sit(); } catch {} } });
  let was = false;
  $effect(() => { if (p.over && !was) { was = true; load(); } });
  $effect(() => { document.documentElement.style.overflow = full ? 'hidden' : ''; return () => { document.documentElement.style.overflow = ''; }; });

  const time = $derived.by(() => { const s = Math.max(0, Math.ceil((+new Date(p.expiresAt) - now) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? t('{0} 小时 {1} 分', h, m) : t('{0} 分 {1} 秒', m, s % 60); });
  let copied = $state(false), code = $state(false), sure = $state(false), ending = $state('');
  async function share() {
    const url = `${location.origin}/r/${p.code}`;
    try { if (navigator.share) await navigator.share({ title: p.title, url }); else { await navigator.clipboard.writeText(url); copied = true; setTimeout(() => (copied = false), 1600); } } catch {}
  }
  async function end() {
    if (!sure) { sure = true; setTimeout(() => (sure = false), 4000); return; }
    sure = false;
    try { await api(`/packets/${p.code}/close`, { body: {} }); refreshMe(); reload(); load(); } catch (e) { ending = e instanceof ApiError && e.code === 'entered' ? t('有人坐下了，得等它结束') : t('没成功，再试一次'); }
  }
  const WHY: Record<string, string> = { code: t('代码一开始就错了，奖池退回去了'), broke: t('程序接不下去了，剩下的退回去了'), lost: t('跑游戏的机器掉线太久，剩下的退回去了'), closed: t('发的人提前结束了') };
</script>

<main class="page">
  <section class="card" style="view-transition-name: packet">
    <span class="who">{#if avatar(p.sender.avatar, 64)}<img src={avatar(p.sender.avatar, 64)} alt="" width="28" height="28" />{/if}{t('{0} 的游戏', p.sender.username)}</span>
    <h1 class="copy">{p.title}</h1>
    <div class="pot"><Amount value={left === null ? p.total : money(left)} size={40} tween /><span class="grow"></span>
      <span class="end"><span>{over ? t('结束了') : t('最多还有')}</span>{#if !over}<b class="num">{time}</b>{/if}</span></div>
    {#if g}<p>{over && g.why ? WHY[g.why] ?? t('结束了') : t('{0} 个人玩过', g.people)}{over && !g.why ? t(' · 一共付出 {0}', g.given) : ''}{p.minLevel ? t(' · {0} 级以上', p.minLevel) : ''}</p>{/if}
  </section>

  <!-- It stays when the game is over: the last thing it shows is who won. -->
  {#if g && me}
    <div class={['stage', { full }]} transition:slide={unfold()}>
      <div class="bar"><span class={['light', { on, off: done || over }]}></span><span class="footnote grow">{done || over ? t('结束了') : on ? slow ? t('慢一点，太快了') : t('连上了') : g.state === 'waiting' ? t('机器在准备') : t('在等机器连上')}</span>
        <button class="small" onclick={() => (full = !full)}>{full ? t('退出全屏') : t('全屏')}</button></div>
      <div class="edge"><GameFrame bind:this={frame} page={g.page || PLAIN} {me} pot={(left ?? 0) / 100} {full} onsend={send} onerror={(s) => (pageBad = s)} /></div>
      {#each won as x (x.id)}<div class="won" in:fly={{ y: 60, duration: dur(620), easing: backOut }} out:fly={{ y: -50, duration: dur(300) }}>+<Amount value={x.amount} size={30} /></div>{/each}
    </div>
    <p class="footnote under">{t('框里是 {0} 写的页面，别在里面输密码。', p.sender.username)}{#if own && pageBad}<span class="bad"> {t('页面：{0}', pageBad)}</span>{/if}</p>
    {#if msg}<p class="footnote under bad" role="status">{msg}</p>{/if}
  {/if}

  {#if g}
    {#if !me && !over}
      <div class="go">
        {#if !session.me?.user}{#if !session.loading}<a class="btn btn-red" href={loginUrl()}>{t('登录后进去玩')}</a>{/if}
        {:else}<button class="btn btn-red" bind:this={button} disabled={busy || p.tooLow || p.blocked} onclick={sit}>{busy ? t('在进…') : own ? t('进去看看') : t('进去玩')}</button>{/if}
        {#if msg || p.tooLow || p.blocked}<p class="footnote" role="status">{msg || (p.tooLow ? ERR.level : ERR.blocked)}</p>{:else if own}<p class="footnote">{t('你发的局，自己赢了不给钱。')}</p>{/if}
      </div>
    {/if}
    {#if g.about}<h2 class="section-head">{t('怎么玩')}</h2><div class="group text"><Md text={g.about} /></div>{/if}
    {#if own && g.wrong}<h2 class="section-head">{t('代码最近一次出错')}</h2><div class="group"><pre class="code copy bad">{g.wrong}</pre></div><p class="footnote under">{t('只有你看得到。')}</p>{/if}
    {#if p.takers.length}
      <h2 class="section-head">{t('谁拿到了')}</h2>
      <div class="group">{#each p.takers as x (x.username)}<div class="row">{#if avatar(x.avatar, 64)}<img class="av" src={avatar(x.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}<span class="grow name">{x.username}</span><Amount value={x.amount} /></div>{/each}</div>
    {/if}
    <h2 class="section-head">{t('公不公平')}</h2>
    <div class="group">
      {#if g.source}<button class="row" aria-expanded={code} onclick={() => (code = !code)}><Tile icon="terminal" tint="#1c1c1e" /><span class="grow">{code ? t('收起代码') : t('看代码')}</span></button>{#if code}<pre class="code copy src" transition:slide={unfold()}>{g.source}</pre>{/if}{/if}
      <div class="row"><Tile icon="key" tint="#ff9500" /><span class="grow two"><span>{t('代码指纹')}</span><code class="footnote code copy hash">{g.hash}</code></span></div>
      {#if g.seed}<div class="row"><Tile icon="dice" tint="#5e5ce6" /><span class="grow two"><span>{t('骰子种子')}</span><code class="footnote code copy hash">{g.seed.join(' ')}</code></span></div>{/if}
    </div>
    <p class="footnote under">{g.source ? t('指纹是这份代码的 SHA-256，开局后不能改。') : t('开局后代码就不能改了。结束以后会公开，用 SHA-256 一算就知道是不是这份。')}{g.seed ? '' : ' ' + t('随机数的种子是 Drip 出的，发的人也不知道，结束后公开。')}</p>
    <div class="group"><button class="row" onclick={share}><Tile icon={copied ? 'check' : 'share'} tint={copied ? '#34c759' : '#007aff'} /><span class="grow">{copied ? t('链接已复制') : t('分享链接')}</span></button>
      {#if own && !over}<button class="row" onclick={end}><Tile icon="back" tint="#ff3b30" /><span class={['grow', { bad: sure }]}>{sure ? t('再点一次，结束这局') : t('提前结束')}</span></button>{/if}</div>
    {#if ending}<p class="footnote under" role="status">{ending}</p>{/if}
  {:else if bad}<p class="footnote under" role="status">{t('没连上，刷新再试')}</p>
  {:else}<div class="bone" style="height: 260px; margin-top: 20px" aria-busy="true"></div>{/if}
</main>

<style>
  .card { padding: 20px 22px 22px; border-radius: var(--r-card); color: #fff; background: radial-gradient(120% 140% at 0% 0%, #6a5cf0, transparent 60%), linear-gradient(150deg, #3d7bff, #6d3df0 60%, #b53fd6); }
  .who { display: flex; align-items: center; gap: 8px; font-size: 14px; }
  .who img { border-radius: 50%; }
  h1 { margin: 12px 0 14px; font-size: 26px; line-height: 1.2; font-weight: 700; overflow-wrap: anywhere; }
  .pot { display: flex; align-items: flex-end; gap: 12px; }
  .card :global(.drop) { filter: brightness(0) invert(1); }
  .end { display: flex; flex-direction: column; align-items: flex-end; font-size: 13px; }
  .end b { font-size: 20px; }
  .card p { margin: 10px 0 0; font-size: 15px; opacity: 0.95; }
  .stage { position: relative; margin-top: 18px; }
  .edge { border-radius: var(--r-card); overflow: hidden; box-shadow: 0 0 0 0.5px var(--sep), 0 14px 40px rgba(0, 0, 0, 0.1); }
  .full { position: fixed; inset: 0; z-index: 60; margin: 0; padding: max(8px, env(safe-area-inset-top)) 0 0; display: flex; flex-direction: column; background: var(--bg); }
  .full .edge { flex: 1; min-height: 0; border-radius: 0; box-shadow: none; }
  .bar { display: flex; align-items: center; gap: 8px; padding: 0 6px 8px 14px; }
  .light { width: 9px; height: 9px; border-radius: 50%; background: #ff9500; animation: blink 1.2s ease-in-out infinite; }
  .light.on { background: #34c759; animation: none; }
  .light.off { background: var(--label3); animation: none; }
  @keyframes blink { 50% { opacity: 0.3; } }
  .won { position: absolute; z-index: 2; left: 50%; bottom: 28px; margin-left: -90px; width: 180px; height: 60px; display: flex; align-items: center; justify-content: center; gap: 2px; border-radius: 30px; font-size: 30px; font-weight: 700; color: var(--label); background: var(--pop); box-shadow: 0 16px 50px rgba(0, 0, 0, 0.3); pointer-events: none; }
  .go { margin-top: 18px; text-align: center; }
  .go .btn { width: 100%; }
  .text { padding: 16px; }
  .small { min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .under { margin: 8px 16px 20px; }
  .grow { flex: 1; min-width: 0; }
  .two { display: flex; flex-direction: column; }
  .hash { overflow-wrap: anywhere; font-size: 12px; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  pre { margin: 0; padding: 14px 16px; font-size: 13px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 480px; overflow: auto; }
  .src { white-space: pre; border-top: 0.5px solid var(--sep); }
  .bad { color: var(--red); }
</style>
