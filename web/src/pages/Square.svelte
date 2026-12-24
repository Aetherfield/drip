<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { onMount } from 'svelte';
  import Amount from '../lib/Amount.svelte';
  import Icon from '../lib/Icon.svelte';
  import { api, avatar, type SquareItem } from '../lib/api';
  import Oops_ from '../lib/Oops.svelte';
  import { oopsOf, type Oops } from '../lib/oops';

  let items = $state<SquareItem[] | null>(null);
  let bad = $state<Oops | null>(null);
  const load = async () => { try { items = (await api<{ items: SquareItem[] }>('/square')).items; } catch (e) { bad = oopsOf(e); } };
  onMount(load);
  const waits = (it: SquareItem) => +new Date(it.openAt) > Date.now();
  /** Those that can still be opened come first. */
  const shown = $derived(items && [...items.filter((x) => x.left > 0), ...items.filter((x) => x.left === 0)]);
</script>

{#if bad}
  <Oops_ oops={bad} retry={() => { bad = null; load(); }} />
{:else}
<main class="page broad">
  <h1 class="large-title">{t('广场')}</h1>
  <p class="footnote">{t('发红包时打开「出现在广场」的才会在这里。')}</p>
  {#if shown?.length}
    <div class="list">
      {#each shown as it, i (it.code)}
        <a class={['env rise', { done: it.left === 0 }]} style="--i:{Math.min(i, 12)}" href="/r/{it.code}">
          <span class="flap"></span>
          <span class="who">{#if avatar(it.avatar ?? null, 64)}<img src={avatar(it.avatar!, 64)} alt="" width="26" height="26" />{/if}<span class="one">{it.sender}</span>
            <span class="kind">{it.kind === 'lucky' ? t('拼手气') : t('均分')}{it.minLevel ? t(' · {0} 级以上', it.minLevel) : ''}</span></span>
          <span class="wish">{it.title}</span>
          <span class="coin" aria-hidden="true">{#if it.left === 0}<Icon icon="check" size={20} />{:else if waits(it)}<Icon icon="clock" size={22} />{:else if it.hasPassword}<Icon icon="lock" size={20} />{:else}{t('拆')}{/if}</span>
          <span class="foot"><Amount value={it.total} unit={it.currency} size={22} />
            <span class="left"><span>{it.left > 0 ? t('还剩 {0} / {1} 份', it.left, it.count) : t('抢完了')}</span><i><b style="transform: scaleX({(it.count - it.left) / it.count})"></b></i></span></span>
        </a>
      {/each}
    </div>
  {:else if !items}
    <div class="list" aria-busy="true">{#each [0, 1, 2] as i}<div class="bone" style="height: 196px; border-radius: 28px; opacity: {1 - i * 0.3}"></div>{/each}</div>
  {:else}
    <p class="subhead empty">{t('广场上暂时没有红包。')}</p>
    <a class="btn btn-dark" href="/send">{t('发一个')}</a>
  {/if}
</main>
{/if}

<style>
  .list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(300px, 100%), 1fr)); gap: 16px; margin-top: 20px; }
  /* A small envelope each: the same flap and coin as the one it opens into. */
  .env { position: relative; display: flex; flex-direction: column; height: 196px; padding: 16px 18px 14px; border-radius: 28px; overflow: hidden; color: #fff; background: linear-gradient(180deg, #b3241a 45%, #cf3024 78%, #c22a1f); box-shadow: 0 10px 26px light-dark(rgba(170, 30, 20, 0.2), rgba(0, 0, 0, 0.45)); transition: transform 0.4s cubic-bezier(0.3, 1.5, 0.4, 1), box-shadow 0.3s ease; }
  .env > * { position: relative; }
  .flap { position: absolute !important; inset: 0 0 auto; height: 66%; background: linear-gradient(180deg, #ee5145, #dc372b); clip-path: ellipse(98% 100% at 50% 0); }
  .who { display: flex; align-items: center; gap: 8px; font-size: 13px; }
  .who img { border-radius: 50%; }
  .one { font-weight: 600; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .kind { margin-left: auto; flex: none; opacity: 0.85; }
  .wish { margin: 10px 64px 0 0; font-size: 22px; line-height: 27px; font-weight: 700; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .coin { position: absolute !important; right: 20px; top: 66%; width: 58px; height: 58px; margin-top: -36px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 22px; font-weight: 700; color: #7a4310; background: radial-gradient(circle at 35% 28%, #ffeec4, #f3cf86 55%, #e2b25c); box-shadow: 0 6px 16px rgba(90, 10, 5, 0.4), inset 0 0 0 3px rgba(255, 255, 255, 0.35); transition: transform 0.5s cubic-bezier(0.3, 1.8, 0.4, 1); }
  .foot { margin-top: auto; display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; }
  .foot :global(.drop) { filter: brightness(0) invert(1); opacity: 0.92; }
  .left { flex: none; width: 104px; font-size: 12px; text-align: right; }
  .left i { display: block; height: 4px; margin-top: 5px; border-radius: 2px; overflow: hidden; background: rgba(255, 255, 255, 0.28); }
  .left b { display: block; height: 100%; border-radius: 2px; background: #ffe2a8; transform-origin: left; }
  .done { filter: saturate(0.35) brightness(0.92); }
  @media (hover: hover) { .env:hover { transform: translateY(-3px); box-shadow: 0 16px 36px light-dark(rgba(170, 30, 20, 0.3), rgba(0, 0, 0, 0.6)); } .env:hover .coin { transform: rotate(-14deg) scale(1.08); } }
  .env:active { transform: scale(0.975); }
  .empty { margin-top: 32px; color: var(--label2); }
</style>
