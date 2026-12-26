<script lang="ts">
  // 判定器, for those who play: a place to hand something in (or the page the 判定器 brings along), what everybody sees, and
  // what one has got together so far.
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount, untrack } from 'svelte';
  import { flip } from 'svelte/animate';
  import { fly, slide } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import Icon from '../lib/Icon.svelte';
  import Tile from '../lib/Tile.svelte';
  import Amount from '../lib/Amount.svelte';
  import Menu from '../lib/Menu.svelte';
  import Md from '../lib/Md.svelte';
  import Code from '../lib/Code.svelte';
  import { dur, shake, unfold } from '../lib/motion';
  import Embed from '../lib/Embed.svelte';
  import { api, ApiError, avatar, loginUrl, toCents, unitOf, type Packet } from '../lib/api';
  import { session, refreshMe, theme } from '../lib/state.svelte';
  import { LANGS, type Lang } from '../lib/contest';
  import { said, told, whenName, type Note, type Riddle, type Try } from '../lib/riddle';
  import { framed, said as agreed, yes, type Call } from '../lib/frame';
  import { inPoints } from '../lib/points';
  import { rainOf } from '../lib/cover';

  type News = { view?: Riddle['view']; unclaimed?: string; judged?: number; note?: Note; /** Somebody added to the pool. */ raised?: boolean };
  let { p, news, reload }: { p: Packet; news: News | null; reload: () => void } = $props();
  let r = $state<Riddle | null>(null), bad = $state(false), now = $state(Date.now());
  let answer = $state(''), lang = $state<Lang>('py'), busy = $state(false), msg = $state(''), button = $state<HTMLButtonElement>(), box = $state<HTMLElement>(), frame = $state<HTMLIFrameElement>(), tall = $state(320), plain = $state(false);
  let last = 0;
  const unit = $derived(unitOf(p)), word = $derived(p.points?.unit ?? t('雨额'));
  // ?p= of the link they came by. It is still there after logging in.
  const param = (() => { const x = new URLSearchParams(location.search).get('p'), k = `drip.p.${untrack(() => p.code)}`; try { if (x && /^[A-Za-z0-9_-]{1,64}$/.test(x)) sessionStorage.setItem(k, x); return sessionStorage.getItem(k); } catch { return null; } })();
  const link = $derived(`${location.origin}/r/${p.code}${r?.me?.param ? `?p=${r.me.param}` : ''}`);
  async function load() {
    const n = ++last;
    try { const x = { ...r, ...(await api<Riddle>(`/riddles/${p.code}${r ? '?part=1' : ''}`)) }; if (n === last) { heard(r, x); r = x; bad = false; } } catch { bad = !r; }
  }
  const DARK = matchMedia('(prefers-color-scheme: dark)');
  let night = $state(DARK.matches);
  const dark = $derived(theme.value === 'system' ? night : theme.value === 'dark');

  // ---------- The page in the frame ----------
  const waiting = new Map<string, (v: unknown) => void>();
  /** Its page on a site of its own, if it is not our own. */
  const site = $derived(r?.site && new URL(r.site).origin !== location.origin ? new URL(r.site) : null), may = $derived(site ? `${p.code}.${site.origin}` : '');
  let opened = $state<string[]>([]), allowed = $state(0), ask = $state<((ok: boolean) => void) | null>(null);
  const seen = $derived(!!site && (opened.includes(site.origin) || agreed(`open.${site.origin}`)));
  const okay = $derived(!site || (allowed >= 0 && agreed(may)));
  const openSite = () => { yes(`open.${site!.origin}`); opened = [...opened, site!.origin]; };
  /** May that page know who this is, and hand in for them? Asked once for each 红包. */
  const consent = async () => {
    if (okay) return true;
    if (ask) return false;
    const ok = await new Promise<boolean>((done) => (ask = done)); ask = null;
    if (ok) { yes(may); allowed++; }
    return ok;
  };
  const tell = (m: object) => frame?.contentWindow?.postMessage(m, site ? site.origin : '*');
  const view = (v: Riddle['view'] | undefined) => (v ? $state.snapshot(v) : null);
  const facts = () => ({ id: p.code, title: p.title, url: `${location.origin}/r/${p.code}`, code: true, status: after && !(settled && !ended) ? 'ended' : 'active', endedByCode: false, unit: word, step: p.points ? inPoints(p.points.step, p.points.step) : '0.01', points: p.points ? { name: p.points.name, unit: p.points.unit, host: p.points.host } : null, shares: null, pool: p.total, raised: r!.raised, unclaimed: r!.unclaimed, deadlineAt: p.expiresAt, judged: r!.judged, sender: { name: p.sender.name || p.sender.username, avatar: avatar(p.sender.avatar) },
    // Never what only the sender may see, not even to the sender's own page.
    params: Object.fromEntries(r!.params.filter((x) => x.when === 'now' || (x.when === 'end' && r!.opened)).map((x) => [x.key, $state.snapshot(r!.values[x.key])])) });
  const mineNow = () => { const u = session.me?.user; return !u ? { signedIn: false } : { signedIn: true, name: u.name || u.username, avatar: avatar(u.avatar), allowed: okay, open: !after && !p.tooLow && !p.blocked, ...(after ? { why: settled ? 'already_claimed' : 'ended' } : {}), cooldownUntil: null, claim: r!.me?.paid ? { amount: r!.me.paid, unit: word, payment: r!.me.unpaid ? 'failed' : 'paid' } : null, registered: false, pending: r!.me?.pending ?? null, settled }; };
  const REASON: Record<string, string> = { waiting: 'busy', level: 'not_in_scope', blocked: 'not_in_scope', banned: 'not_in_scope', author: 'not_in_scope', paused: 'paused', already: 'already_claimed', expired: 'ended', broken: 'paused', bad_input: 'invalid_input', login: 'login', too_many: 'not_in_scope' };
  const result = (e: Try) => e.why ? { judged: false, reason: e.why === 'judge' ? 'judge_failed' : e.why === 'broke' ? 'try_later' : 'error', message: said(e) } : { judged: true, claimed: !!e.amount, ...(e.amount ? { amount: e.amount, unit: word } : {}), ...(e.say ? { reply: e.say } : {}), added: e.added ?? '0.00', pending: e.settled ? '0.00' : e.pending ?? '0.00', settled: e.settled };
  async function answerTo(c: Call) {
    const a = String(c.args[0] ?? '');
    if (c.call === 'start') { const u = session.me?.user; tell({ on: 'start', value: { hongbao: facts(), viewer: u ? { signedIn: true, name: u.name || u.username, avatar: avatar(u.avatar) } : { signedIn: false }, theme: dark ? 'dark' : 'light', view: view(r!.view), me: mineNow(), myView: view(r!.me?.view), param } }); return; }
    let value: unknown = null;
    if (c.call === 'submit' && !(await consent())) value = { judged: false, reason: 'denied' };
    else if (c.call === 'submit') { const no = await hand(a); value = typeof no === 'string' ? { judged: false, reason: REASON[no] ?? 'error', message: msg } : await new Promise((ok) => waiting.set(no.id, ok)); }
    else if (c.call === 'fill') { answer = a; plain = true; value = { filled: true }; }
    else if (c.call === 'mine') value = session.me?.user ? { total: r!.mine.length, items: r!.mine.map((e) => ({ id: e.id, input: e.answer, at: e.at, reply: e.say, added: e.added, amount: e.amount })), next: null } : null;
    else if (c.call === 'login') { value = session.me?.user ? { signedIn: true } : { signedIn: false, opened: true }; if (!session.me?.user) msg = ERR.login; }
    else if (c.call === 'share') { await share(typeof c.args[0] === 'string' ? c.args[0] : ''); value = { shared: true }; }
    else if (c.call === 'identity') {
      if (!site) value = { identified: false, reason: 'unavailable', message: '只有放在自己网站上的页面能认人' };
      else if (!session.me?.user) { msg = ERR.login; value = { identified: false, reason: 'login' }; }
      else if (!(await consent())) value = { identified: false, reason: 'denied' };
      else try { value = { identified: true, ...(await api<object>(`/riddles/${p.code}/identity`, { body: c.args[0] ? { nonce: c.args[0] } : {} })) }; } catch { value = { identified: false, reason: 'error' }; }
    }
    tell({ hb: c.hb, value });
  }
  $effect(() => { if (r) { const f = facts(); untrack(() => tell({ on: 'hongbao', value: f })); } });
  $effect(() => { if (r) { const f = mineNow(); untrack(() => tell({ on: 'me', value: f })); } });
  $effect(() => { const v = view(r?.view); untrack(() => { if (r) tell({ on: 'view', value: v }); }); });
  $effect(() => { const v = view(r?.me?.view); untrack(() => { if (r) tell({ on: 'myView', value: v }); }); });

  /** What was judged meanwhile, somebody's or one's own. */
  $effect(() => {
    const n = news; if (!n) return;
    untrack(() => {
      if (!r) return;
      if (n.raised) { reload(); load(); return; }
      if (n.view !== undefined) r.view = n.view;
      if (n.unclaimed !== undefined) r.unclaimed = n.unclaimed;
      if (n.judged !== undefined) r.judged = Math.max(r.judged, n.judged);
      if (n.note && !r.notes.some((x) => x.n === n.note!.n)) { r.notes = [n.note, ...r.notes].slice(0, 20); tell({ on: 'announce', value: { n: n.note.n, at: n.note.at, user: { name: n.note.username, avatar: avatar(n.note.avatar) }, text: n.note.text } }); }
    });
  });
  /** One of mine has been looked at. */
  function heard(was: Riddle | null, x: Riddle) {
    for (const e of x.mine) if (e.state === 'done' && waiting.has(e.id)) { waiting.get(e.id)!(result(e)); waiting.delete(e.id); }
    const e = x.mine[0], b = was?.mine.find((y) => y.id === e?.id);
    if (!e || e.state !== 'done' || !b || b.state === 'done') return;
    if (e.amount || e.settled) { answer = ''; reload(); refreshMe(); } else if (Number(e.added) > 0) answer = ''; else shake(box);
  }
  load();
  const pending = $derived(r?.mine[0] ? r.mine[0].state !== 'done' : false), ended = $derived(p.over || now >= +new Date(p.expiresAt)), settled = $derived(!!r?.me?.settled), after = $derived(settled || ended);
  $effect(() => { if (p.over) untrack(load); });
  // Somebody waits for an answer that takes a fifth of a second: ask often at first.
  $effect(() => {
    if (!pending) return;
    let n = 0, h: ReturnType<typeof setTimeout>;
    const next = () => { h = setTimeout(async () => { if (document.visibilityState === 'visible') await untrack(load); n++; next(); }, n < 12 ? 250 : n < 40 ? 1000 : 4000); };
    next();
    return () => clearTimeout(h);
  });
  onMount(() => {
    const h = setInterval(() => (now = Date.now()), 1000), turn = () => (night = DARK.matches);
    const hear = (e: MessageEvent) => {
      if (!frame || !r || e.source !== frame.contentWindow || (site && e.origin !== site.origin) || !e.data || typeof e.data !== 'object') return;
      if (Number.isFinite(e.data.height)) tall = Math.min(2400, Math.max(120, e.data.height));
      if (typeof e.data.call === 'string' && Array.isArray(e.data.args)) answerTo(e.data);
    };
    addEventListener('message', hear); DARK.addEventListener('change', turn);
    return () => { clearInterval(h); removeEventListener('message', hear); DARK.removeEventListener('change', turn); };
  });
  const left = $derived.by(() => {
    const s = Math.max(0, Math.ceil((+new Date(p.expiresAt) - now) / 1000)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d ? t('{0} 天 {1} 小时', d, h) : h ? t('{0} 小时 {1} 分', h, m) : t('{0} 分 {1} 秒', m, s % 60);
  });
  const ERR: Record<string, string> = { waiting: t('上一次还没判完，等它出来再交'), too_many: t('最多交 500 次，你交满了'), expired: t('已经结束了'), level: t('你的信任等级不够。刚升级的话，重新登录一次'), blocked: t('发的人不让你参加'), banned: t('你的号被站长封了'), already: t('你已经结算过了'), author: t('判定器是你写的，不能领别人用它发的'), broken: t('判定器连着出错，先停了'), bad_input: t('最多 200 个字，不能是空的'), paused: t('发的人那边付不出来了，先停了'), login: t('先登录') };
  /** The one handed in, or why not. */
  async function hand(text = answer): Promise<{ id: string } | string> {
    if (after) return settled ? 'already' : 'expired';
    if (busy || pending) return 'waiting';
    if (!text.trim()) return 'bad_input';
    if (!session.me?.user) { msg = ERR.login; return 'login'; }
    busy = true; msg = '';
    try { const x = await api<{ id: string }>(`/riddles/${p.code}/tries`, { body: { answer: text, ...(param ? { param } : {}), ...(r!.takes === 'code' ? { lang } : {}) } }); await load(); return x; }
    catch (e) { const c = e instanceof ApiError ? e.code : ''; msg = ERR[c] ?? t('没交上去，再试一次'); shake(button); return c || 'error'; }
    finally { busy = false; }
  }
  let copied = $state(false), sure = $state(false), ending = $state(''), show = $state('');
  // 加注. One number for one wish: sent again after a lost answer it counts once.
  let more = $state(''), raising = $state(false), raiseMsg = $state(''), raiseSure = $state(false), wish = { form: '', id: '' }, raiseBox = $state<HTMLElement>();
  const RAISE: Record<string, string> = { balance: t('雨额不够'), held: t('有一部分雨额因为争议冻结了，不够付'), frozen: t('有争议没还清，先不能加'), expired: t('已经结束了'), closed: t('发的人没打开加注'), many: t('加满了：每人最多 10 次，一个红包最多 100 次'), most: t('奖池太大了，加不进去'), banned: t('你的号被站长封了'), blocked: t('发的人不让你参加') };
  async function addMore() {
    const n = toCents(more); raiseMsg = '';
    if (!(n >= 100)) { raiseMsg = t('至少加 1'); shake(raiseBox); return; }
    if (!raiseSure) { raiseSure = true; setTimeout(() => (raiseSure = false), 4000); return; }
    raiseSure = false; raising = true;
    if (wish.form !== more) wish = { form: more, id: crypto.randomUUID() };
    try { await api(`/riddles/${p.code}/raise`, { body: { amount: (n / 100).toFixed(2), requestId: wish.id } }); wish = { form: '', id: '' }; more = ''; reload(); refreshMe(); await load(); raiseMsg = t('加进去了'); }
    catch (e) { raiseMsg = (e instanceof ApiError && RAISE[e.code]) || t('没成功，再试一次'); shake(raiseBox); } finally { raising = false; }
  }
  // 三方积分 won without an account there.
  let collecting = $state(false), collected = $state('');
  async function collect() {
    collecting = true; collected = '';
    try { const x = await api<{ pay: string | null; note: string | null }>(`/packets/${p.code}/collect`, { body: {} }); collected = x.pay === 'done' ? t('到账了') : x.note === '收款人不存在' ? t('{0} 还是找不到你的账户', p.points!.host) : t('还没付出去，会自动再试'); await load(); } catch { collected = t('没连上，再试一次'); } finally { collecting = false; }
  }
  async function share(text = '') {
    const url = link;
    try { if (navigator.share) await navigator.share({ title: p.title, ...(text ? { text } : {}), url }); else { await navigator.clipboard.writeText(text ? `${text}\n${url}` : url); copied = true; setTimeout(() => (copied = false), 1600); } } catch {}
  }
  async function end() {
    if (!sure) { sure = true; setTimeout(() => (sure = false), 4000); return; }
    sure = false;
    try { await api(`/packets/${p.code}/close`, { body: {} }); refreshMe(); reload(); load(); } catch (e) { ending = e instanceof ApiError && e.code === 'entered' ? t('有人刚交，等判完再点') : t('没成功，再试一次'); }
  }
  const time = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
</script>

<main class="page split">
  <div class="cols"><div class="col">
    <section class="card" data-cover={p.cover} style="view-transition-name: packet" style:--rain={rainOf(p.cover)}><i class="flap"></i>
      <span class="who">{#if avatar(p.sender.avatar, 64)}<img src={avatar(p.sender.avatar, 64)} alt="" width="28" height="28" />{/if}{t('{0} 的判定器红包', p.sender.username)}</span>
      <h1 class="copy">{p.title}</h1>
      <div class="pot"><Amount value={ended ? p.total : r?.unclaimed ?? p.total} size={40} {unit} tween /><span class="grow"></span><span class="end"><span>{ended ? t('结束了') : t('一共 {0}', p.total)}</span>{#if !ended}<b class="num">{left}</b>{/if}</span></div>
      {#if r?.view?.summary}<p class="copy">{r.view.summary}</p>{:else if p.minLevel}<p>{t('{0} 级以上', p.minLevel)}</p>{/if}
    </section>
    {#if r?.me && (r.me.settled || Number(r.me.pending) > 0 || r.me.view?.summary)}<div class="won pane" in:fly={{ y: 16, duration: dur(460), easing: backOut }}>
      {#if r.me.settled}<span class="footnote">{r.me.paid ? t('你拿到了') : t('结算了，这次没拿到')}</span>{#if r.me.paid}<Amount value={r.me.paid} size={44} {unit} />{/if}
        {#if r.me.paid && p.points}{#if r.me.unpaid === '收款人不存在'}<span class="footnote">{t('你在 {0} 还没有账户。去那边登录一次，再点下面', p.points.host)}</span><button class="small" disabled={collecting} onclick={collect}>{collecting ? t('在发…') : t('再发一次')}</button>{:else}<span class="footnote">{r.me.unpaid ? t('还没付出去，会自动再试') : t('直接进你在 {0} 的账户', p.points.host)}</span>{/if}{#if collected}<span class="footnote" role="status">{collected}</span>{/if}{/if}
      {:else if Number(r.me.pending) > 0}<span class="footnote">{t('攒着的，结算才到账')}</span><Amount value={r.me.pending!} size={40} {unit} tween />{/if}
      {#if r.me.view?.summary}<span class="subhead copy">{r.me.view.summary}</span>{/if}</div>{/if}
    {#if r}
      {#if r.note}<h2 class="section-head">{t('怎么玩')}</h2><div class="group text"><Md text={r.note} /></div>{/if}
    {:else if bad}<p class="footnote under" role="status">{t('没连上，刷新再试')}</p>
    {:else}<div class="bone" style="height: 220px; margin-top: 20px" aria-busy="true"></div>{/if}
  </div><div class="col">
    {#if r}
      {#if site && !plain}
        {#if !seen}<div class="group ask"><b>{t('这个判定器有自己的页面')}</b><span class="footnote">{t('页面在 {0}，是 {1} 的，不是 Drip 的。打开后那边能看到你的 IP。', site.host, r.referee.author)}</span>
          <div class="two"><button class="btn soft" onclick={() => (plain = true)}>{t('用普通输入框')}</button><button class="btn btn-send" onclick={openSite}>{t('打开')}</button></div></div>
        {:else}
          {#if ask}<div class="group ask" transition:slide={unfold()}><b>{t('让 {0} 替你交答案，并知道你是谁？', site.host)}</b><span class="footnote">{t('它会拿到你的用户名、昵称、头像和信任等级。拿不到你的雨额，也动不了钱。')}</span>
            <div class="two"><button class="btn soft" onclick={() => ask?.(false)}>{t('不允许')}</button><button class="btn btn-send" onclick={() => ask?.(true)}>{t('允许')}</button></div></div>{/if}
          <div class="group sheet"><iframe bind:this={frame} title={t('{0} 写的页面', r.referee.author)} sandbox="allow-scripts allow-same-origin allow-forms allow-popups" referrerpolicy="origin" src={site.href} style="height: {tall}px; color-scheme: {dark ? 'dark' : 'light'}"></iframe></div>
          <p class="footnote under">{t('框里是 {0} 的页面，不是 Drip 的，别在里面输密码。', site.host)} <a class="link" href={site.href} target="_blank" rel="noopener noreferrer">{t('单独打开')}</a>{#if !after} · <button class="link" onclick={() => (plain = true)}>{t('用普通输入框')}</button>{/if}</p>{/if}
      {:else if r.page && !plain}
        <div class="group sheet"><iframe bind:this={frame} title={t('{0} 写的页面', r.referee.author)} sandbox="allow-scripts" srcdoc={framed(r.page, dark)} style="height: {tall}px; color-scheme: {dark ? 'dark' : 'light'}"></iframe></div>
        <p class="footnote under">{t('框里是 {0} 写的页面，别在里面输密码。', r.referee.author)}{#if !after} <button class="link" onclick={() => (plain = true)}>{t('用普通输入框')}</button>{/if}</p>
      {:else if !after}
        <div class="group edit" bind:this={box}>
          {#if r.takes === 'code'}
            <div class="row bar"><span class="grow">{r.prompt ?? t('写代码')}</span><Menu label={t('语言')} bind:value={lang} options={LANGS} /></div>
            <Code bind:value={answer} max={65536} rows={9} ontoobig={() => (msg = t('代码最多 64 KB'))} label={t('你的代码')} placeholder={t('没有输入，直接打印')} />
          {:else}<textarea rows="2" bind:value={answer} maxlength="200" aria-label={t('你的答案')} placeholder={r.prompt ?? t('写在这里')} onkeydown={(e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); hand(); } }}></textarea>{/if}
          <div class="row bar"><span class="footnote grow">{r.paused ? ERR.paused : r.broken ? ERR.broken : r.judge ? '' : t('判题机不在线，交了要等它回来')}</span>
            {#if !session.me?.user}{#if !session.loading}<a class="btn btn-send" href={loginUrl()}>{t('登录后交')}</a>{/if}
            {:else}<button class="btn btn-send" bind:this={button} disabled={busy || pending || !answer.trim() || p.tooLow || p.blocked || r.broken || r.paused} onclick={() => hand()}>{pending ? t('在判了') : t('交上去')}</button>{/if}</div>
        </div>{/if}
      {#if msg || (!after && (p.tooLow || p.blocked || p.isSender))}<p class={['footnote under', { bad: msg }]} role="status">{msg || (p.tooLow ? ERR.level : p.blocked ? ERR.blocked : t('你发的，自己玩也算数，但是不给钱。'))}</p>{/if}
      {#if r.notes.length}<h2 class="section-head">{t('动态')}</h2><div class="group">{#each r.notes.slice(0, 8) as x (x.n)}<div class="row" animate:flip={{ duration: dur(360) }} in:fly={{ y: -16, duration: dur(420), easing: backOut }}>{#if avatar(x.avatar, 64)}<img class="av" src={avatar(x.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}<span class="grow"><span class="copy say"><b>{x.username}</b> {x.text}</span></span><span class="footnote">{time(x.at)}</span></div>{/each}</div>{/if}
      {#if r.mine.length}
        <h2 class="section-head">{t('我交的')}</h2>
        <div class="group">
          {#each r.mine.slice(0, 8) as e (e.id)}
            <div class="row mine" animate:flip={{ duration: dur(360) }} in:fly={{ y: -16, duration: dur(420), easing: backOut }}>
              <span class={['dot', e.state !== 'done' ? 'run' : e.why ? 'no' : Number(e.added) > 0 || e.amount ? 'yes' : 'ok']}>{#if e.state === 'done'}<Icon icon={e.why ? 'xmark' : Number(e.added) > 0 || e.amount ? 'check' : 'minus'} size={12} />{/if}</span>
              <span class="grow"><span class="copy say">{e.state === 'queued' ? (e.ahead ? t('排队，前面还有 {0} 个', e.ahead) : t('排队')) : e.state === 'running' ? t('在判') : said(e)}</span><span class="footnote one">{e.answer.split('\n')[0]} · {time(e.at)}</span></span>
              {#if Number(e.added)}<span class={{ plus: Number(e.added) > 0 }}><Amount value={Number(e.added) > 0 ? `+${e.added}` : e.added!} {unit} /></span>{/if}
            </div>
          {/each}
        </div>
      {/if}
      <h2 class="section-head">{t('谁拿到了')}{#if r.people}<span class="footnote aside">{t('{0} 人玩过，判了 {1} 次', r.people, r.judged)}</span>{/if}</h2>
      {#if p.takers.length}<div class="group">{#each p.takers as k (k.username)}<div class="row" in:fly={{ y: -16, duration: dur(420), easing: backOut }}>{#if avatar(k.avatar, 64)}<img class="av" src={avatar(k.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}<span class="grow"><b class="one">{k.username}</b><span class="footnote">{time(k.at)}</span></span><Amount value={k.amount} {unit} /></div>{/each}</div>
      {:else}<div class="group none"><span class="subhead">{ended ? t('没有人拿到') : t('还没有人拿到')}</span></div>{/if}
      {#if r.raise && (r.raise.on || r.raises.length)}<h2 class="section-head">{t('加注')}{#if r.raises.length}<span class="footnote aside">{t('一共加了 {0}', r.raised)}</span>{/if}</h2>
        <div class="group" bind:this={raiseBox}>
          {#if r.raise.on && !ended && session.me?.user}<div class="row"><Tile icon="plus" tint="#ff9500" /><input class="box" bind:value={more} inputmode="decimal" placeholder={t('加多少')} aria-label={t('加多少')} onkeydown={(e) => { if (e.key === 'Enter') addMore(); }} /><button class={['small', { sure: raiseSure }]} disabled={raising || !more.trim()} onclick={addMore}>{raising ? t('在加…') : raiseSure ? t('再点一次就扣') : t('加进奖池')}</button></div>{/if}
          {#each r.raises.slice(0, 5) as x (x.n)}<div class="row" in:fly={{ y: -16, duration: dur(420), easing: backOut }}>{#if avatar(x.avatar, 64)}<img class="av" src={avatar(x.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}<span class="grow"><b class="one">{x.username}</b><span class="footnote">{time(x.at)}</span></span><Amount value={x.amount} /></div>{/each}
        </div>
        <p class={['footnote under', { bad: raiseMsg && raiseMsg !== t('加进去了') }]} role="status">{raiseMsg || t('加注是送的，不能撤回，也不会让你更容易赢。没发完的归发红包的人。')}</p>{/if}
      {#if r.params.length}<h2 class="section-head">{t('变量')}</h2>
        <div class="group">{#each r.params as x (x.key)}<div class="row"><span class="k">{x.label}{#if x.when !== 'now'}<span class={['when', x.when]}>{whenName(x.when)}</span>{/if}</span><span class={['v copy', { hid: !(x.key in r.values) }]}>{x.key in r.values ? told(x, r.values[x.key], p.points?.step ?? 1) : t('结束后展示')}</span></div>{/each}</div>
        {#if p.isSender && r.params.some((x) => x.when !== 'now') && !r.opened}<p class="footnote under">{t('带标记的现在只有你看得到。')}</p>{/if}{/if}
      <h2 class="section-head">{t('怎么判的')}</h2>
      <div class="group">
        <svelte:element this={r.referee.id ? 'a' : 'div'} class="row" href={r.referee.id ? `/judges/${r.referee.id}` : undefined}><Tile icon="terminal" tint="#5e5ce6" /><span class="grow">{r.referee.name}<span class="footnote">{r.referee.author}{t(' · 第 {0} 版', r.referee.n)}</span></span></svelte:element>
        {#if r.source !== null}<button class="row" aria-expanded={show === 'code'} onclick={() => (show = show === 'code' ? '' : 'code')}><Tile icon="terminal" tint="#8e8e93" /><span class="grow">{t('判定的代码')}</span><Icon icon={show === 'code' ? 'up' : 'down'} size={14} /></button>
          {#if show === 'code'}<div class="more" transition:slide={unfold()}><pre class="code copy">{r.source}</pre></div>{/if}{/if}
        <button class="row" aria-expanded={show === 'seal'} onclick={() => (show = show === 'seal' ? '' : 'seal')}><Tile icon="lock" tint="#30b0c7" /><span class="grow">{t('封存值')}<span class="footnote">{r.opened ? t('公开了，能核对') : t('结束后能核对答案和随机数没换过')}</span></span><Icon icon={show === 'seal' ? 'up' : 'down'} size={14} /></button>
        {#if show === 'seal'}<div class="more seals" transition:slide={unfold()}>
          {#if r.seal}<span class="footnote">{t('结束后展示的变量')}</span><code class="code copy whole">{r.seal}</code>{#if r.opened}<span class="footnote">{t('盐')}</span><code class="code copy whole">{r.opened.salt}</code>{/if}{/if}
          <span class="footnote">{t('随机种子')}</span><code class="code copy whole">{r.seedSeal}</code>{#if r.opened}<span class="footnote">{t('种子')}</span><code class="code copy whole">{r.opened.seed}</code><span class="footnote">{t('红包编号')}</span><code class="code copy whole">{r.id}</code>{/if}
          <span class="footnote">{t('变量：SHA-256（按键排序的 JSON、换行、盐）。种子：SHA-256（hb.lafi.sh/judge/v1、红包编号、种子，各占一行）。')}</span></div>{/if}
      </div>
      <p class="footnote under">{r.source === null ? t('代码没有公开，结束以后能看。') : ''}{t('谁拿多少由写判定器的人的代码说了算，Drip 没审过。')}</p>
      {#if r.network}<p class="footnote under">{t('判定时会问别的网站：{0}。你交的内容和用户名可能会发过去。', r.network.map((x: any) => (typeof x === 'string' ? new URL(x).host : x.url ? new URL(x.url).host : x.param)).join(t('、')))}</p>{/if}
      <div class="group"><button class="row" onclick={() => share()}><Tile icon={copied ? 'check' : 'share'} tint={copied ? '#34c759' : '#007aff'} /><span class="grow">{copied ? t('链接已复制') : t('分享链接')}{#if r.me?.param}<span class="footnote">{t('带着你的记号，别人从这里进来算你拉的')}</span>{/if}</span></button>
        <Embed code={p.code} title={p.title} />
        {#if p.isSender && !ended}<button class="row" onclick={end}><Tile icon="back" tint="#ff3b30" /><span class={['grow', { red: sure }]}>{sure ? t('再点一次。大家攒着的先发给他们，剩下的退你') : t('提前结束')}</span></button>{/if}</div>
      {#if ending}<p class="footnote under" role="status">{ending}</p>{/if}
      {#if r.wrong}<h2 class="section-head">{t('代码最近一次出错')}</h2><div class="group more top"><pre class="code copy">{r.wrong}</pre></div><p class="footnote under">{t('只有你看得到。')}</p>{/if}
    {/if}
  </div></div>
</main>

<style>
  /* One flat colour: it is a card, not an envelope with a flap. */
  .card { position: relative; z-index: 0; overflow: hidden; padding: 20px 22px 18px; border-radius: 28px; color: #fff; background: var(--e2); box-shadow: 0 16px 40px light-dark(rgba(20, 30, 50, 0.22), rgba(0, 0, 0, 0.4)); }
  .flap { position: absolute; inset: 0; z-index: -1; }
  .who { display: flex; align-items: center; gap: 8px; font-size: 15px; opacity: 0.92; } .who img { border-radius: 50%; }
  h1 { margin: 10px 0 12px; font-size: 28px; line-height: 1.2; font-weight: 700; overflow-wrap: anywhere; }
  .pot { display: flex; align-items: flex-end; gap: 12px; } .card :global(.drop) { filter: brightness(0) invert(1); }
  .end { display: flex; flex-direction: column; align-items: flex-end; font-size: 13px; } .end b { font-size: 20px; }
  .card p { margin: 10px 0 0; font-size: 15px; opacity: 0.95; }
  .won { display: flex; flex-direction: column; align-items: center; gap: 2px; margin-top: 16px; padding: 18px 16px; border-radius: var(--r-card); text-align: center; }
  .text { padding: 16px; }
  .edit, .sheet { margin-top: 0; } @media (max-width: 879px) { .edit, .sheet { margin-top: 20px; } }
  textarea { display: block; width: 100%; padding: 16px; border: 0; outline: none; background: transparent; color: var(--label); font: inherit; font-size: 20px; line-height: 1.4; resize: none; }
  iframe { display: block; width: 100%; border: 0; background: transparent; transition: height 0.35s ease; }
  .link { color: var(--blue); min-height: 32px; }
  .ask { display: flex; flex-direction: column; gap: 8px; padding: 16px; margin: 20px 0 12px; } .two { display: flex; gap: 10px; margin-top: 6px; } .two .btn { flex: 1; margin: 0; } .soft { background: var(--fill); }
  .box { flex: 1; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; } .small { min-height: 36px; padding: 0 16px; border-radius: 18px; background: var(--fill); font-size: 15px; font-weight: 600; } .small.sure { color: #fff; background: var(--red); }
  .bar { min-height: 56px; } .edit .btn { width: auto; margin: 0; min-height: 38px; height: 38px; padding: 0 20px; font-size: 15px; }
  .btn-send { color: #fff; background: #e0453a; } .btn-send[disabled] { opacity: 1; color: var(--label3); background: var(--fill); }
  pre { margin: 6px 0 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 420px; overflow: auto; }
  .more { padding: 0 16px 14px; } .top { padding-top: 10px; } .seals { display: flex; flex-direction: column; gap: 3px; } .seals code { margin-bottom: 8px; font-size: 13px; overflow-wrap: anywhere; }
  .k { flex: 1 1 auto; min-width: 38%; } .v { flex: 0 1 auto; max-width: 62%; text-align: right; white-space: pre-wrap; overflow-wrap: anywhere; font-weight: 600; } .hid { font-weight: 400; color: var(--label3); }
  .when { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 10px; font-size: 12px; font-weight: 600; color: var(--label2); background: var(--fill); } .never { color: #fff; background: light-dark(#5b6470, #6d7a8c); }
  .under { margin: 8px 16px 20px; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .say { overflow-wrap: anywhere; } .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .red, .bad { color: var(--red); } .aside { margin-left: 8px; } .plus { color: light-dark(#1f8a3b, #30d158); }
  .dot { flex: none; width: 26px; height: 26px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: #fff; }
  .yes { background: #34c759; } .no { background: #ff3b30; } .ok { background: #8e8e93; } .run { border: 3px solid var(--fill); border-top-color: var(--blue); animation: turn 0.9s linear infinite; } @keyframes turn { to { rotate: 1turn; } }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  .none { padding: 26px 16px; text-align: center; color: var(--label2); }
</style>
