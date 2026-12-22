<script lang="ts">
  import { fly } from 'svelte/transition';
  import { cubicOut } from 'svelte/easing';
  import { faLink, faComments, faKey, faXmark, faTableCellsLarge, faPlus, faDroplet, faClockRotateLeft, faTerminal } from '@fortawesome/free-solid-svg-icons';
  import Icon from '../lib/Icon.svelte';
  import Amount from '../lib/Amount.svelte';
  import { api, type SquareItem } from '../lib/api';
  import { go, session } from '../lib/state.svelte';

  // The box takes three things: a 红包 link, a forum topic link, or a 口令. Plus / commands.
  const MODES = [
    { icon: faLink, text: '输入红包链接打开红包' },
    { icon: faComments, text: '输入帖子链接查看帖子里的红包' },
    { icon: faKey, text: '输入口令领取红包' },
  ];
  let mode = $state(0);
  let q = $state('');
  let focused = $state(false);
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  $effect(() => {
    if (q || focused || reduce) return;
    const t = setInterval(() => (mode = (mode + 1) % MODES.length), 3200);
    return () => clearInterval(t);
  });

  const COMMANDS = $derived([
    { cmd: '/square', title: '红包广场', sub: '大家公开发的红包', to: '/square' },
    { cmd: '/send', title: '发红包', sub: '拼手气或均分，可加口令', to: '/send' },
    { cmd: '/wallet', title: '我的雨额', sub: '余额和记录', to: '/wallet' },
    ...(session.me?.isAdmin ? [{ cmd: '/admin', title: '管理后台', sub: '只有你看得到', to: '/admin' }] : []),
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
        if (!items.length) { note = '没有用这个口令的红包'; return; }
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
    kind.type === 'packet' ? '回车打开这个红包'
    : kind.type === 'topic' ? (busy ? '在找…' : list && !list.length ? '这个帖子里没有红包' : '')
    : kind.type === 'password' && !list ? (busy ? '在找…' : note || '回车用这个口令找红包')
    : '');
</script>

<div class="bg" aria-hidden="true"></div>
<main>
  <form class="search rise" onsubmit={submit}>
    <label class="field glass">
      <span class="lead">
        {#if q}
          <Icon icon={kind.type === 'cmd' ? faTerminal : kind.type === 'topic' ? faComments : kind.type === 'password' ? faKey : faLink} size={17} />
        {:else}
          {#key mode}<span class="swap" in:fly={{ y: 10, duration: 350, easing: cubicOut }} out:fly={{ y: -10, duration: 250 }}><Icon icon={MODES[mode].icon} size={17} /></span>{/key}
        {/if}
      </span>
      <span class="input">
        <input bind:value={q} onfocus={() => (focused = true)} onblur={() => (focused = false)} autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="红包链接、帖子链接、口令或命令" />
        {#if !q}
          {#key mode}<span class="ph" aria-hidden="true" in:fly={{ y: 10, duration: 350, easing: cubicOut }} out:fly={{ y: -10, duration: 250 }}>{MODES[mode].text}，或输入 / 使用命令</span>{/key}
        {/if}
      </span>
      {#if q}<button type="button" class="clear" aria-label="清空" onclick={() => { q = ''; found = null; note = ''; }}><Icon icon={faXmark} size={14} /></button>{/if}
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
              <span class="txt"><span class="headline">{it.title}</span><span class="footnote">{it.sender} · {it.left > 0 ? `还剩 ${it.left} / ${it.count} 份` : '抢完了'}</span></span>
              <Amount value={it.total} />
            </button>
          {/each}
        {/if}
        {#if hint}<p class="hint footnote">{hint}</p>{/if}
      </div>
    {:else if recent.length && !q}
      <div class="recent">
        {#each recent as t, i}<button type="button" class="chip rise" style="--i:{i}" onclick={() => (q = t)}>{t}</button>{/each}
        <button type="button" class="chip ghost" onclick={clearRecent}>清空</button>
      </div>
    {/if}
  </form>

  <nav class="actions" aria-label="快捷入口">
    <a href="/square" class="rise" style="--i:2"><span class="circle glass"><Icon icon={faTableCellsLarge} size={22} /></span>广场</a>
    <a href="/send" class="rise" style="--i:3"><span class="circle glass"><Icon icon={faPlus} size={22} /></span>发红包</a>
    <a href="/wallet" class="rise" style="--i:4"><span class="circle glass"><Icon icon={faDroplet} size={22} /></span>雨额</a>
    <a href="/wallet" class="rise" style="--i:5"><span class="circle glass"><Icon icon={faClockRotateLeft} size={22} /></span>记录</a>
  </nav>
</main>

<style>
  .bg { position: fixed; inset: 0; z-index: -1; background: #9cc4d2 url(/hero-960.webp) center 55% / cover no-repeat; }
  @media (min-width: 961px) { .bg { background-image: url(/hero.webp); } }
  .bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, transparent 40%, color-mix(in srgb, var(--bg) 60%, transparent)); }
  main { min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 96px 16px 64px; gap: 40px; }
  .search { position: relative; width: min(620px, 100%); z-index: 2; }
  .field { display: flex; align-items: center; gap: 12px; height: 60px; padding: 0 8px 0 20px; border-radius: 30px; background: color-mix(in srgb, var(--card) 72%, transparent); }
  .lead { position: relative; width: 18px; height: 18px; flex: none; color: var(--label2); display: grid; }
  .lead > :global(*), .swap { grid-area: 1 / 1; display: inline-flex; }
  .input { position: relative; flex: 1; min-width: 0; height: 100%; display: grid; align-items: center; overflow: hidden; }
  .input > * { grid-area: 1 / 1; }
  .input input { height: 100%; border: 0; background: transparent; outline: none; font-size: 17px; min-width: 0; }
  .ph { pointer-events: none; color: var(--label2); font-size: 17px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .clear { width: 44px; height: 44px; border-radius: 22px; display: inline-flex; align-items: center; justify-content: center; color: var(--label2); flex: none; }
  .results { position: absolute; left: 0; right: 0; top: 68px; padding: 6px; border-radius: 24px; background: var(--pop); box-shadow: 0 20px 50px rgba(0, 0, 0, 0.2), 0 0 0 0.5px var(--sep); }
  .res { width: 100%; display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 8px 12px; border-radius: 18px; text-align: left; }
  .res:hover { background: var(--fill); }
  .tag { min-width: 72px; font-size: 14px; color: var(--label2); }
  .txt { flex: 1; display: flex; flex-direction: column; min-width: 0; }
  .hint { margin: 0; padding: 10px 12px; }
  .recent { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 14px; }
  .chip { height: 32px; padding: 0 14px; border-radius: 16px; background: color-mix(in srgb, var(--card) 55%, transparent); font-size: 15px; }
  .chip.ghost { background: transparent; color: var(--label2); }
  .actions { display: flex; gap: 8px 10px; flex-wrap: wrap; justify-content: center; }
  .actions a { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 74px; font-size: 13px; font-weight: 500; }
  .circle { width: 60px; height: 60px; border-radius: 30px; display: inline-flex; align-items: center; justify-content: center; transition: transform 0.15s ease; }
  .actions a:active .circle { transform: scale(0.93); }
</style>
