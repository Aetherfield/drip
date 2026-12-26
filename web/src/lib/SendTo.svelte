<script lang="ts">
  // 💧 to one person, by card number or by name.
  import { slide } from 'svelte/transition';
  import { t } from './i18n.svelte';
  import { shake, unfold } from './motion';
  import { api, ApiError, avatar, toCents } from './api';
  import { session } from './state.svelte';
  let { ondone }: { ondone: () => void } = $props();
  type P = { id: number; username: string; avatar: string | null };
  let q = $state(''), to = $state<P | null>(null), hits = $state<P[]>([]), none = $state(false), amount = $state(''), remark = $state(''), busy = $state(false), msg = $state(''), button = $state<HTMLButtonElement>();
  /** The same try sent twice is one transfer. */
  let no = crypto.randomUUID();
  const digits = $derived(q.replace(/[\s-]/g, '')), byNumber = $derived(/^0254\d*$/.test(digits));
  $effect(() => {
    const s = q.trim().replace(/^@/, ''), n = digits;
    none = false; hits = [];
    if (to || (byNumber ? n.length !== 12 : [...s].length < 2)) return;
    let off = false;
    const h = setTimeout(async () => {
      try {
        if (byNumber) { const p = await api<P>(`/card/${n}`); if (!off) to = p; }
        else { const r = await api<{ items: P[] }>(`/users?q=${encodeURIComponent(s)}`); if (!off) { hits = r.items; none = !r.items.length; } }
      } catch (e) { if (!off && e instanceof ApiError && e.status === 404) none = true; }
    }, 220);
    return () => { off = true; clearTimeout(h); };
  });
  const cents = $derived(toCents(amount)), short = $derived(cents > toCents(session.me?.balance ?? '0'));
  const ERR: Record<string, string> = { balance: t('雨额不够'), held: t('有一部分雨额因为争议冻结了'), frozen: t('有争议没还清，先不能转'), banned: t('你的号被封了，不能转'), self: t('不能转给自己'), missing: t('没找到这个人') };
  async function send() {
    if (busy || !to || !(cents > 0) || short) return;
    busy = true; msg = '';
    try {
      const r = await api<{ balance: string }>('/transfer', { body: { to: to.id, amount: amount.trim(), remark: remark.trim(), no } });
      if (session.me) session.me.balance = r.balance;
      ondone();
    } catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || t('没连上。再点一次不会多转'); shake(button); if (e instanceof ApiError && e.status < 500) no = crypto.randomUUID(); }
    finally { busy = false; }
  }
</script>

<form onsubmit={(e) => { e.preventDefault(); send(); }}>
  <div class="group">
    {#if to}<button type="button" class="row" onclick={() => { to = null; q = ''; }}>
        {#if avatar(to.avatar, 64)}<img class="av" src={avatar(to.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}<span class="grow">@{to.username}</span><span class="footnote">{t('换一个')}</span></button>
    {:else}<label class="row"><span>{t('给谁')}</span><input bind:value={q} maxlength="60" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder={t('卡号或用户名')} /></label>
      {#each hits as p (p.id)}<button type="button" class="row" transition:slide={unfold()} onclick={() => (to = p)}>{#if avatar(p.avatar, 64)}<img class="av" src={avatar(p.avatar, 64)} alt="" />{:else}<span class="av"></span>{/if}<span class="grow">@{p.username}</span></button>{/each}{/if}
    <label class="row"><span>{t('转多少')}</span><input class="num" inputmode="decimal" bind:value={amount} placeholder="0.00" /></label>
    <label class="row"><span>{t('留言')}</span><input bind:value={remark} maxlength="60" placeholder={t('可以不写')} /></label>
  </div>
  <button class="btn btn-dark" bind:this={button} disabled={busy || !to || !(cents > 0) || short}>{busy ? t('在转…') : short ? t('雨额不够') : to ? t('转给 @{0}', to.username) : t('转账')}</button>
  <p class={['footnote', { bad: !!msg }]} role="status">{msg || (none && !to ? (byNumber ? t('没有这个卡号') : t('没找到这个人，对方要登录过 Drip')) : t('马上到，不能撤回。'))}</p>
</form>

<style>
  .row > input { flex: 1; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; }
  .av { flex: none; width: 30px; height: 30px; border-radius: 50%; background: var(--fill); } .grow { flex: 1; min-width: 0; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .btn { width: 100%; margin-top: 14px; } p { margin: 10px 16px 0; } .bad { color: var(--red); }
</style>
