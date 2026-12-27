<script lang="ts">
  // The machines that judge 比代码. A new one shows four digits; the same four stand here until it is let in.
  import { t, locale } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import Tile from './Tile.svelte';
  import Icon from './Icon.svelte';
  import { api } from './api';
  import { unfold } from './motion';
  import RootShell from './RootShell.svelte';
  import { session } from './state.svelte';
  type J = { id: string; name: string; pair: string | null; online: boolean; seenAt: string | null; done: number; update: 'now' | 'new' | 'going' | 'later' | 'run' | null; /** Why the last 更新 did not work. */ note: string | null; /** It runs commands of the 站长 (judge.sh --allow-root-rce). */ root?: boolean };
  let v = $state<{ waiting: number; news: string; items: J[] } | null>(null);
  let msg = $state(''), sure = $state(''), copied = $state(false);
  const load = async () => { try { v = await api('/admin/judges'); msg = ''; } catch { if (!v) msg = t('没连上，刷新再试'); } };
  onMount(() => { load(); const h = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 4000); return () => clearInterval(h); });
  async function set(j: J, on: boolean) {
    if (!on && sure !== j.id) { sure = j.id; setTimeout(() => (sure = ''), 4000); return; }
    sure = '';
    try { await api(`/admin/judges/${j.id}`, { body: { on } }); } catch { msg = t('没成功，再试一次'); }
    load();
  }
  let asked = $state('');
  async function update(j: J) {
    asked = j.id;
    try { await api(`/admin/judges/${j.id}`, { body: { update: true } }); await load(); } catch { msg = t('没成功，再试一次'); } finally { asked = ''; }
  }
  let root = $state(false), open = $state('');
  const CMD = $derived(`curl -fsSL ${location.origin}/judge.sh | sudo sh${root ? ' -s -- --allow-root-rce' : ''}`);
  const copy = async () => { try { await navigator.clipboard.writeText(CMD); copied = true; setTimeout(() => (copied = false), 1600); } catch {} };
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

{#if v}
  {#if v.items.length}
    <div class="group first">
      {#each v.items as j (j.id)}
        <div class={['row', { fresh: j.pair }]} transition:slide={unfold()}><Tile icon="terminal" tint={j.pair ? '#ff9500' : j.online ? '#34c759' : '#8e8e93'} /><span class="grow"><span>{j.name}</span><span class="footnote">{j.pair ? t('新来的，它那边显示的也是这个数才点允许') : j.online ? t('在线 · 判了 {0} 份', j.done) : j.seenAt ? t('不在线 · 上次 {0}', when(j.seenAt)) : t('还没来过')}</span></span>
          {#if j.pair}<b class="num pair">{j.pair}</b><button class="small go" onclick={() => set(j, true)}>{t('允许')}</button>{/if}
          <button class={['small', { red: sure === j.id }]} onclick={() => set(j, false)}>{sure === j.id ? t('确定？') : j.pair ? t('不要') : t('移除')}</button></div>
        {#if j.root}
          <button class="row" aria-expanded={open === j.id} onclick={() => (open = open === j.id ? '' : j.id)}><Tile icon="terminal" tint="#1c1c1e" /><span class="grow"><span>{t('root 终端')}</span><span class="footnote">{t('在这台机器上跑命令')}</span></span><Icon icon="updown" size={14} /></button>
          {#if open === j.id}<div transition:slide={unfold()}><RootShell id={j.id} again={j.update === 'run'} /></div>{/if}
        {/if}
        {#if j.update && j.update !== 'now'}
          <div class="row" transition:slide={unfold()}><Tile icon="down" tint={j.update === 'run' ? '#ff9500' : '#007aff'} />
            <span class="grow"><span>{j.update === 'run' ? t('要重跑一次下面的命令') : j.update === 'going' ? t('在更新，一两分钟') : j.update === 'later' ? t('等比代码结束就更新') : t('有新版')}</span>
              <span class={['footnote', { red: j.note && j.update === 'new' }]}>{j.update === 'run' ? j.root ? t('打开上面的 root 终端，点「重跑安装」') : t('这次改了系统设置，机器自己换不了') : j.note && j.update === 'new' ? t('上次没更新成，已经退回旧版：{0}', j.note) : j.update === 'later' ? t('有一场在比指令数，中途换了不公平') : v.news}</span></span>
            {#if j.update === 'new'}<button class="small go" disabled={asked === j.id || !j.online} onclick={() => update(j)}>{t('更新')}</button>{:else if j.update === 'going'}<i class="spin"></i>{/if}</div>
        {/if}
      {/each}
    </div>
    <p class="footnote under">{v.waiting ? t('有 {0} 份在等', v.waiting) : t('没有在等的')}</p>
  {/if}
  <h2 class="section-head">{t('加一台')}</h2>
  <div class="group"><button class="row cmd" onclick={copy}><code class="code">{CMD}</code><Icon icon={copied ? 'check' : 'link'} size={16} /></button></div>
  {#if session.me?.isOwner}<label class="group row also"><span class="grow"><span>{t('也开 root 终端')}</span><span class="footnote">{t('以后在这里就能用 root 跑任何命令。机器会给一把钥匙，没有它，进了后台也跑不了。')}</span></span><input type="checkbox" class="switch" bind:checked={root} /></label>{/if}
  <p class="footnote under">{copied ? t('复制了') : t('Ubuntu 24.04，跑完把四位数跟这里对上。以后更新在这里点一下就行。')}</p>
{/if}
{#if msg}<p class="footnote under red" role="status">{msg}</p>{/if}

<style>
  .group, .under { max-width: 560px; }
  .first { margin-top: 12px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .pair { font-size: 22px; letter-spacing: 0.06em; }
  @media (max-width: 560px) { .fresh { flex-wrap: wrap; } .fresh .grow { flex-basis: calc(100% - 60px); } .fresh .pair { margin: 0 auto 0 44px; } }
  .also { margin-top: 10px; }
  .small { flex: none; min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .go { color: #fff; background: var(--blue-fill); }
  .red { color: var(--red); }
  .spin { flex: none; width: 20px; height: 20px; margin-right: 8px; border-radius: 50%; border: 2.5px solid var(--fill); border-top-color: var(--blue); animation: turn 0.9s linear infinite; }
  @keyframes turn { to { rotate: 1turn; } }
  .cmd { width: 100%; text-align: left; }
  .cmd code { flex: 1; min-width: 0; font-size: 14px; overflow-wrap: anywhere; user-select: text; }
  .under { margin: 8px 16px 0; }
</style>
