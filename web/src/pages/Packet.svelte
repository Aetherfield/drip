<script lang="ts">
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import { flip } from 'svelte/animate';
  import { fade, fly, scale, slide } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import Passwords from '../lib/Passwords.svelte';
  import { dur, reduced, shake, unfold } from '../lib/motion';
  import { api, ApiError, avatar, demo, embedded, loginUrl, unitOf, type King, type Packet } from '../lib/api';
  import Oops_ from '../lib/Oops.svelte';
  import { oopsOf, type Oops } from '../lib/oops';
  import { session, theme } from '../lib/state.svelte';
  import { guard, Line, nameOf, type Human, type State } from '../lib/human';
  import Check from '../lib/Check.svelte';
  import Tile from '../lib/Tile.svelte';
  import Embed from '../lib/Embed.svelte';
  import Next from '../lib/Next.svelte';
  import Raise from '../lib/Raise.svelte';
  import PageRow from '../lib/PageRow.svelte';
  import { attach, factsOf } from '../lib/page.svelte';
  import Proof from '../lib/Proof.svelte';
  import Contest from './Contest.svelte';
  import Riddle from './Riddle.svelte';
  import { rainOf } from '../lib/cover';
  import { tagsOf } from '../lib/titles';

  let { code }: { code: string } = $props();
  let p = $state<Packet | null>(null);
  let err = $state<Oops | null>(null);
  let pw = $state((() => { try { return sessionStorage.getItem(`drip.pw.${code}`) ?? ''; } catch { return ''; } })());
  let busy = $state(false);
  let got = $state<string | null>(null);
  let note = $state('');
  let copied = $state(false);
  let now = $state(Date.now());
  let pushed = $state.raw<object | null>(null);
  let news = $state.raw<object | null>(null);

  const REASONS: Record<string, string> = {
    gone: t('手慢了，抢完了'), already: t('你已经抢过了'), not_open: t('还没到开抢时间'), expired: t('这个红包已经过期'),
    missing: t('找不到这个红包'), password: t('口令不对，再想想'), login: t('要先登录'), own: t('自己发的 LDC 红包自己抢不了，Credit 不让付给自己'), no_account: t('你在那个网站还没有账户。去登录一次再来抢，这份先放回去了'), level: t('你的信任等级不够。刚升级的话，重新登录一次'), token: t('发的人不让程序领'), blocked: t('这个红包你抢不了'), banned: t('你的号被站长封了'), paused: t('发的人那边付不出 LDC 了，先暂停'), no_credit: t('你的号还收不了 LDC：先去 credit.linux.do 登录一次。改过用户名的话，在这里重新登录'), bad_origin: t('请求来源不对'), human: t('没通过人机验证，再点一次试试'), human_down: t('验证服务没连上，再点一次试试'), server: t('服务器出错了，等会再试'),
  };

  async function load() {
    try { p = await api<Packet>(`/packets/${code}`); document.title = t('{0} · {1} 的红包', p.title, p.sender.username); }
    catch (e) { if (!p) err = oopsOf(e, 'packet'); } // what is on the screen already stays
  }

  onMount(() => {
    load();
    // Without a login it may be two seconds old, and what happened in them is told to nobody again.
    const again = setTimeout(() => { if (!session.me?.user && p && !p.over && p.left) load(); }, 3500);
    const t = setInterval(() => (now = Date.now()), 1000);
    // Live remaining count, pushed by the server. No polling.
    let ws: WebSocket | null = null, stop = false, wait = 1000;
    const connect = () => {
      if (stop) return;
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/packets/${code}/live`);
      ws.onmessage = (m) => {
        const d = JSON.parse(m.data);
        if (!p) return;
        if (d.board) pushed = d.board;
        if (d.riddle) news = d.riddle;
        if (d.over && (p.kind === 'code' || p.kind === 'riddle')) load();
        // More shares than before: nothing here counts up by itself.
        if (d.raised) { setTimeout(load, Math.random() * 600); return; }
        if (typeof d.left === 'number') p.left = Math.min(p.left, d.left);
        if (d.paused) p.paused = true;
        if (d.over) p.over = true;
        const own = d.taker?.username === session.me?.user?.username && !got; // not before the coin stops
        // The sender's own share is in no race.
        const runs = d.taker && !own && d.taker.username !== p.sender.username;
        if (runs && typeof d.taker.ms === 'number' && (!p.fastest || d.taker.ms < p.fastest.ms)) p.fastest = d.taker;
        if (runs && p.kind === 'lucky' && (!p.luckiest || Number(d.taker.amount) > Number(p.luckiest.amount))) p.luckiest = d.taker;
        if (runs && p.unluckiest && Number(d.taker.amount) < Number(p.unluckiest.amount)) p.unluckiest = d.taker;
        if (d.taker && !(d.taker.username === session.me?.user?.username && !got) && !p.takers.some((t) => t.username === d.taker.username)) p.takers = [d.taker, ...p.takers].slice(0, 30);
      };
      ws.onopen = () => (wait = 1000);
      ws.onclose = () => { if (!stop) setTimeout(connect, (wait = Math.min(wait * 2, 30000))); };
    };
    connect();
    return () => { stop = true; clearTimeout(again); clearInterval(t); ws?.close(); };
  });

  const openIn = $derived(p ? new Date(p.openAt).getTime() - now : 0);
  const pct = $derived(p ? ((p.count - p.left) / p.count) * 100 : 0);
  const mine = $derived(got ?? p?.mine ?? null);
  /** Paid by the sender's account elsewhere: at Credit, or at `host` in its points. */
  const ldc = $derived(!!p && p.currency !== 'drip'), host = $derived(p?.points?.host);
  const unit = $derived(p ? unitOf(p) : 'drip');
  const canGrab = $derived(!!p && !p.over && p.left > 0 && openIn <= 0 && !mine && !p.paused && !p.tooLow && !p.blocked && !session.me?.banned && !(ldc && p.isSender));

  // The sender keeps somebody out of their next 红包, from the list of who grabbed this one.
  let sureOf = $state('');
  const out = $state<Record<string, boolean>>({});
  async function keepOut(name: string) {
    if (sureOf !== name) { sureOf = name; setTimeout(() => { if (sureOf === name) sureOf = ''; }, 4000); return; }
    sureOf = '';
    try { await api('/blocks', { body: { username: name } }); out[name] = true; } catch { note = t('没连上，再试一次'); }
  }

  let resuming = $state(false);
  let resumed = $state('');
  async function resume() {
    resuming = true; resumed = '';
    try {
      const r = await api<{ paused: string | null; unpaid: number; tried: number }>(`/packets/${code}/resume`, { body: {} });
      resumed = !r.tried && r.unpaid ? t('刚试过，过一分钟再来') : r.paused ? t('还是不行：{0}', r.paused) : r.unpaid ? t('还有 {0} 份在等对方答复', r.unpaid) : t('都付出去了');
      await load();
    } catch { resumed = t('没连上，再试一次'); } finally { resuming = false; }
  }

  // 人机验证 starts with the page, so that the tap only has to hand over the pass. It is good for ten minutes: renewed
  // while somebody is looking, and not begun long before a 红包 opens.
  let box = $state<HTMLElement>();
  let how = $state<Partial<Record<Human['kind'], State>>>({});
  const line = new Line();
  $effect(() => () => line.close());
  let guarded: { of: string; g: ReturnType<typeof guard> } | null = null;
  const pass = () => {
    const h = p?.human;
    if (!h) return null;
    const of = JSON.stringify(h);
    if (guarded?.of !== of) { how = {}; guarded = { of, g: guard(h, code, () => box!, (k, s) => (how[k] = s), line) }; }
    return guarded.g;
  };
  /** The ring round the coin: all of them together. null = nothing left to wait for. */
  const ring = $derived.by(() => {
    const all = p?.human;
    if (!ready || !all || all.every((h) => how[h.kind]?.at === 'ok')) return null;
    return { p: all.reduce((n, h) => { const s = how[h.kind]; return n + (s?.at === 'ok' ? 1 : s?.p ?? 0); }, 0) / all.length, known: all.some((h) => how[h.kind]?.at === 'ok' || how[h.kind]?.p !== undefined) || !all.some((h) => how[h.kind]?.at === 'run') };
  });
  const ready = $derived(!!session.me?.user && (canGrab || (openIn > 0 && openIn < 540_000 && !p?.tooLow && !p?.blocked)));
  $effect(() => {
    if (!box || !ready) return;
    const go = () => { if (document.visibilityState === 'visible') pass()?.ahead(); };
    go();
    const h = setInterval(go, 30_000);
    document.addEventListener('visibilitychange', go);
    return () => { clearInterval(h); document.removeEventListener('visibilitychange', go); };
  });

  async function grab() {
    for (let again = false; ; again = true) {
      const g = pass();
      let passes: string[] | undefined;
      try { passes = await g?.passes(); } catch (e) { throw e instanceof ApiError ? e : new ApiError(403, e instanceof Error && e.message === 'script' ? 'human_down' : 'human'); }
      try { return await api<{ amount: string; balance?: string; left: number; pay?: 'done' | 'pending' | 'failed' }>(`/packets/${code}/grab`, { body: { password: pw, passes } }); }
      catch (e) {
        // Another one was turned on again since this page was opened, or a pass ran out.
        if (again || !(e instanceof ApiError) || e.code !== 'human') throw e;
        g?.drop(); await load();
      }
    }
  }

  async function take() {
    if (!p || busy) return;
    busy = true; note = '';
    // Let the coin make at least one full turn, even when the answer is instant.
    const spin = new Promise((ok) => setTimeout(ok, reduced() ? 0 : 750));
    try {
      const r = await grab();
      await spin;
      got = r.amount;
      p.left = Math.min(p.left, r.left);
      if (session.me && r.balance) session.me.balance = r.balance;
      if (r.pay) p.pay = r.pay;
      load();
    } catch (e) {
      await spin;
      const c = e instanceof ApiError ? e.code : 'server';
      note = REASONS[c] ?? c;
      shake(c === 'password' ? pwBox : env);
      if (c === 'gone' && p) p.left = 0;
      // Everybody who came too late would ask at the same moment.
      if (c === 'gone') setTimeout(load, 600 + Math.random() * 5000);
      if (c === 'already' || c === 'paused') load();
    } finally { busy = false; }
  }

  async function share(text = '') {
    const url = `${location.origin}/r/${code}`;
    try {
      if (navigator.share) await navigator.share({ title: p?.title, ...(text ? { text } : {}), url });
      else { await navigator.clipboard.writeText(text ? `${text}\n${url}` : url); copied = true; setTimeout(() => (copied = false), 1600); }
    } catch {}
  }

  // 附带网页. A 判定器 and a 比代码 answer it themselves.
  const why = () => (mine ? 'already_claimed' : p!.over || p!.left === 0 ? 'ended' : openIn > 0 ? 'not_open' : p!.paused ? 'paused' : 'not_in_scope');
  attach({
    packet: () => (p && p.kind !== 'code' && p.kind !== 'riddle' ? p : null), dark: () => (theme.value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme.value === 'dark'), share,
    facts: () => factsOf(p!, {}), me: () => ({ open: canGrab, ...(canGrab ? {} : { why: why() }), claim: mine ? { amount: mine, unit: factsOf(p!, {}).unit, payment: p!.currency === 'drip' || p!.pay === 'done' ? 'paid' : p!.pay === 'failed' ? 'failed' : 'paying' } : null }),
    fill(a) {
      if (!canGrab) return { filled: false, reason: why() };
      if (!p!.hasPassword) return { filled: false, reason: 'no_input' };
      if ([...a].length > 64 || /[\r\n]/.test(a)) return { filled: false, reason: 'invalid_input', message: t('口令最多 64 个字，一行') };
      pw = a; pwBox?.scrollIntoView({ block: 'center' }); return { filled: true };
    },
  });

  const fmtLeft = (ms: number) => {
    const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? t('{0} 小时 {1} 分', h, m) : m ? t('{0} 分 {1} 秒', m, x) : t('{0} 秒', x);
  };
  const time = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const drops = Array.from({ length: 34 }, (_, i) => ({ x: (i * 37 + 11) % 100, d: 0.35 + ((i * 7) % 11) * 0.09, s: 12 + ((i * 5) % 7) * 4, t: 1.1 + ((i * 3) % 5) * 0.16 }));

  // The last share is gone: check the final 手气王 once, spread out so a full room does not ask in the same instant.
  let settled = false;
  $effect(() => {
    if (p && p.left > 0) settled = false; // somebody added some
    if (settled || !p || p.over || p.left > 0) return;
    settled = true;
    setTimeout(load, 300 + Math.random() * 1500);
  });
  const final = $derived(!!p && (p.over || p.left === 0));
  /** It could still be had when this page saw it first. */
  let seenOpen = $state(false);
  $effect(() => { if (p && !final) seenOpen = true; });
  const took = (ms: number) => ms < 60_000 ? t('{0} 秒', (ms / 1000).toFixed(2)) : ms < 3600_000 ? t('{0} 分 {1} 秒', Math.floor(ms / 60_000), Math.floor((ms % 60_000) / 1000)) : t('{0} 小时 {1} 分', Math.floor(ms / 3600_000), Math.floor((ms % 3600_000) / 60_000));

  // The sender ends it early.
  let sure = $state(false);
  let ending = $state('');
  async function end() {
    if (!sure) { sure = true; setTimeout(() => (sure = false), 4000); return; }
    sure = false; ending = '';
    try { const r = await api<{ balance: string }>(`/packets/${code}/close`, { body: {} }); if (session.me) session.me.balance = r.balance; await load(); }
    catch { ending = t('没成功，再试一次'); }
  }

  let env = $state<HTMLElement>();
  let pwBox = $state<HTMLElement>();

  // The sender can add more 口令 while it is live.
  let adding = $state(false);
  let extra = $state<string[]>([]);
  let extraBad = $state('');
  let added = $state('');
  async function addMore() {
    added = '';
    try {
      const r = await api<{ count: number }>(`/packets/${code}/passwords`, { body: { passwords: extra } });
      if (p) p.passwordCount = r.count;
      adding = false; added = t('加好了，现在有 {0} 个口令', r.count);
    } catch (e) { added = e instanceof ApiError && e.code === 'cannot_add' ? t('加不了：最多 32 个，而且要红包还没结束') : t('没加上，再试一次'); }
  }
</script>

{#if err}
  <Oops_ oops={err} retry={() => { err = null; load(); }} />
{:else if p?.kind === 'code'}
  <Contest {p} {pushed} reload={load} />
{:else if p?.kind === 'riddle'}
  <Riddle {p} {news} reload={load} />
{:else}
<main class="page split">
  {#if !p}
    <div class="env bone" aria-busy="true"></div>
  {:else}
    <div class="cols"><div class="col stay">
    <div class={['env', { opened: !!mine, live: !!got, busy, dim: !mine && (p.over || p.left === 0) }]} bind:this={env} data-cover={p.cover ?? 'red'} style:--rain={rainOf(p.cover)} style="view-transition-name: packet">
      <div class="in">
      <div class="letter">
        {#if mine}
          <span class="footnote">{t('你抢到了')}</span>
          <Amount value={mine} size={54} {unit} tween from={got ? '0.00' : undefined} />
          {#if !ldc}<span class="footnote ok"><Icon icon="check" size={11} /> {got ? t('已进雨额') : t('抢到时已存进雨额')}</span>
          {:else if p.pay === 'done'}<span class="footnote ok"><Icon icon="check" size={11} /> {host ? t('已存进你在 {0} 的账户', host) : t('已付到你的 Credit，扣完手续费到账')}</span>
          {:else if p.pay === 'failed'}<span class="footnote why">{t('发的人暂时付不出来，这份给你留着，会自动补发')}</span>
          {:else}<span class="footnote why">{host ? t('在等 {0} 确认', host) : t('在等 Credit 确认')}</span>{/if}
        {/if}
      </div>
      <div class="front"></div>
      <div class="flap">
        <div class="from">
          {#if avatar(p.sender.avatar, 96)}<img src={avatar(p.sender.avatar, 96)} alt="" width="44" height="44" />{/if}
          <span>{t('{0} 的红包', p.sender.username)}</span>
        </div>
        <h1 class="copy">{p.title}</h1>
        <span class="kind">{ldc ? `${p.points?.name ?? 'LDC'} · ` : ''}{p.kind === 'lucky' ? t('拼手气') : t('均分')}{p.rule === 'band' ? t(' · 均值 ±{0}%', p.spread) : p.rule === 'cut' ? t(' · 随机切') : p.rule === 'double' ? t(' · 二倍均值') : ''}{p.minLevel ? t(' · {0} 级以上', p.minLevel) : ''}</span>
      </div>
      {#if !mine}
        {#if canGrab && session.me?.user}
          <button class="coin" onclick={take} disabled={busy || (p.hasPassword && !pw.trim())} aria-label={t('拆红包')}>{#if ring}<svg class={['ring', { known: ring.known }]} viewBox="0 0 116 116" aria-hidden="true" out:fade={{ duration: dur(500) }}><circle cx="58" cy="58" r="55" /><circle class="arc" cx="58" cy="58" r="55" pathLength="100" style:stroke-dashoffset={ring.known ? 100 - ring.p * 100 : 72} /></svg>{/if}<span class={['face', { small: t('拆').length > 1 }]}>{t('拆')}</span></button>
        {:else}
          <span class="coin still"><span class="face small">{p.over ? t('结束') : p.left === 0 ? t('抢完') : p.paused ? t('暂停') : ldc && p.isSender ? t('已发') : openIn > 0 ? t('等等') : t('拆')}</span></span>
        {/if}
      {/if}
      </div>
    </div>
    {#if got}<div class="rain" aria-hidden="true">{#each drops as d}<span style="left:{d.x}%; animation-delay:{d.d}s; animation-duration:{d.t}s; width:{d.s}px; height:{d.s * 1.3}px"></span>{/each}</div>{/if}

    <section class="action">
      {#if !mine && canGrab && session.me?.user && p.hasPassword}
        <div class="pw group" bind:this={pwBox} transition:slide={unfold()}>
          <label><span class="lock"><Icon icon="lock" size={14} /></span><input bind:value={pw} placeholder={t('输入口令')} autocomplete="off" onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing && pw.trim()) take(); }} /></label>
          {#if p.hint}<p class="footnote">{t('提示：')}<span class="copy">{p.hint}</span></p>{/if}
        </div>
      {/if}
      {#if !mine && !session.me?.user && !session.loading && canGrab}
        <a class="btn btn-dark wide" href={loginUrl()}>{embedded ? t('去 Drip 抢') : t('登录后抢')}</a>
      {:else if !mine && openIn > 0 && !p.over}
        <p class="count"><span class="footnote">{t('开抢还有')}</span><span class="title2">{fmtLeft(openIn)}</span></p>
      {/if}
      {#if ldc && p.paused && !p.isSender && !mine && p.left > 0}<p class="footnote why">{t('发的人那边付不出来了。他补上以后，刷新就能继续抢。')}</p>{/if}
      {#if ldc && p.isSender}<p class="footnote why">{host ? t('从你在 {0} 的账户直接付给抢到的人。', host) : t('LDC 从你的 Credit 直接付给抢到的人。')}</p>{/if}
      {#if host && !p.isSender && canGrab}<p class="footnote why">{t('抢的时候会把你的 LINUX DO 用户名和编号发给 {0}，积分直接进你在那边的账户。', host)}</p>{/if}
      {#if (p.blocked || session.me?.banned) && !mine && !p.over && p.left > 0}<p class="footnote why">{session.me?.banned ? t('你的号被站长封了：{0}', session.me.banned.reason) : t('这个红包你抢不了')}</p>{/if}
      {#if p.tooLow && !p.blocked && !mine && !p.over && p.left > 0}<p class="footnote why">{t('这个红包要 LINUX DO 信任等级 {0} 级以上。刚升级的话，重新登录一次就行。', p.minLevel)}</p>{/if}
      <div class={['human', { shut: !p.human?.some((h) => how[h.kind]?.at === 'tap') }]} data-frames bind:this={box}></div>
      {#if ready && p.human?.some((h) => h.kind === 'hcaptcha')}<p class="footnote why broad">{t('这个页面用 hCaptcha 确认你是真人：')}<a href="https://www.hcaptcha.com/privacy" target="_blank" rel="noopener">{t('隐私政策')}</a> · <a href="https://www.hcaptcha.com/terms" target="_blank" rel="noopener">{t('条款')}</a></p>{/if}
      {#if note}{#key note}<p class="note" role="status" in:fly={{ y: 8, duration: dur(260) }}>{note}</p>{/key}{/if}
    </section>
    {#if final && !p.isSender && !embedded}<Next {code} soon={seenOpen} />{/if}

    <div class="group facts">
      <section class="meter" aria-label={t('已抢 {0} 份，共 {1} 份', p.count - p.left, p.count)}>
        <div class="line"><Amount value={p.total} size={28} {unit} /><span class="footnote">{#if p.over}{t('已结束')}{:else}{#if p.left > 0}<span class="live"></span>{/if}{t('还剩')} {#key p.left}<span class="num tick">{p.left}</span>{/key} {t('/ {0} 份', p.count)}{/if}</span></div>
        <div class="bar"><span style:transform="scaleX({pct / 100})"></span></div>
      </section>
      {#if !final}<div class="row"><Tile icon="clock" tint="#ff9500" /><span class="grow">{t('什么时候结束')}</span><span class="val2">{new Date(p.expiresAt).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></div>{/if}
      {#if ready && p.human}{#each p.human as h (h.kind)}<Check kind={h.kind} state={how[h.kind]} again={() => pass()?.again(h.kind)} />{/each}
      {:else if !final && p.checks.length}<div class="row"><Tile icon="gauge" tint="#30b0c7" /><span class="grow whole">{t('人机验证')}</span><span class="val2 names">{p.checks.map((k) => nameOf(k)).join(t('、'))}</span></div>{/if}
      <PageRow {p} reload={load} />
      <button class="row" onclick={() => share()}><Tile icon={copied ? 'check' : 'share'} tint={copied ? '#34c759' : '#007aff'} /><span class="grow">{copied ? t('链接已复制') : t('分享链接')}</span></button>
      <Embed {code} title={p.title} />
    </div>
    </div><div class="col">

    {#if p.isSender && ldc && (p.unpaid > 0 || p.paused)}
      <section class="stuck" transition:slide={unfold()}>
        <span class="headline">{p.pausedWhy ? t('付不出去：{0}', p.pausedWhy) : t('有几份还没付清')}</span>
        <span class="subhead">{t('{0} 份等着付{1}。余额或密钥弄好后点一下，不点的话大约每半小时也会自动重试。', p.unpaid, p.paused ? t('，红包先暂停了') : '')}</span>
        <button class="btn btn-dark" disabled={resuming} onclick={resume}>{resuming ? t('在付…') : t('现在补发')}</button>
        {#if resumed}<span class="footnote" role="status">{resumed}</span>{/if}
      </section>
    {/if}

    {#if p.isSender && !p.over && (p.hasPassword || p.left > 0)}
      <h2 class="section-head">{t('管理')}</h2>
      <div class="group">
        {#if p.hasPassword}
          <button class="row" aria-expanded={adding} onclick={() => { adding = !adding; added = ''; }}><Tile icon="key" tint="#ff375f" /><span class="grow">{t('再加几个口令')}</span><span class="val2">{t('现在有 {0} 个', p.passwordCount)}</span></button>
          {#if adding}
            <div transition:slide={unfold()}><Passwords bind:values={extra} bind:problem={extraBad} />
              <div class="two"><button class="btn btn-plain" onclick={() => (adding = false)}>{t('算了')}</button><button class="btn btn-dark" disabled={!!extraBad} onclick={addMore}>{t('加进去')}</button></div>
            </div>
          {/if}
        {/if}
        {#if p.left > 0}<button class="row" onclick={end}><Tile icon="back" tint="#ff3b30" /><span class={['grow', { red: sure }]}>{sure ? t('再点一次，结束红包') : t('提前结束')}</span></button>{/if}
      </div>
      <p class="footnote under">{added || ending || [p.hasPassword ? t('口令只存了哈希，加过的看不到原文。') : '', p.left > 0 ? (ldc ? t('结束后没人能再抢，已经抢到的照付。') : t('结束后没人能再抢，剩下的立刻退回雨额。')) : ''].join('')}</p>
    {/if}

    {#snippet king(k: King, title: string, luck: boolean, i: number)}
      <div class={['king', { luck }]} in:scale={{ start: 0.7, duration: dur(560), delay: dur(i * 140), easing: backOut }}>
        <span class="face2">
          {#if avatar(k.avatar, 96)}<img src={avatar(k.avatar, 96)} alt="" />{:else}<span class="ph">{k.username[0]}</span>{/if}
          <span class="mark"><Icon icon={luck ? 'crown' : 'bolt'} size={12} /></span>
        </span>
        <span class="title">{title}</span>
        <span class="name">{k.username}</span>
        <span class="val">{#if luck}<Amount value={k.amount} {unit} />{:else}<span class="num">{took(k.ms)}</span>{/if}</span>
      </div>
    {/snippet}
    {#snippet loser(k: King, title: string, slow: boolean, i: number)}
      <div class="loser" in:scale={{ start: 0.8, duration: dur(480), delay: dur(280 + i * 120), easing: backOut }}>
        <span class="face3">{#if avatar(k.avatar, 96)}<img src={avatar(k.avatar, 96)} alt="" />{:else}<span class="ph">{k.username[0]}</span>{/if}<span class="mark"><Icon icon={slow ? 'clock' : 'down'} size={10} /></span></span>
        <span class="lt"><span class="title">{title}</span><span class="name">{k.username}</span><span class="val">{#if slow}<span class="num">{took(k.ms)}</span>{:else}<Amount value={k.amount} {unit} />{/if}</span></span>
      </div>
    {/snippet}
    {#if p.luckiest || p.fastest}
      <section class="kings" aria-label={t('手气王和手速王')}>
        {#if final && p.luckiest && p.fastest && p.luckiest.username === p.fastest.username}
          <div class="king luck both" in:scale={{ start: 0.7, duration: dur(560), easing: backOut }}>
            <span class="face2">{#if avatar(p.luckiest.avatar, 96)}<img src={avatar(p.luckiest.avatar, 96)} alt="" />{:else}<span class="ph">{p.luckiest.username[0]}</span>{/if}<span class="mark"><Icon icon="crown" size={12} /></span></span>
            <span class="title">{t('双冠王')}</span><span class="name">{p.luckiest.username}</span>
            <span class="val pair"><Amount value={p.luckiest.amount} {unit} /><span class="num">{took(p.luckiest.ms)}</span></span>
          </div>
        {:else}
        {#if p.luckiest}{#key p.luckiest.username}{@render king(p.luckiest, final ? t('手气王') : t('手气王 · 暂时领先'), true, 0)}{/key}{/if}
        {#if p.fastest}{#key p.fastest.username}{@render king(p.fastest, t('手速王'), false, p.luckiest ? 1 : 0)}{/key}{/if}
        {/if}
      </section>
    {/if}
    {#if p.unluckiest || (final && p.slowest)}
      <section class="losers" aria-label={t('手气亡和手速亡')}>
        {#if p.unluckiest}{#key p.unluckiest.username}{@render loser(p.unluckiest, !final ? t('手气亡 · 暂时垫底') : p.unluckiest.username === p.fastest?.username ? t('手气亡 · 白跑一趟') : t('手气亡'), false, 0)}{/key}{/if}
        {#if final && p.slowest}{@render loser(p.slowest, t('手速亡'), true, 1)}{/if}
      </section>
    {/if}

    <Raise {p} {unit} ended={p.over} done={load} />
    {#if p.takers.length}
      <h2 class="section-head">{t('谁抢到了')}</h2>
      <div class="group">
        {#each p.takers as k (k.username)}
          <div class="row" animate:flip={{ duration: dur(380) }} in:fly={{ y: -22, duration: dur(460), easing: backOut }}>
            {#if avatar(k.avatar, 64)}<img class="av" src={avatar(k.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}
            <span class="who"><span class="nm">{k.username}{#each tagsOf(p, k, final) as x (x.name)}<span class={['tag', x.look]} in:scale={{ start: 0.5, duration: dur(360), easing: backOut }}>{x.name}</span>{/each}{#if k.token}<span class="tag bot">{t('令牌')}</span>{/if}</span><span class="footnote num">{time(k.at)}</span></span>
            {#if p.isSender && k.username !== session.me?.user?.username}<button class={['keep', { sure: sureOf === k.username }]} disabled={out[k.username]} onclick={() => keepOut(k.username)}>{out[k.username] ? t('已拉黑') : sureOf === k.username ? t('确认拉黑') : t('拉黑')}</button>{/if}
            <Amount value={k.amount} {unit} />
          </div>
        {/each}
      </div>
    {/if}
    <Proof {p} />
    </div></div>
  {/if}
</main>
{/if}

<style>
  /* The envelope: letter at the back, a pocket in front, a flap on top, the coin on the seam. */
  .env { position: relative; width: min(320px, 100%); height: 420px; margin: 4px auto 0; border-radius: 28px; background: var(--e6, #a81f17); box-shadow: 0 22px 50px color-mix(in srgb, var(--e6, #a81f17) 34%, transparent); transition: box-shadow 0.6s ease, background 0.2s linear 0.6s, filter 0.4s ease; }
  /* Nothing here is clipped by the parent (that leaves dark corners while a 3D child moves): each layer has its own shape. */
  .in { position: absolute; inset: 0; perspective: 900px; }
  @media (max-height: 640px) {
    .env { height: max(300px, calc(100svh - 236px)); }
    .flap { padding-top: 22px; }
    .from { gap: 4px; }
    .env h1 { margin: 8px 0 4px; font-size: 22px; -webkit-line-clamp: 2; line-clamp: 2; }
  }
  @media (max-height: 480px) { .env { height: 280px; } .from img { display: none; } }
  .env.bone { background-color: var(--fill); box-shadow: none; }
  .env.dim { filter: saturate(0.35) brightness(0.92); }
  .env.opened { background: var(--card); box-shadow: 0 18px 44px rgba(0, 0, 0, 0.14); }
  .letter { position: absolute; inset: 0; border-radius: 28px; background: var(--card); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding-bottom: 60px; opacity: 0; }
  .opened .letter { opacity: 1; }
  .ok { display: inline-flex; align-items: center; gap: 6px; }
  .front { position: absolute; left: 0; right: 0; bottom: 0; height: 52%; border-radius: 0 0 28px 28px; clip-path: inset(0 0 0 0); background: linear-gradient(180deg, var(--e3) 30%, var(--e4) 42%, var(--e5)); }
  .flap { position: absolute; left: 0; right: 0; top: 0; height: 66%; padding: 44px 24px 0; text-align: center; color: #fff; background: linear-gradient(180deg, var(--e1), var(--e2)); z-index: 0; border-radius: 28px 28px 0 0; clip-path: ellipse(98% 100% at 50% 0); transform-origin: top; backface-visibility: hidden; }
  .opened .flap { transform: rotateX(100deg); opacity: 0; }
  .opened:not(.live) .flap { display: none; } /* already open on arrival: nothing to animate */
  .opened .front { clip-path: inset(68% 0 0 0); }
  .live .flap { transition: transform 0.75s cubic-bezier(0.5, 0, 0.2, 1), opacity 0.2s linear 0.5s; }
  .live .front { transition: clip-path 0.8s cubic-bezier(0.3, 1.1, 0.4, 1) 0.28s; }
  .live .letter > :global(*) { animation: letter 0.7s cubic-bezier(0.2, 1.2, 0.3, 1) 0.2s both; }
  @keyframes letter { from { opacity: 0; transform: translateY(70px) scale(0.85); } }
  .from { display: flex; flex-direction: column; align-items: center; gap: 8px; font-size: 15px; color: rgba(255, 255, 255, 0.9); }
  .from img { border-radius: 50%; }
  h1 { margin: 14px 0 6px; font-size: 26px; line-height: 1.25; font-weight: 700; text-wrap: balance; overflow-wrap: anywhere; }
  .env h1 { display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .kind { font-size: 13px; color: rgba(255, 255, 255, 0.85); }
  .coin { position: absolute; z-index: 1; left: 50%; top: 66%; width: 96px; height: 96px; margin: -48px 0 0 -48px; border-radius: 50%; perspective: 500px; transition: transform 0.35s cubic-bezier(0.3, 1.8, 0.4, 1); }
  .ring { position: absolute; inset: -10px; width: 116px; height: 116px; pointer-events: none; rotate: -90deg; fill: none; stroke: rgba(255, 255, 255, 0.22); stroke-width: 4; }
  .ring .arc { stroke: #ffe3a3; stroke-linecap: round; stroke-dasharray: 100; transition: stroke-dashoffset 0.3s linear; transform-origin: center; }
  .ring:not(.known) .arc { animation: round 1.1s linear infinite; }
  @keyframes round { to { transform: rotate(360deg); } }
  .face { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; border-radius: 50%; font-size: 38px; font-weight: 700; color: #7a4310; background: radial-gradient(circle at 35% 28%, #ffeec4, #f3cf86 55%, #e2b25c); box-shadow: 0 8px 20px rgba(90, 10, 5, 0.4), inset 0 0 0 4px rgba(255, 255, 255, 0.35); }
  .face.small { font-size: 22px; }
  button.coin:not([disabled]) .face { animation: beat 2.4s ease-in-out infinite; }
  @media (hover: hover) { button.coin:hover:not([disabled]) { transform: scale(1.06); } }
  button.coin:active:not([disabled]) { transform: scale(0.88); transition-duration: 0.08s; }
  button.coin[disabled] { cursor: default; }
  .busy .coin .face, .busy .coin[disabled] .face { animation: spin 0.75s linear infinite; }
  .live .coin { transform: scale(0); }
  @keyframes beat { 0%, 100% { transform: none; } 50% { transform: scale(1.05); } }
  @keyframes spin { to { transform: rotateY(360deg); } }

  .rain { position: fixed; inset: 0; pointer-events: none; overflow: hidden; z-index: 30; }
  .rain span { position: absolute; top: -50px; background: url(/drop.svg) center / contain no-repeat; animation: pour 1.3s cubic-bezier(0.5, 0.1, 0.8, 0.6) both; }
  @keyframes pour { to { transform: translateY(112vh); opacity: 0.35; } }

  .action { display: flex; flex-direction: column; align-items: center; gap: 12px; margin: 20px 0; }
  .why { margin: 0; max-width: 300px; text-align: center; }
  .stuck { display: flex; flex-direction: column; gap: 8px; margin: 20px 0 0; padding: 16px; border-radius: var(--r-card); background: color-mix(in srgb, #ff9500 16%, var(--card)); }
  .count { display: flex; flex-direction: column; align-items: center; margin: 0; font-variant-numeric: tabular-nums; }
  .wide { width: 100%; max-width: 360px; }
  .facts, .action { max-width: 420px; margin-inline: auto; }
  .facts button.row, .group > button.row { width: 100%; text-align: left; font-size: 17px; }
  .grow { flex: 1; min-width: 0; }
  .val2 { color: var(--label2); font-size: 17px; }
  .whole { white-space: nowrap; flex: 1 0 auto; }
  .names { text-align: right; line-height: 1.35; padding: 8px 0; }
  .red { color: var(--red); }
  .human { width: 100%; max-width: 360px; }
  .human.shut { margin-bottom: -12px; }
  .broad { max-width: none; }
  .why a { text-decoration: underline; }
  .pw { width: 100%; max-width: 360px; }
  .pw label { display: flex; align-items: center; gap: 10px; padding: 0 16px; height: 50px; }
  .pw input { flex: 1; min-width: 0; height: 100%; border: 0; outline: none; background: transparent; font-size: 17px; }
  .pw p { margin: 0; padding: 0 16px 12px; }
  .lock { color: var(--label2); display: inline-flex; }
  .note { margin: 0; color: var(--red); font-size: 15px; }
  .meter { padding: 16px var(--pad) 18px; }
  .line { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 10px; }
  .bar { height: 8px; border-radius: 4px; background: var(--fill); overflow: hidden; }
  .bar span { display: block; height: 100%; background: linear-gradient(90deg, #ff7a5c, var(--red)); border-radius: 4px; transform-origin: left; transition: transform 0.7s cubic-bezier(0.2, 0.9, 0.2, 1); }
  .line .live { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--green); margin-right: 6px; vertical-align: 1px; animation: pulse 2s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; } }
  .tick { display: inline-block; animation: tick 0.42s cubic-bezier(0.3, 1.8, 0.4, 1); }
  @keyframes tick { from { transform: translateY(-9px) scale(1.25); opacity: 0; } }
  .two { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 12px 16px 16px; }
  .under { margin: 8px 16px 0; }
  .kings { display: flex; gap: 12px; margin: 28px 0 0; }
  @media (min-width: 880px) { .kings:first-child { margin-top: 4px; } }
  /* Gold for luck, blue for speed. */
  .king { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 18px 12px 16px; border-radius: 28px; color: #fff; text-align: center; background: radial-gradient(110% 80% at 15% -10%, #8fe0ff, transparent 60%), linear-gradient(170deg, #3fb0ff, #0a6cf0); box-shadow: 0 10px 26px light-dark(rgba(10, 100, 230, 0.2), rgba(0, 0, 0, 0.4)), inset 0 1px 0 rgba(255, 255, 255, 0.4); }
  .king.luck { background: radial-gradient(110% 80% at 15% -10%, #ffe9a8, transparent 60%), linear-gradient(170deg, #f9b233, #e0790b); box-shadow: 0 10px 26px light-dark(rgba(220, 130, 10, 0.24), rgba(0, 0, 0, 0.4)), inset 0 1px 0 rgba(255, 255, 255, 0.5); }
  .face2 { position: relative; width: 56px; height: 56px; margin-bottom: 8px; border-radius: 50%; box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.9), 0 6px 16px rgba(0, 0, 0, 0.2); }
  .face2 img, .ph { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: flex; align-items: center; justify-content: center; background: rgba(255, 255, 255, 0.3); font-weight: 700; }
  .mark { position: absolute; right: -9px; bottom: -5px; width: 26px; height: 26px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #0a6cf0; background: #fff; box-shadow: 0 2px 6px rgba(0, 0, 0, 0.2); }
  .luck .mark { color: #d0720a; }
  .king.both { background: radial-gradient(90% 120% at 0% -10%, #ffe9a8, transparent 55%), linear-gradient(100deg, #f9b233, #ef8a1a 38%, #2f8df5 72%, #0a6cf0); }
  .pair { display: flex; gap: 18px; }
  /* Grey, and lower than the crowns. */
  .losers { display: flex; gap: 12px; margin: 12px 0 0; }
  .loser { flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; padding: 12px 14px; border-radius: 22px; background: var(--card); }
  .face3 { position: relative; flex: none; width: 42px; height: 42px; }
  .face3 img, .face3 .ph { filter: grayscale(1); }
  .face3 img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; }
  .face3 .ph { background: var(--fill); }
  .face3 .mark { right: -6px; bottom: -3px; width: 20px; height: 20px; color: #fff; background: #8e8e93; box-shadow: 0 0 0 2px var(--card); }
  .lt { min-width: 0; display: flex; flex-direction: column; line-height: 1.3; }
  .lt .title { color: var(--label2); }
  .lt .val { font-size: 15px; }
  .lt .val :global(.drop) { filter: none; }
  .title { font-size: 13px; opacity: 0.92; }
  .name { max-width: 100%; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .val { font-size: 17px; font-weight: 600; }
  .val :global(.drop) { filter: brightness(0) invert(1); }
  .nm { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
  .tag { padding: 1px 7px; border-radius: 8px; font-size: 12px; font-weight: 600; color: #0062cc; background: color-mix(in srgb, #0a84ff 16%, transparent); }
  .tag.bot, .tag.grey { color: var(--label2) !important; background: var(--fill); }
  .nm .tag { margin-left: 6px; }
  .tag.luck { color: #9a5b00; background: color-mix(in srgb, #f5a300 22%, transparent); }
  .tag.fun { color: #c2185b !important; color: light-dark(#c2185b, #ff8ab5) !important; background: color-mix(in srgb, #ff2d78 15%, transparent); }
  @media (prefers-color-scheme: dark) { :global(html:not([data-theme='light'])) .tag { color: #6cb6ff; } :global(html:not([data-theme='light'])) .tag.luck { color: #ffc55c; } }
  :global(html[data-theme='dark']) .tag { color: #6cb6ff; }
  :global(html[data-theme='dark']) .tag.luck { color: #ffc55c; }
  .keep { flex: none; min-height: 30px; padding: 0 11px; border-radius: 15px; background: var(--fill); font-size: 13px; font-weight: 600; color: var(--label2); }
  .keep.sure { color: var(--red); }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  .who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
</style>
