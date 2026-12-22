<script lang="ts">
  import { onMount } from 'svelte';
  import { faLock, faShareNodes, faCheck } from '@fortawesome/free-solid-svg-icons';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, ApiError, avatar, loginUrl, type Packet } from '../lib/api';
  import { session } from '../lib/state.svelte';

  let { code }: { code: string } = $props();
  let p = $state<Packet | null>(null);
  let err = $state('');
  let pw = $state((() => { try { return sessionStorage.getItem(`drip.pw.${code}`) ?? ''; } catch { return ''; } })());
  let busy = $state(false);
  let got = $state<string | null>(null);
  let note = $state('');
  let copied = $state(false);
  let now = $state(Date.now());

  const REASONS: Record<string, string> = {
    gone: '手慢了，抢完了', already: '你已经抢过了', not_open: '还没到开抢时间', expired: '这个红包已经过期',
    missing: '找不到这个红包', password: '口令不对', login: '要先登录', bad_origin: '请求来源不对', server: '服务器出错了，等会再试',
  };

  async function load() {
    try { p = await api<Packet>(`/packets/${code}`); }
    catch (e) { err = e instanceof ApiError ? (REASONS[e.code] ?? e.code) : '网络不太好'; }
  }

  onMount(() => {
    load();
    const t = setInterval(() => (now = Date.now()), 1000);
    // Live remaining count, pushed by the server. No polling.
    let ws: WebSocket | null = null, stop = false, wait = 1000;
    const connect = () => {
      if (stop) return;
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/packets/${code}/live`);
      ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (p && typeof d.left === 'number') p.left = Math.min(p.left, d.left);
      };
      ws.onopen = () => (wait = 1000);
      ws.onclose = () => { if (!stop) setTimeout(connect, (wait = Math.min(wait * 2, 30000))); };
    };
    connect();
    return () => { stop = true; clearInterval(t); ws?.close(); };
  });

  const openIn = $derived(p ? new Date(p.openAt).getTime() - now : 0);
  const pct = $derived(p ? ((p.count - p.left) / p.count) * 100 : 0);
  const mine = $derived(got ?? p?.mine ?? null);
  const canGrab = $derived(!!p && !p.over && p.left > 0 && openIn <= 0 && !mine);

  async function take() {
    if (!p || busy) return;
    busy = true; note = '';
    try {
      const r = await api<{ amount: string; balance: string; left: number }>(`/packets/${code}/grab`, { body: { password: pw } });
      got = r.amount;
      p.left = Math.min(p.left, r.left);
      if (session.me) session.me.balance = r.balance;
      load();
    } catch (e) {
      const c = e instanceof ApiError ? e.code : 'server';
      note = REASONS[c] ?? c;
      if (c === 'already' || c === 'gone') load();
    } finally { busy = false; }
  }

  async function share() {
    const url = `${location.origin}/r/${code}`;
    try {
      if (navigator.share) await navigator.share({ title: p?.title, url });
      else { await navigator.clipboard.writeText(url); copied = true; setTimeout(() => (copied = false), 1600); }
    } catch {}
  }

  const fmtLeft = (ms: number) => {
    const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? `${h} 小时 ${m} 分` : m ? `${m} 分 ${x} 秒` : `${x} 秒`;
  };
  const time = (s: string) => new Date(s).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const drops = Array.from({ length: 14 }, (_, i) => ({ x: (i * 37) % 100, d: (i % 5) * 0.12, s: 14 + (i % 4) * 6 }));
</script>

<main class="page">
  {#if err}
    <h1 class="large-title">{err}</h1>
  {:else if !p}
    <div class="skeleton" aria-busy="true"></div>
  {:else}
    <section class="hero rise">
      <div class="from">
        {#if avatar(p.sender.avatar, 48)}<img src={avatar(p.sender.avatar, 48)} alt="" width="24" height="24" />{/if}
        <span>{p.sender.username} 的红包 · {p.kind === 'lucky' ? '拼手气' : '均分'}</span>
      </div>
      <h1 class="large-title">{p.title}</h1>
      <div class="total"><Amount value={p.total} size={40} /></div>
      <div class="meter" aria-label="已抢 {p.count - p.left} 份，共 {p.count} 份">
        <div class="bar"><span style:width="{pct}%"></span></div>
        <div class="footnote">{#if p.over}已结束{:else}<span class="live"></span>还剩 <span class="num">{p.left}</span> / {p.count} 份{/if}</div>
      </div>
    </section>

    <section class="action">
      {#if mine}
        <div class="got">
          {#if got}<div class="rain" aria-hidden="true">{#each drops as d}<span style:left="{d.x}%" style:animation-delay="{d.d}s" style:width="{d.s}px" style:height="{d.s * 1.3}px"></span>{/each}</div>{/if}
          <div class="footnote">你抢到了</div>
          <div class="mine"><Amount value={mine} size={56} /></div>
          <div class="footnote"><Icon icon={faCheck} size={11} /> 已进雨额</div>
        </div>
      {:else if !session.me?.user}
        <a class="btn btn-dark wide" href={loginUrl()}>登录后抢</a>
      {:else if openIn > 0}
        <button class="btn btn-plain wide" disabled>{fmtLeft(openIn)}后开抢</button>
      {:else if canGrab}
        {#if p.hasPassword}
          <label class="pw group"><span class="lock"><Icon icon={faLock} size={14} /></span><input bind:value={pw} placeholder="输入口令" autocomplete="off" /></label>
        {/if}
        <button class="open" onclick={take} disabled={busy || (p.hasPassword && !pw.trim())} aria-label="拆红包">拆</button>
      {:else}
        <button class="btn btn-plain wide" disabled>{p.over ? '已结束' : '抢完了'}</button>
      {/if}
      {#if note}<p class="note" role="status">{note}</p>{/if}
    </section>

    <button class="btn btn-plain wide share" onclick={share}><Icon icon={copied ? faCheck : faShareNodes} size={16} />{copied ? '链接已复制' : '分享链接'}</button>

    {#if p.takers.length}
      <h2 class="section-head">谁抢到了</h2>
      <div class="group">
        {#each p.takers as t, i (t.username)}
          <div class="row rise" style="--i:{i}">
            {#if avatar(t.avatar, 64)}<img class="av" src={avatar(t.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}
            <span class="who"><span>{t.username}</span><span class="footnote num">{time(t.at)}</span></span>
            <Amount value={t.amount} />
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</main>

<style>
  .skeleton { height: 280px; border-radius: var(--r-card); background: var(--fill); }
  .hero { text-align: center; padding: 12px 0 8px; }
  .from { display: inline-flex; align-items: center; gap: 8px; font-size: 15px; color: var(--label2); margin-bottom: 8px; }
  .from img { border-radius: 50%; }
  .total { margin-top: 12px; }
  .meter { max-width: 320px; margin: 20px auto 0; }
  .bar { height: 6px; border-radius: 3px; background: var(--fill); overflow: hidden; }
  .bar span { display: block; height: 100%; background: var(--red); border-radius: 3px; transition: width 0.5s cubic-bezier(.2,.8,.2,1); }
  .meter .footnote { margin-top: 8px; }
  .live { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--green); margin-right: 6px; vertical-align: 1px; animation: pulse 2s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; } }
  .action { display: flex; flex-direction: column; align-items: center; gap: 16px; margin: 36px 0 16px; min-height: 140px; justify-content: center; }
  .open {
    width: 128px; height: 128px; border-radius: 50%; background: var(--red); color: #fff;
    font-size: 44px; font-weight: 700; box-shadow: 0 12px 32px rgba(224, 52, 42, 0.35);
    transition: transform 0.15s ease;
  }
  .open:active { transform: scale(0.94); }
  .open[disabled] { opacity: 0.5; }
  .wide { width: 100%; max-width: 360px; }
  .share { display: flex; margin: 0 auto; }
  .pw { display: flex; align-items: center; gap: 10px; width: 100%; max-width: 360px; padding: 0 16px; height: 50px; }
  .pw input { flex: 1; border: 0; outline: none; background: transparent; font-size: 17px; }
  .lock { color: var(--label2); display: inline-flex; }
  .note { margin: 0; color: var(--red); font-size: 15px; }
  .got { position: relative; text-align: center; }
  .mine { animation: pop 0.5s cubic-bezier(.2,1.4,.4,1) both; margin: 4px 0; }
  @keyframes pop { from { transform: scale(0.6); opacity: 0; } }
  .rain { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 30; }
  .rain span { position: absolute; top: -40px; background: url(/drop.svg) center / contain no-repeat; animation: fall 1.4s cubic-bezier(.4,0,.7,1) both; }
  @keyframes fall { to { transform: translateY(110vh); opacity: 0.2; } }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
</style>
