<script lang="ts">
  // 比代码, for those who take part: what to write, a place to write it, how it did, and who leads.
  import { t, locale } from '../lib/i18n.svelte';
  import { onMount, untrack } from 'svelte';
  import { flip } from 'svelte/animate';
  import { fly, slide } from 'svelte/transition';
  import { backOut } from 'svelte/easing';
  import Icon from '../lib/Icon.svelte';
  import Tile from '../lib/Tile.svelte';
  import Embed from '../lib/Embed.svelte';
  import Raise from '../lib/Raise.svelte';
  import PageRow from '../lib/PageRow.svelte';
  import { attach, factsOf } from '../lib/page.svelte';
  import Amount from '../lib/Amount.svelte';
  import Menu from '../lib/Menu.svelte';
  import Md from '../lib/Md.svelte';
  import Code from '../lib/Code.svelte';
  import { dur, shake, unfold } from '../lib/motion';
  import { api, ApiError, avatar, loginUrl, type Packet } from '../lib/api';
  import { session, refreshMe, theme } from '../lib/state.svelte';
  import { bytesOf, langName, LANGS, points, why, type Contest, type Lang, type Place } from '../lib/contest';

  let { p, pushed, reload }: { p: Packet; /** The ranking, whenever it has changed. */ pushed: object | null; reload: () => void } = $props();
  let c = $state<Contest | null>(null);
  let bad = $state(false);
  let now = $state(Date.now());
  // svelte-ignore state_referenced_locally — one packet for the life of this page
  const KEY = `drip.code.${p.code}`;
  const draft = (() => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as { lang: Lang; source: string } | null; } catch { return null; } })();
  let lang = $state<Lang>(draft?.lang ?? 'cpp');
  let source = $state(draft?.source ?? '');
  $effect(() => { const s = JSON.stringify({ lang, source }); const h = setTimeout(() => { try { source ? localStorage.setItem(KEY, s) : localStorage.removeItem(KEY); } catch {} }, 400); return () => clearTimeout(h); });

  let last = 0;
  async function load() {
    const n = ++last;
    try { const r = { ...c, ...(await api<Contest>(`/contests/${p.code}${c ? '?part=1' : ''}`)) }; if (n !== last) return; const paid = r.settled && c && !c.settled; c = r; bad = false; if (paid) { reload(); refreshMe(); } } catch { bad = !c; }
  }
  // load() looks at `c` and then sets it: tracked, it would call itself for ever.
  load();
  // It comes to everybody by itself. Only somebody whose own entry is being judged has to ask how it did.
  $effect(() => {
    const x = pushed as Partial<Contest> | null;
    if (!x) return;
    untrack(() => { if (!c || pending || (x.settled && !c.settled)) load(); else c = { ...c, ...x }; });
  });
  const ended = $derived(p.over || now >= +new Date(p.expiresAt));
  const pending = $derived(c?.mine.some((e) => e.state !== 'done') ?? false);
  onMount(() => {
    const a = setInterval(() => (now = Date.now()), 1000);
    // The room calls when something happens. This is for a call that got lost, and for the place in the queue.
    const b = setInterval(() => { if (document.visibilityState === 'visible' && (pending || (ended && !c?.settled))) load(); }, 6000);
    return () => { clearInterval(a); clearInterval(b); };
  });
  let sawEnd = false;
  $effect(() => { if (ended && !sawEnd) { sawEnd = true; setTimeout(load, 500 + Math.random() * 1500); } });

  const left = $derived.by(() => {
    const s = Math.max(0, Math.ceil((+new Date(p.expiresAt) - now) / 1000)), d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d ? t('{0} 天 {1} 小时', d, h) : h ? t('{0} 小时 {1} 分', h, m) : t('{0} 分 {1} 秒', m, s % 60);
  });
  const early = $derived(+new Date(p.openAt) > now);
  const me = $derived(session.me?.user?.username);
  const own = $derived(c?.board.find((r) => r.username === me));

  let busy = $state(false), msg = $state('');
  let button = $state<HTMLButtonElement>();
  const ERR: Record<string, string> = { waiting: t('上一份还没判完，等它出来再交'), too_many: t('一场最多交 50 份，你交满了'), expired: t('已经截止了'), not_open: t('还没开始'), level: t('你的信任等级不够。刚升级的话，重新登录一次'), blocked: t('发的人不让你参加'), banned: t('你的号被站长封了'), bad_input: t('代码是空的，或者超过 64 KB'), login: t('要先登录') };
  async function submit() {
    if (busy || !source.trim()) return;
    busy = true; msg = '';
    try { await api(`/contests/${p.code}/entries`, { body: { lang, source } }); await load(); }
    catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || t('没交上去，再试一次'); shake(button); }
    finally { busy = false; }
  }

  let shown = $state(''), code = $state<Record<string, string>>({});
  async function peek(id: string) {
    if (shown === id) { shown = ''; return; }
    if (code[id] === undefined) try { code[id] = (await api<{ source: string }>(`/contests/${p.code}/entries/${id}`)).source; } catch { return; }
    shown = id;
  }
  const back = async (id: string, l: Lang) => { try { source = (await api<{ source: string }>(`/contests/${p.code}/entries/${id}`)).source; lang = l; } catch { msg = t('这份代码没留下来'); } };

  let copied = $state(false);
  async function share(text = '') {
    const url = `${location.origin}/r/${p.code}`;
    try { if (navigator.share) await navigator.share({ title: p.title, ...(text ? { text } : {}), url }); else { await navigator.clipboard.writeText(text ? `${text}\n${url}` : url); copied = true; setTimeout(() => (copied = false), 1600); } } catch {}
  }
  let sure = $state(false), ending = $state('');
  async function end() {
    if (!sure) { sure = true; setTimeout(() => (sure = false), 4000); return; }
    sure = false;
    try { await api(`/packets/${p.code}/close`, { body: {} }); refreshMe(); reload(); load(); } catch (e) { ending = e instanceof ApiError && e.code === 'entered' ? t('有人交过了，得等到截止') : t('没成功，再试一次'); }
  }
  attach({
    packet: () => p, share, dark: () => (theme.value === 'system' ? matchMedia('(prefers-color-scheme: dark)').matches : theme.value === 'dark'),
    facts: () => factsOf(p, { shares: null, status: ended ? 'ended' : early ? 'draft' : 'active', judged: null }), me: () => ({ open: !ended && !early && !p.tooLow && !p.blocked, ...(ended ? { why: 'ended' } : early ? { why: 'not_open' } : p.tooLow || p.blocked ? { why: 'not_in_scope' } : {}), claim: p.mine ? { amount: p.mine, unit: t('雨额'), payment: 'paid' } : null }),
    fill(a) { if (ended) return { filled: false, reason: 'ended' }; if (bytesOf(a) > 65536) return { filled: false, reason: 'invalid_input', message: t('代码最多 64 KB') }; source = a; return { filled: true }; },
  });
  const time = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
  const canSee = (r: Place) => !!c?.settled || r.username === me;
