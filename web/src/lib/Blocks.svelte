<script lang="ts">
  // 黑名单: who cannot grab my 红包.
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { t } from './i18n.svelte';
  import { unfold } from './motion';
  import { api, ApiError, avatar } from './api';

  type B = { id: number; username: string; avatar: string | null };
  let items = $state<B[] | null>(null);
  let name = $state('');
  let busy = $state(false);
  let msg = $state('');
  const load = async () => { items = (await api<{ items: B[] }>('/blocks')).items; };
  onMount(() => { load().catch(() => {}); });

  // Who it could be, while typing.
  let hits = $state<B[]>([]);
  $effect(() => {
    const q = name.trim().replace(/^@/, '');
    if ([...q].length < 2) { hits = []; return; }
    const h = setTimeout(async () => { try { const r = await api<{ items: B[] }>(`/users?q=${encodeURIComponent(q)}`); if (name.trim().replace(/^@/, '') === q) hits = r.items; } catch {} }, 200);
    return () => clearTimeout(h);
  });

  async function add(e?: SubmitEvent) {
    e?.preventDefault();
    if (busy || !name.trim()) return;
    busy = true; msg = '';
    try { await api('/blocks', { body: { username: name.trim() } }); name = ''; await load(); }
    catch (x) {
      const c = x instanceof ApiError ? x.code : '';
      msg = c === 'missing' ? t('没找到这个人。没登录过 Drip 的人本来就抢不了') : c === 'self' ? t('这是你自己') : c === 'too_many' ? t('最多 200 个') : t('没连上，再试一次');
    } finally { busy = false; }
  }
  async function off(b: B) {
    busy = true; msg = '';
    try { await api(`/blocks/${b.id}`, { method: 'DELETE', body: {} }); items = items!.filter((x) => x.id !== b.id); }
    catch { msg = t('没连上，再试一次'); } finally { busy = false; }
  }
</script>

{#if items}
  <h2 class="section-head">{t('黑名单')}</h2>
  <div class="group">
    {#each items as b (b.id)}
      <div class="row" transition:slide={unfold()}>
        {#if avatar(b.avatar, 64)}<img class="av" src={avatar(b.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}
        <span class="grow">{b.username}</span>
        <button class="small" disabled={busy} onclick={() => off(b)}>{t('移出')}</button>
      </div>
    {/each}
    <form class="row line" onsubmit={add}>
      <input bind:value={name} maxlength="60" placeholder={t('搜用户名')} aria-label={t('LINUX DO 用户名')} autocomplete="off" autocapitalize="off" spellcheck="false" />
      <button class="small" disabled={busy || !name.trim()}>{t('拉黑')}</button>
    </form>
    {#each hits as h (h.id)}
      <button class="row line hit" disabled={busy} onclick={() => { name = h.username; hits = []; add(); }}>
        {#if avatar(h.avatar, 64)}<img class="av" src={avatar(h.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}
        <span class="grow">{h.username}</span><span class="do">{t('拉黑')}</span>
      </button>
    {/each}
  </div>
  <p class="footnote under" role="status">{msg || t('他们抢不了你的红包，页面上只会说「抢不了」。')}</p>
{/if}

<style>
  .av { width: 32px; height: 32px; border-radius: 50%; background: var(--fill); flex: none; }
  .grow { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  form input { flex: 1; min-width: 0; min-height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; }
  .hit { width: 100%; text-align: left; }
  .do { color: var(--red); font-size: 15px; font-weight: 600; }
  .small:disabled { opacity: 0.4; }
  .line:not(:first-child) { box-shadow: inset 0 0.5px 0 var(--sep); }
  .under { margin: 8px 16px 0; }
</style>
