<script lang="ts">
  import { faLink, faXmark, faTableCellsLarge, faPlus, faDroplet, faClockRotateLeft } from '@fortawesome/free-solid-svg-icons';
  import Icon from '../lib/Icon.svelte';
  import { go } from '../lib/state.svelte';

  const COMMANDS = [
    { cmd: '/square', title: '红包广场', sub: '大家公开发的红包', to: '/square' },
    { cmd: '/send', title: '发红包', sub: '拼手气或均分，可加口令', to: '/send' },
    { cmd: '/wallet', title: '我的雨额', sub: '余额和记录', to: '/wallet' },
  ];
  const RECENT_KEY = 'drip.recent';
  const load = (): string[] => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; } };
  let recent = $state<string[]>(load());
  let q = $state('');

  /** A pasted link, a /r/ path, or a bare code → the packet code. */
  function codeOf(s: string): string | null {
    const m = /(?:\/r\/)?([a-z0-9]{8})\/?$/i.exec(s.trim());
    return m && (s.includes('/r/') || /^[a-z0-9]{8}$/i.test(s.trim())) ? m[1].toLowerCase() : null;
  }
  const results = $derived.by(() => {
    const t = q.trim();
    if (!t) return [];
    if (t.startsWith('/')) {
      const hit = COMMANDS.filter((c) => c.cmd.startsWith(t.toLowerCase()));
      return hit.length ? hit : [{ cmd: t, title: '没有这个命令', sub: '试试 /square、/send、/wallet', to: '' }];
    }
    const code = codeOf(t);
    if (code) return [{ cmd: '红包', title: `打开 ${code}`, sub: '链接里的红包', to: `/r/${code}` }];
    return [{ cmd: '?', title: '认不出来', sub: '粘贴红包链接，或输入 / 用命令', to: '' }];
  });

  function open(to: string) {
    if (!to) return;
    const t = q.trim();
    if (t) {
      recent = [t, ...recent.filter((x) => x !== t)].slice(0, 6);
      try { localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch {}
    }
    go(to);
  }
  function clearRecent() {
    recent = [];
    try { localStorage.removeItem(RECENT_KEY); } catch {}
  }
</script>

<div class="bg" aria-hidden="true"></div>
<main>
  <form class="search" onsubmit={(e) => { e.preventDefault(); open(results[0]?.to ?? ''); }}>
    <label class="field glass">
      <span class="lead"><Icon icon={faLink} size={18} /></span>
      <span class="sr">红包链接或命令</span>
      <input bind:value={q} autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="粘贴红包链接，或输入 / 用命令" />
      {#if q}<button type="button" class="clear" aria-label="清空" onclick={() => (q = '')}><Icon icon={faXmark} size={14} /></button>{/if}
    </label>
    {#if results.length}
      <ul class="results glass" role="listbox">
        {#each results as r}
          <li><button type="button" class="res" disabled={!r.to} onclick={() => open(r.to)}>
            <span class="tag num">{r.cmd}</span>
            <span class="txt"><span class="headline">{r.title}</span><span class="footnote">{r.sub}</span></span>
          </button></li>
        {/each}
      </ul>
    {:else if recent.length}
      <div class="recent">
        {#each recent as t}<button type="button" class="chip" onclick={() => (q = t)}>{t}</button>{/each}
        <button type="button" class="chip ghost" onclick={clearRecent}>清空</button>
      </div>
    {/if}
  </form>

  <nav class="actions" aria-label="快捷入口">
    <a href="/square"><span class="circle glass"><Icon icon={faTableCellsLarge} size={22} /></span>广场</a>
    <a href="/send"><span class="circle glass"><Icon icon={faPlus} size={22} /></span>发红包</a>
    <a href="/wallet"><span class="circle glass"><Icon icon={faDroplet} size={22} /></span>雨额</a>
    <a href="/wallet"><span class="circle glass"><Icon icon={faClockRotateLeft} size={22} /></span>记录</a>
  </nav>
</main>

<style>
  .bg {
    position: fixed; inset: 0; z-index: -1;
    background: #9cc4d2 url(/hero-960.webp) center 55% / cover no-repeat;
  }
  @media (min-width: 961px) { .bg { background-image: url(/hero.webp); } }
  .bg::after { content: ''; position: absolute; inset: 0; background: linear-gradient(180deg, rgba(242,242,247,0) 40%, rgba(242,242,247,0.55)); }
  main { min-height: 100dvh; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 96px 16px 64px; gap: 40px; }
  .search { position: relative; width: min(620px, 100%); }
  .field { display: flex; align-items: center; gap: 10px; height: 60px; padding: 0 8px 0 20px; border-radius: 30px; background: rgba(255,255,255,0.72); }
  .lead { color: var(--label2); display: inline-flex; }
  .field input { flex: 1; min-width: 0; height: 100%; border: 0; background: transparent; outline: none; font-size: 17px; }
  .field input::placeholder { color: var(--label2); }
  .clear { width: 44px; height: 44px; border-radius: 22px; display: inline-flex; align-items: center; justify-content: center; color: var(--label2); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
  .results { position: absolute; left: 0; right: 0; top: 68px; list-style: none; margin: 0; padding: 6px; border-radius: 24px; background: rgba(255,255,255,0.86); }
  .res { width: 100%; display: flex; align-items: center; gap: 14px; min-height: 56px; padding: 8px 12px; border-radius: 18px; text-align: left; }
  .res:hover:not([disabled]) { background: var(--fill); }
  .res[disabled] { cursor: default; }
  .tag { min-width: 72px; font-size: 14px; color: var(--label2); }
  .txt { display: flex; flex-direction: column; }
  .recent { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 14px; }
  .chip { height: 32px; padding: 0 14px; border-radius: 16px; background: rgba(255,255,255,0.55); font-size: 15px; }
  .chip.ghost { background: transparent; color: rgba(0,0,0,0.6); }
  .actions { display: flex; gap: 8px 22px; flex-wrap: wrap; justify-content: center; }
  .actions a { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 76px; font-size: 13px; font-weight: 500; }
  .circle { width: 60px; height: 60px; border-radius: 30px; display: inline-flex; align-items: center; justify-content: center; transition: transform 0.15s ease; }
  .actions a:active .circle { transform: scale(0.93); }
</style>