</script>

<main class="page split">
  <div class="cols"><div class="col">
    <section class="card" style="view-transition-name: packet">
      <span class="who">{#if avatar(p.sender.avatar, 64)}<img src={avatar(p.sender.avatar, 64)} alt="" width="28" height="28" />{/if}{t('{0} 的比赛', p.sender.username)}</span>
      <h1 class="copy">{p.title}</h1>
      <div class="pot"><Amount value={p.total} size={40} /><span class="grow"></span>
        <span class="end"><span>{c?.settled || p.over ? t('结束了') : ended ? t('截止了，在判最后几份') : t('离截止还有')}</span>{#if !ended}<b class="num">{left}</b>{/if}</span></div>
      <p>{c ? (c.score === 'first' ? t('先全过的赢，之前每错一次多算 20 分钟') : c.score === 'short' ? t('全部用例都过的人里，代码最短的赢') : t('全部用例都过的人里，跑的指令最少的赢')) : ''}{p.minLevel ? t(' · {0} 级以上', p.minLevel) : ''}</p>
      {#if c}<ol class="prizes" aria-label={t('奖金')}>{#each c.prizes.slice(0, 6) as x, i}<li><span>{i + 1}</span>{x}</li>{/each}{#if c.prizes.length > 6}<li class="rest">{t('共 {0} 名', c.prizes.length)}</li>{/if}</ol>{/if}
    </section>

    {#if c}
      <h2 class="section-head">{t('题目')}</h2>
      <div class="group text"><Md text={c.statement} /></div>
      {#each c.samples as s, i}
        <h2 class="section-head">{c.samples.length > 1 ? t('例子 {0}', i + 1) : t('例子')}</h2>
        <div class="group io"><div><span class="footnote">{t('输入')}</span><pre class="code copy">{s.in || t('（空）')}</pre></div><div><span class="footnote">{t('输出')}</span><pre class="code copy">{s.out}</pre></div>
          {#if s.cut}<p class="whole footnote"><span class="grow">{t('太长了，这里只有开头')}</span>{#each ['in', 'out'] as x}<a class="small" href={`/api/contests/${p.code}/samples/${s.n}/${x}`} download={`${s.n}.${x}`}>{t('下载 {0}', `${s.n}.${x}`)}</a>{/each}</p>{/if}</div>
      {/each}
      <p class="footnote under">{t('一共 {0} 个用例，{1} 个不公开。程序从标准输入读，往标准输出写。', c.tests, c.tests - c.samples.length)}{c.native ? ` ${t('每个限 {0} 秒，JavaScript 是 2 倍，Python 是 5 倍；内存 256 MB。', (c.limitMs ?? 2000) / 1000)}` : ''}</p>
      <div class="group"><button class="row" onclick={() => share()}><Tile icon={copied ? 'check' : 'share'} tint={copied ? '#34c759' : '#007aff'} /><span class="grow">{copied ? t('链接已复制') : t('分享链接')}</span></button><Embed code={p.code} title={p.title} />
        {#if p.isSender && !p.over && !ended}<button class="row" onclick={end}><Tile icon="back" tint="#ff3b30" /><span class={['grow', { red: sure }]}>{sure ? t('再点一次，结束比赛') : t('提前结束')}</span></button>{/if}</div>
      {#if ending}<p class="footnote under" role="status">{ending}</p>{/if}
    {:else if bad}<p class="footnote under" role="status">{t('没连上，刷新再试')}</p>
    {:else}<div class="bone" style="height: 220px; margin-top: 20px" aria-busy="true"></div>{/if}
    <div class="group paged"><PageRow {p} {reload} /></div>
  </div><div class="col">
    {#if c}
      {#if !ended && !p.over}
        <div class="group edit">
          <div class="row bar"><span class="grow">{t('写代码')}</span><Menu label={t('语言')} bind:value={lang} options={c.native ? LANGS : LANGS.filter(([k]) => k !== 'py')} /></div>
          <Code bind:value={source} max={65536} ontoobig={() => (msg = t('代码最多 64 KB'))} label={t('你的代码')} placeholder={lang === 'js' && !c.native ? t('input 是全部输入，readline() 读一行，print() 输出') : t('粘贴或者直接写')} />
          <div class="row bar"><span class="footnote grow num">{t('{0} 字节', bytesOf(source))}</span>
            {#if !session.me?.user}{#if !session.loading}<a class="btn btn-send" href={loginUrl()}>{t('登录后交')}</a>{/if}
            {:else}<button class="btn btn-send" bind:this={button} disabled={busy || pending || early || !source.trim() || p.tooLow || p.blocked || c.left === 0} onclick={submit}>{pending ? t('在判了') : t('交上去')}</button>{/if}</div>
        </div>
        {#if c.score === 'fuel'}<p class="footnote under note">{t('数的是所有用例加起来的 WebAssembly 指令，读输入也算。')}{#if lang === 'cpp'}{' '}{t('这里的 cin 很贵，关了同步也一样：读一个数大约 4000 条，scanf 大约 600，自己用 fread 读大约 100。')}{/if}</p>{/if}
        <p class={['footnote under', { bad: msg }]} role="status">{msg || (early ? t('还没开始') : p.tooLow ? ERR.level : p.blocked ? ERR.blocked : p.isSender ? t('你出的题，自己交只能试题，不上榜。') : !c.judge ? t('判题机现在不在线。可以先交，它回来就判。') : t('随便改，随便重交，只算最好的一份。截止以后榜上的代码会公开。'))}{#if lang === 'cpp'}{' '}{t('C++ 不能用异常。')}{/if}</p>
      {/if}

      {#if c.mine.length}
        <h2 class="section-head">{t('我交的')}</h2>
        <div class="group">
          {#each c.mine.slice(0, 6) as e (e.id)}
            <div class="mine" animate:flip={{ duration: dur(360) }} in:fly={{ y: -16, duration: dur(420), easing: backOut }}>
              <button class="row" onclick={() => (shown = shown === `m${e.id}` ? '' : `m${e.id}`)} aria-expanded={shown === `m${e.id}`}>
                <span class={['dot', e.state !== 'done' ? 'run' : e.why ? 'no' : 'yes']}>{#if e.state === 'done'}<Icon icon={e.why ? 'xmark' : 'check'} size={12} />{/if}</span>
                <span class="grow"><span>{e.state === 'queued' ? (e.ahead ? t('排队，前面还有 {0} 份', e.ahead) : t('排队')) : e.state === 'running' ? t('在判') : e.why ? why(e.why) : t('全过')}{#if e.state === 'done' && e.why && e.why !== 'compile' && e.why !== 'broke'}<span class="footnote aside">{t('第 {0} 个用例', e.passed + 1)}</span>{/if}</span>
                  <span class="footnote num">{langName(e.lang)} · {c.score === 'first' && e.state === 'done' && !e.why ? t('最慢 {0} 毫秒', e.ms ?? 0) : e.state === 'done' && !e.why ? points(c.score, c.score === 'short' ? e.bytes : e.fuel ?? 0) : t('{0} 字节', e.bytes)} · {time(e.at)}</span></span>
              </button>
              {#if shown === `m${e.id}`}<div class="more" transition:slide={unfold()}>{#if e.detail}<pre class="code copy">{e.detail}</pre>{:else if e.why && e.state === 'done' && e.why !== 'compile' && e.why !== 'broke'}<p class="footnote">{t('这个用例不公开，只能告诉你没过。')}</p>{/if}{#if !ended}<button class="small" onclick={() => back(e.id, e.lang)}>{t('放回编辑框')}</button>{/if}</div>{/if}
            </div>
          {/each}
        </div>
      {/if}

      <Raise {p} ended={ended || p.over} done={() => { reload(); return load(); }} />
      <h2 class="section-head">{t('排名')}{#if c.people}<span class="footnote aside">{t('{0} 人交过', c.people)}</span>{/if}</h2>
      {#if c.board.length}
        <div class="group">
          {#each c.board as r (r.id)}
            <div animate:flip={{ duration: dur(460) }} in:fly={{ y: -18, duration: dur(460), easing: backOut }}>
              <svelte:element this={canSee(r) ? 'button' : 'div'} class={['row', { me: r.username === me }]} role={canSee(r) ? 'button' : undefined} onclick={canSee(r) ? () => peek(r.id) : undefined}>
                <span class={['place num', `p${r.place}`]}>{r.place}</span>
                {#if avatar(r.avatar, 64)}<img class="av" src={avatar(r.avatar, 64)} alt="" width="32" height="32" />{:else}<span class="av"></span>{/if}
                <span class="grow"><span class="name">{r.username}</span><span class="footnote num">{points(c.score, r.points)}{r.wrong && c.score === 'first' ? t(' · 错过 {0} 次', r.wrong) : ''} · {langName(r.lang)}</span></span>
                {#if r.amount}<span class={{ maybe: !c.settled }}><Amount value={r.amount} /></span>{/if}
              </svelte:element>
              {#if shown === r.id}<div class="more" transition:slide={unfold()}><pre class="code copy">{code[r.id]}</pre></div>{/if}
            </div>
          {/each}
        </div>
        <p class="footnote under">{c.settled ? t('奖金已经发了。点一个人看他的代码。') : own ? t('你现在第 {0}。截止时按这个榜发。', own.place) : t('截止时按这个榜发，同分先交的在前。')}</p>
      {:else}<div class="group none"><span class="subhead">{ended ? t('没人全过，奖金退回了。') : t('还没人全过，第一名空着。')}</span></div>{/if}
    {/if}
  </div></div>
</main>

<style>
  .paged { margin-top: 16px; } .paged:not(:has(.row)) { display: none; }
  .card { padding: 20px 22px 18px; border-radius: 28px; color: #fff; background: radial-gradient(120% 90% at 10% -10%, #ff8a72, transparent 55%), linear-gradient(170deg, #ee5145, #c22a1f); box-shadow: 0 16px 40px light-dark(rgba(170, 30, 20, 0.24), rgba(0, 0, 0, 0.45)); }
  .who { display: flex; align-items: center; gap: 8px; font-size: 15px; opacity: 0.92; }
  .who img { border-radius: 50%; }
  h1 { margin: 10px 0 12px; font-size: 28px; line-height: 1.2; font-weight: 700; overflow-wrap: anywhere; }
  .pot { display: flex; align-items: flex-end; gap: 12px; }
  .card :global(.drop) { filter: brightness(0) invert(1); }
  .end { display: flex; flex-direction: column; align-items: flex-end; font-size: 13px; }
  .end b { font-size: 20px; }
  .card p { margin: 10px 0 0; font-size: 15px; opacity: 0.95; }
  .prizes { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 0; padding: 0; list-style: none; }
  .prizes li { display: flex; align-items: center; gap: 6px; height: 28px; padding: 0 11px 0 4px; border-radius: 14px; font-size: 14px; font-weight: 600; background: rgba(255, 255, 255, 0.2); }
  .prizes li span { width: 20px; height: 20px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; font-size: 12px; color: #b3241a; background: #fff; }
  .prizes .rest { padding-left: 11px; }
  .text { padding: 16px; }
  .io { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
  .io > div { min-width: 0; padding: 12px 16px; }
  pre { margin: 6px 0 0; font-size: 14px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 420px; overflow: auto; }
  .note { margin-bottom: 6px; }
  .aside { margin-left: 8px; }
  .whole { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; margin: 0; padding: 0 16px 14px; }
  .whole .small { display: inline-flex; align-items: center; margin: 0; color: var(--label); }
  .under { margin: 8px 16px 20px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .num { font-variant-numeric: tabular-nums; }
  .red, .bad { color: var(--red); }
  .bar { min-height: 56px; }
  .edit > :global(textarea) { border-top: 0.5px solid var(--sep); border-bottom: 0.5px solid var(--sep); }
  @media (max-width: 879px) { .edit { margin-top: 20px; } }
  .edit .btn { min-height: 38px; height: 38px; padding: 0 20px; font-size: 15px; }
  .btn-send { color: #fff; background: linear-gradient(180deg, #ee5145, #d8352a); }
  .btn-send[disabled] { opacity: 1; color: var(--label3); background: var(--fill); }
  :is(.mine, .group > div) > :global(.row) { width: 100%; text-align: left; }
  .mine + .mine, .group > div + div { position: relative; }
  .dot { flex: none; width: 26px; height: 26px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: #fff; }
  .yes { background: #34c759; } .no { background: #ff3b30; }
  .run { border: 3px solid var(--fill); border-top-color: var(--blue); animation: turn 0.9s linear infinite; }
  @keyframes turn { to { rotate: 1turn; } }
  .more { padding: 0 16px 14px; }
  .more p { margin: 0 0 10px; }
  .small { min-height: 34px; margin-top: 10px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .place { flex: none; width: 26px; text-align: center; font-weight: 700; color: var(--label2); }
  .p1, .p2, .p3 { height: 26px; line-height: 26px; border-radius: 50%; color: #fff; background: linear-gradient(160deg, #ffd35c, #e0900b); }
  .p2 { background: linear-gradient(160deg, #cfd6de, #8b98a6); } .p3 { background: linear-gradient(160deg, #e9b48a, #a9673a); }
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .me { background: color-mix(in srgb, var(--blue) 9%, transparent); }
  .maybe { opacity: 0.55; }
  .none { padding: 26px 16px; text-align: center; color: var(--label2); }
</style>
