<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import Icon from '../lib/Icon.svelte';
  import type { IconName } from '../lib/icons';
  import RollText from '../lib/RollText.svelte';
  import Ripples from '../lib/Ripples.svelte';
  import { shake } from '../lib/motion';
  import { page } from '../lib/visible.svelte';
  import Amount from '../lib/Amount.svelte';
  import { onMount } from 'svelte';
  import { api, type SquareItem } from '../lib/api';
  import { go, session } from '../lib/state.svelte';

  // The box takes three things: a 红包 link, a forum topic link, or a 口令. Plus / commands.
  const MODES: { icon: IconName; what: string; does: string }[] = [
    { icon: 'link', what: t('红包链接'), does: t('打开红包') },
    { icon: 'bubbles', what: t('帖子链接'), does: t('查看帖子里的红包') },
    { icon: 'key', what: t('口令##box'), does: t('领取红包') },
  ];
  let mode = $state(0);
  let q = $state('');
  let focused = $state(false);
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  $effect(() => {
    if (q || focused || reduce || !page.visible) return;
    const t = setInterval(() => (mode = (mode + 1) % MODES.length), 3200);
    return () => clearInterval(t);
  });

  // While we ask who this is, go by the last answer, so neither a member nor a newcomer sees the other's page flash by.
  const KNOWN = 'drip.known';
  const known = (() => { try { return localStorage.getItem(KNOWN) === '1'; } catch { return false; } })();
  const member = $derived(session.loading ? known : !!session.me?.user);
  $effect(() => { if (!session.loading) try { session.me?.user ? localStorage.setItem(KNOWN, '1') : localStorage.removeItem(KNOWN); } catch {} });

  // What can be grabbed right now.
  let live = $state<SquareItem[]>([]);
  onMount(async () => { try { live = (await api<{ items: SquareItem[] }>('/square')).items.filter((x) => x.left > 0 && Date.parse(x.openAt) <= Date.now()).slice(0, 3); } catch {} });

  const COMMANDS = $derived([
    { cmd: '/square', title: t('红包广场'), sub: t('大家公开发的红包'), to: '/square' },
    { cmd: '/send', title: t('发红包'), sub: t('拼手气或均分，可加口令'), to: '/send' },
    { cmd: '/mine', title: t('我的红包'), sub: t('我发的和我抢到的'), to: '/mine' },
    { cmd: '/wallet', title: t('我的雨额'), sub: t('余额和记录'), to: '/wallet' },
    { cmd: '/merchant', title: t('LDC 商户'), sub: t('填自己的 Credit 应用，直接发 LDC'), to: '/merchant' },
    { cmd: '/connect', title: t('接入别的站'), sub: t('给 lafish 红包站用的密钥、收 💧 的应用'), to: '/connect' },
    ...(session.me?.isAdmin ? [{ cmd: '/admin', title: t('管理后台'), sub: t('只有你看得到'), to: '/admin' }] : []),
  ]);
  const RECENT_KEY = 'drip.recent';
  const load = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; } };
  let recent = $state<string[]>(load());

  type Kind = { type: 'cmd' } | { type: 'packet'; code: string } | { type: 'topic'; id: number } | { type: 'password' } | { type: 'none' };
  function classify(s: string): Kind {
    const t = s.trim();
    if (!t) return { type: 'none' };
    if (t.startsWith('/') && !t.includes('/r/') && !t.includes('/t/')) return { type: 'cmd' };
    const r = /\/r\/([a-z0-9]{8})\b/i.exec(t) ?? /^([a-z0-9]{8})$/i.exec(t);
    if (r && (t.includes('/r/') || !/^\d+$/.test(t))) return { type: 'packet', code: r[1].toLowerCase() };
    const topic = /linux\.do\/t\/(?:[^/\s]+\/)?(\d+)/i.exec(t);
    if (topic) return { type: 'topic', id: Number(topic[1]) };
    return { type: 'password' };
  }
  const kind = $derived(classify(q));

  // Results that need the server (topic lists, 口令 lookups) land here.
  let found = $state<{ for: string; items: SquareItem[] } | null>(null);
  let busy = $state(false);
  let note = $state('');
  let field = $state<HTMLElement>();
  $effect(() => {
    if (kind.type !== 'topic') return;
    const id = kind.id, key = q;
    const t = setTimeout(async () => {
      busy = true;
      try { found = { for: key, items: (await api<{ items: SquareItem[] }>(`/topic/${id}`)).items }; } finally { busy = false; }
    }, 250);
    return () => clearTimeout(t);
  });

  const commands = $derived(kind.type === 'cmd' ? COMMANDS.filter((c) => c.cmd.startsWith(q.trim().toLowerCase())) : []);
  const list = $derived(found && found.for === q ? found.items : null);

  function remember() {
    const t = q.trim();
    recent = [t, ...recent.filter((x) => x !== t)].slice(0, 6);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch {}
  }
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    note = '';
    if (kind.type === 'cmd') { if (commands[0]) { remember(); go(commands[0].to); } return; }
    if (kind.type === 'packet') { remember(); go(`/r/${kind.code}`); return; }
    if (kind.type === 'topic') { if (list?.length === 1) { remember(); go(`/r/${list[0].code}`); } return; }
    if (kind.type === 'password') {
      busy = true;
      try {
        const items = (await api<{ items: SquareItem[] }>('/lookup', { body: { password: q } })).items;
        if (!items.length) { note = t('没有用这个口令的红包'); shake(field); return; }
        remember();
        // Carry the 口令 to the packet page so it doesn't have to be typed again.
        for (const it of items) try { sessionStorage.setItem(`drip.pw.${it.code}`, q.trim()); } catch {}
        if (items.length === 1) go(`/r/${items[0].code}`);
        else found = { for: q, items };
      } finally { busy = false; }
    }
  }
  function openItem(code: string) { remember(); go(`/r/${code}`); }
  function clearRecent() { recent = []; try { localStorage.removeItem(RECENT_KEY); } catch {} }
  const hint = $derived(
    kind.type === 'packet' ? t('回车打开这个红包')
    : kind.type === 'topic' ? (busy ? t('在找…') : list && !list.length ? t('这个帖子里没有红包') : '')
    : kind.type === 'password' && !list ? (busy ? t('在找…') : note || t('回车用这个口令找红包'))
    : '');
