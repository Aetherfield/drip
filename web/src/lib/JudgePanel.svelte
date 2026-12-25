<script lang="ts">
  // The machines that judge 比代码. A new one shows four digits; the same four stand here until it is let in.
  import { t, locale } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import Tile from './Tile.svelte';
  import Icon from './Icon.svelte';
  import { api } from './api';
  import { unfold } from './motion';
  type J = { id: string; name: string; pair: string | null; online: boolean; seenAt: string | null; done: number };
  let v = $state<{ waiting: number; items: J[] } | null>(null);
  let msg = $state(''), sure = $state(''), copied = $state(false);
  const load = async () => { try { v = await api('/admin/judges'); msg = ''; } catch { if (!v) msg = t('没连上，刷新再试'); } };
  onMount(() => { load(); const h = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 4000); return () => clearInterval(h); });
  async function set(j: J, on: boolean) {
    if (!on && sure !== j.id) { sure = j.id; setTimeout(() => (sure = ''), 4000); return; }
    sure = '';
    try { await api(`/admin/judges/${j.id}`, { body: { on } }); } catch { msg = t('没成功，再试一次'); }
    load();
  }
  const CMD = `curl -fsSL ${location.origin}/judge.sh | sudo sh`;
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
      {/each}
    </div>
    <p class="footnote under">{v.waiting ? t('有 {0} 份在等', v.waiting) : t('没有在等的')}</p>
  {/if}
  <h2 class="section-head">{t('加一台')}</h2>
  <div class="group"><button class="row cmd" onclick={copy}><code class="code">{CMD}</code><Icon icon={copied ? 'check' : 'link'} size={16} /></button></div>
  <p class="footnote under">{copied ? t('复制了') : t('Ubuntu 24.04，跑完把四位数跟这里对上。再跑一遍就是更新。没有机器在线时，发不了比赛。')}</p>
{/if}
{#if msg}<p class="footnote under red" role="status">{msg}</p>{/if}

<style>
  .group, .under { max-width: 560px; }
  .first { margin-top: 12px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .pair { font-size: 22px; letter-spacing: 0.06em; }
  @media (max-width: 560px) { .fresh { flex-wrap: wrap; } .fresh .grow { flex-basis: calc(100% - 60px); } .fresh .pair { margin: 0 auto 0 44px; } }
  .small { flex: none; min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .go { color: #fff; background: var(--blue); }
  .red { color: var(--red); }
  .cmd { width: 100%; text-align: left; }
  .cmd code { flex: 1; min-width: 0; font-size: 14px; overflow-wrap: anywhere; user-select: text; }
  .under { margin: 8px 16px 0; }
</style>
