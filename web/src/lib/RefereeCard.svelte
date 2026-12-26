<script lang="ts">
  // One 判定器 among others.
  import { t } from './i18n.svelte';
  import Icon from './Icon.svelte';
  import { avatar } from './api';
  import type { Referee } from './riddle';
  let { r, onpick }: { r: Referee; /** Picked for a 红包, in place of its page being opened. */ onpick?: () => void } = $props();
</script>

{#snippet inner()}
  <span class="top"><b>{r.name}</b>{#if r.picked}<span class="tag star">{t('精选')}</span>{/if}{#if r.down}<span class="tag bad">{t('被下架')}</span>{:else if !r.listed}<span class="tag">{t('只有我能用')}</span>{/if}</span>
  <span class="about">{r.about || t('没写说明')}</span>
  <span class="foot"><span class="who">{#if avatar(r.author.avatar, 64)}<img src={avatar(r.author.avatar, 64)} alt="" width="20" height="20" />{/if}{r.author.username}</span><span>{r.used ? t('发过 {0} 个 · 玩过 {1} 次', r.used, r.judged) : t('还没用过')}</span></span>
  {#if r.page || r.takes === 'code'}<span class="mark" aria-hidden="true"><Icon icon={r.page ? 'grid' : 'terminal'} size={16} /></span>{/if}
{/snippet}
{#if onpick}<button type="button" class="pane one" onclick={onpick}>{@render inner()}</button>{:else}<a class="pane one" href="/judges/{r.id}">{@render inner()}</a>{/if}

<style>
  .one { display: flex; flex-direction: column; gap: 6px; width: 100%; min-height: 128px; padding: 16px 18px 14px; border-radius: 22px; text-align: left; transition: transform 0.35s cubic-bezier(0.3, 1.5, 0.4, 1); }
  @media (hover: hover) { .one:hover { transform: translateY(-2px); } } .one:active { transform: scale(0.98); }
  .top { display: flex; align-items: center; gap: 8px; padding-right: 26px; font-size: 18px; } b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag { flex: none; padding: 2px 8px; border-radius: 9px; font-size: 12px; font-weight: 600; color: var(--label2); background: var(--fill); } .star { color: #7a4310; background: #f6d592; } .bad { color: #fff; background: var(--red); }
  .about { font-size: 15px; line-height: 21px; color: var(--label2); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: auto; font-size: 13px; color: var(--label2); } .who { display: flex; align-items: center; gap: 6px; min-width: 0; } img { border-radius: 50%; }
  .mark { position: absolute; top: 18px; right: 18px; color: var(--label3); }
</style>