</script>

<div class="bg lake-photo" aria-hidden="true"></div>
<Ripples />
<main>
  <!-- The box stays at one height on the screen, whatever stands above or appears below it. -->
  <div class="top">
    {#if !member && !session.loading}
      <h1 class="rise">{t('LINUX DO 的红包站')}</h1>
      <p class="rise" style="--i:1">{t('抢到的是雨额，1 雨额 = 1 LDC。能接着发红包，也能转到 LINUX DO Credit。')}</p>
    {/if}
  </div>
  <form class="search rise" onsubmit={submit}>
    <label class="field glass" bind:this={field}>
      <span class="lead">
        {#if q}
          <Icon icon={kind.type === 'cmd' ? 'terminal' : kind.type === 'topic' ? 'bubbles' : kind.type === 'password' ? 'key' : 'link'} size={17} />
        {:else}
          {#key mode}<span class="swap" in:fly={{ y: 10, duration: 350, easing: cubicOut }} out:fly={{ y: -10, duration: 250 }}><Icon icon={MODES[mode].icon} size={17} /></span>{/key}
        {/if}
      </span>
      <span class="input">
        <input bind:value={q} onfocus={() => (focused = true)} onblur={() => (focused = false)} autocomplete="off" autocapitalize="off" spellcheck="false" aria-label={t('红包链接、帖子链接、口令或命令')} />
        <!-- Always there and only hidden, so it goes at the first letter instead of rolling away under it. -->
        <span class={['ph', { gone: q }]} aria-hidden="true">{t('输入')}<RollText text={MODES[mode].what} /><RollText text={MODES[mode].does} /><span class="tail">{t('，或输入 / 使用命令')}</span></span>
      </span>
      {#if q}<button type="button" class="clear" aria-label={t('清空')} onclick={() => { q = ''; found = null; note = ''; }}><Icon icon="xmark" size={14} /></button>{/if}
    </label>

    {#if commands.length || (list && list.length) || hint}
      <div class="results" role="listbox">
        {#each commands as c, i}
          <button type="button" class="res rise" style="--i:{i}" onclick={() => { remember(); go(c.to); }}>
            <span class="tag num">{c.cmd}</span>
            <span class="txt"><span class="headline">{c.title}</span><span class="footnote">{c.sub}</span></span>
          </button>
        {/each}
        {#if list}
          {#each list as it, i (it.code)}
            <button type="button" class="res rise" style="--i:{i}" onclick={() => openItem(it.code)}>
              <span class="txt"><span class="headline">{it.title}</span><span class="footnote">{it.sender} · {it.left > 0 ? t('还剩 {0} / {1} 份', it.left, it.count) : t('抢完了')}</span></span>
              <Amount value={it.total} unit={it.currency} />
            </button>
          {/each}
        {/if}
        {#if hint}<p class="hint footnote">{hint}</p>{/if}
      </div>
    {:else if recent.length && !q}
      <div class="recent">
        {#each recent as t, i}<button type="button" class="chip rise" style="--i:{i}" onclick={() => (q = t)}>{t}</button>{/each}
        <button type="button" class="chip ghost" onclick={clearRecent}>{t('清空')}</button>
      </div>
    {/if}
  </form>

  {#if member}
  <nav class="actions" aria-label={t('快捷入口')}>
    <a href="/square" class="rise" style="--i:2"><span class="circle glass" data-snap><Icon icon="grid" size={22} /></span>{t('广场')}</a>
    <a href="/send" class="rise" style="--i:3"><span class="circle glass" data-snap><Icon icon="plus" size={22} /></span>{t('发红包')}</a>
    <a href="/wallet" class="rise" style="--i:4"><span class="circle glass" data-snap><Icon icon="drop" size={22} /></span>{t('雨额')}</a>
    <a href="/wallet" class="rise" style="--i:5"><span class="circle glass" data-snap><Icon icon="history" size={22} /></span>{t('记录')}</a>
  </nav>
  {/if}

  {#if live.length}
    <section class="live glass rise" style="--i:3" aria-label={t('正在发的红包')}>
      <a class="lhead" href="/square"><span class="dot"></span><span>{t('正在发')}</span><span class="all">{t('去广场')}</span></a>
      {#each live as it (it.code)}
        <a class="lrow" href="/r/{it.code}">
          <span class="txt"><span class="headline">{it.title}</span><span class="footnote">{it.sender} · {t('还剩 {0} / {1} 份', it.left, it.count)}{it.hasPassword ? t(' · 要口令') : ''}</span></span>
          <Amount value={it.total} unit={it.currency} />
        </a>
      {/each}
    </section>
  {/if}
</main>

<style>
  /* The page is exactly one screen, so it does not scroll. iOS paints everything outside it (status bar,
     toolbar, pull-down) in the page colour; the photo fades into that colour at both ends, so no edge shows. */
  :global(html:has(.lake-photo)) { background: var(--deep, #6fa3cf); }
  :global(html:has(.lake-photo) body) { background: transparent; }
  .bg { position: absolute; left: 0; right: 0; top: 0; height: 100%; min-height: 100svh; z-index: -2; background: #4f93d1 url(/hero.webp) center 55% / cover no-repeat; }
  @media (max-aspect-ratio: 3/4) { .bg { background-image: url(/hero-phone.webp); background-position: center; } }
  .bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, var(--deep, #6fa3cf), transparent 26%, transparent 50%, var(--deep, #6fa3cf) 97%); }
  @media (prefers-color-scheme: dark) { :global(html:not([data-theme='light']):has(.lake-photo)) { --deep: #16324f; } }
  :global(html[data-theme='dark']:has(.lake-photo)) { --deep: #16324f; }
  main { min-height: 100svh; display: flex; flex-direction: column; align-items: center; padding: 0 16px 40px; }
  .top { width: min(620px, 100%); height: 36svh; min-height: 220px; padding: 80px 4px 22px; display: flex; flex-direction: column; justify-content: flex-end; text-align: center; }
  h1 { margin: 0; font-size: 34px; line-height: 1.2; font-weight: 700; text-wrap: balance; }
  .top p { margin: 8px 0 0; font-size: 17px; line-height: 1.45; text-wrap: balance; }
  .live { width: min(620px, 100%); margin-top: 32px; padding: 4px 6px 6px; border-radius: 24px; }
  .lhead { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px; font-size: 13px; font-weight: 600; }
  .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--green); animation: pulse 2s ease-in-out infinite; }
  @keyframes pulse { 50% { opacity: 0.3; } }
  .all { margin-left: auto; color: var(--blue); }
  .lrow { display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 6px 12px; border-radius: 18px; background: color-mix(in srgb, var(--card) 72%, transparent); }
  .lrow + .lrow { margin-top: 4px; }
  .lrow .headline { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  @media (max-height: 640px) { .lrow:nth-of-type(n + 4) { display: none; } }
  @media (max-height: 480px) { .top { min-height: 0; height: 130px; padding: 66px 0 12px; } .top p { display: none; } h1 { font-size: 26px; } .live { margin-top: 18px; } }
  .search { position: relative; width: min(620px, 100%); z-index: 2; }
  .field { display: flex; align-items: center; gap: 12px; height: 60px; padding: 0 8px 0 20px; border-radius: 30px; background: color-mix(in srgb, var(--card) 72%, transparent); }
  .field { transition: background 0.25s ease, box-shadow 0.35s ease; }
  /* No scaling here: iOS draws the caret in the wrong place inside a scaled box. */
  .field:focus-within { background: var(--pop); box-shadow: 0 14px 44px rgba(0, 0, 0, 0.26), 0 0 0 4px color-mix(in srgb, var(--blue) 35%, transparent); }
  @media (max-width: 520px) { .tail { display: none; } }
  .lead { position: relative; width: 18px; height: 18px; flex: none; color: var(--label2); display: grid; }
  .lead > :global(*), .swap { grid-area: 1 / 1; display: inline-flex; }
  .input { position: relative; flex: 1; min-width: 0; height: 100%; display: grid; align-items: center; overflow: hidden; }
  .input > * { grid-area: 1 / 1; }
  .input input { height: 100%; border: 0; background: transparent; outline: none; font-size: 17px; line-height: 24px; min-width: 0; width: 100%; padding: 0; margin: 0; caret-color: var(--blue); appearance: none; }
  /* Focused and still empty: the hint steps back so it does not fight with the caret. */
  .input input:focus + .ph { opacity: 0.45; }
  .ph.gone { visibility: hidden; }
  .ph { pointer-events: none; color: var(--label2); font-size: 17px; line-height: 24px; white-space: nowrap; transition: opacity 0.2s ease; }
  .clear { width: 44px; height: 44px; border-radius: 22px; display: inline-flex; align-items: center; justify-content: center; color: var(--label2); flex: none; }
  .results { position: absolute; left: 0; right: 0; top: 68px; padding: 6px; border-radius: 24px; background: var(--pop); box-shadow: 0 20px 50px rgba(0, 0, 0, 0.2), 0 0 0 0.5px var(--sep); }
  .res { width: 100%; display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 8px 12px; border-radius: 18px; text-align: left; }
  @media (hover: hover) { :global(html:not(.ipad-pointer)) .res:hover { background: var(--fill); } }
  .tag { min-width: 72px; font-size: 14px; color: var(--label2); }
  .txt { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .hint { margin: 0; padding: 10px 12px; }
  .recent { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 14px; }
  .chip { height: 32px; padding: 0 14px; border-radius: 16px; background: color-mix(in srgb, var(--card) 55%, transparent); font-size: 15px; }
  .chip.ghost { background: transparent; color: var(--label2); }
  .actions { margin-top: 40px; display: flex; gap: 8px 10px; flex-wrap: wrap; justify-content: center; }
  .actions a { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 74px; font-size: 13px; font-weight: 500; }
  .circle { width: 60px; height: 60px; border-radius: 30px; display: inline-flex; align-items: center; justify-content: center; transition: transform 0.4s cubic-bezier(0.3, 1.7, 0.4, 1); }
  @media (hover: hover) { :global(html:not(.ipad-pointer)) .actions a:hover .circle { transform: translateY(-4px); } }
  .actions a:active .circle { transform: scale(0.88); }
</style>
