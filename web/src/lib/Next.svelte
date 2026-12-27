<script lang="ts">
  // Under a 红包 that is gone: what else can be had, and word of the next one. So that whoever came late has somewhere to go.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { unfold } from './motion';
  import { api, avatar, unitOf, type SquareItem } from './api';
  import Amount from './Amount.svelte';
  import { session } from './state.svelte';
  import Bell from './Bell.svelte';
  let { code, soon = false }: { code: string; /** It went while a room full of people looked on: they do not all ask at once. */ soon?: boolean } = $props();
  /** The 站长 gets no letters from his own account: then there is no switch, and with nothing else to be had, nothing here. */
  const bell = $derived(!!session.me && (!session.me.user || !!session.me.letters));
  let items = $state<SquareItem[] | null>(null);
  onMount(() => {
    const w = setTimeout(async () => { try { items = (await api<{ items: SquareItem[] }>(`/next?not=${code}`)).items; } catch { items = []; } }, soon ? 400 + Math.random() * 2000 : 0);
    return () => clearTimeout(w);
  });
</script>

{#if items && (items.length || bell)}
  <section class="next" transition:slide={unfold()}>
    <h2 class="section-head">{items.length ? t('还能抢的') : t('现在没有别的能抢')}</h2>
    <div class="group">
      {#each items as it (it.code)}
        <a class="row" href="/r/{it.code}">
          {#if avatar(it.avatar ?? null, 64)}<img src={avatar(it.avatar!, 64)} alt="" width="32" height="32" />{:else}<span class="ph">{it.sender[0]}</span>{/if}
          <span class="grow"><span class="one">{it.title}</span><span class="footnote one">{it.sender} · {it.kind === 'code' ? t('比代码') : it.kind === 'riddle' ? t('判定器') : t('还剩 {0} / {1} 份', it.left, it.count)}{it.hasPassword ? ` · ${t('要口令')}` : ''}</span></span>
          <Amount value={it.pool ?? it.total} unit={unitOf(it)} />
        </a>
      {/each}
      <Bell />
    </div>
  </section>
{/if}

<style>
  .next { width: min(420px, 100%); margin: 0 auto 24px; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  img, .ph { flex: none; width: 32px; height: 32px; border-radius: 50%; }
  .ph { display: grid; place-items: center; background: var(--fill); color: var(--label2); }
</style>
