<script lang="ts">
  import { t } from './i18n.svelte';
  import type * as Md from './md';
  import Icon from './Icon.svelte';
  import { flip, page } from './page.svelte';
  type T = Md.T;
  let { text }: { text: string } = $props();
  // Only the pages that show Markdown load the parser. Until it is there the words stand as they were typed.
  let m = $state.raw<typeof Md | null>(null);
  import('./md').then((x) => (m = x), () => {});
  const tokens = $derived.by(() => { try { return m?.parse(text) ?? null; } catch { return null; } });
  let broken = $state<Record<string, true>>({});
  const DEEP = 12, SILENT = ['space', 'def', 'checkbox'];
</script>

{#snippet kids(x: any, d: number)}{#if x.tokens && d < DEEP}{#each x.tokens as k}{@render one(k, d + 1)}{/each}{:else}{m!.plain(x.text ?? x.raw ?? '')}{/if}{/snippet}
{#snippet one(x: any, d: number)}
  {#if x.type === 'paragraph'}<p>{@render kids(x, d)}</p>
  {:else if x.type === 'heading'}<svelte:element this={`h${Math.min(6, x.depth + 2)}`} class={`t${Math.min(4, x.depth)}`}>{@render kids(x, d)}</svelte:element>
  {:else if x.type === 'strong'}<strong>{@render kids(x, d)}</strong>
  {:else if x.type === 'em'}<em>{@render kids(x, d)}</em>
  {:else if x.type === 'del'}<del>{@render kids(x, d)}</del>
  {:else if x.type === 'codespan'}<code class="code">{x.text}</code>
  {:else if x.type === 'code'}<pre class="code"><code>{x.text}</code></pre>
  {:else if x.type === 'br'}<br />
  {:else if x.type === 'hr'}<hr />
  {:else if x.type === 'blockquote'}<blockquote>{@render kids(x, d)}</blockquote>
  {:else if x.type === 'list'}<svelte:element this={x.ordered ? 'ol' : 'ul'} start={x.ordered && x.start !== 1 ? x.start : undefined}>{#each x.items as i}<li class={{ task: i.task }}>{#if i.task}<span class="box" aria-hidden="true">{i.checked ? '☑' : '☐'}</span>{/if}{@render kids(i, d)}</li>{/each}</svelte:element>
  {:else if x.type === 'table'}<div class="wide"><table><thead><tr>{#each x.header as h, i}<th style:text-align={x.align[i]}>{@render kids(h, d)}</th>{/each}</tr></thead><tbody>{#each x.rows as r}<tr>{#each r as h, i}<td style:text-align={x.align[i]}>{@render kids(h, d)}</td>{/each}</tr>{/each}</tbody></table></div>
  {:else if x.type === 'link' && m!.toPage(x.href)}{#if page.here}<button type="button" class="to" onclick={() => flip.to(true)}><Icon icon="globe" size={14} />{@render kids(x, d)}</button>{:else}{@render kids(x, d)}{/if}
  {:else if x.type === 'link'}{const u = $derived(m!.link(x.href))}{#if u}<a href={u} target="_blank" rel="noopener noreferrer nofollow">{@render kids(x, d)}</a>{:else}{@render kids(x, d)}{/if}
  {:else if x.type === 'image'}{const u = $derived(m!.picture(x.href))}{#if u && !broken[u]}<img src={u} alt={x.text} title={x.title} loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror={() => (broken[u] = true)} />{:else}<span class="lost">{t('图片没加载出来')}{x.text ? ` · ${x.text}` : ''}</span>{/if}
  {:else if x.type === 'text'}{@render kids(x, d)}
  {:else if !SILENT.includes(x.type)}{x.type === 'escape' ? x.text : x.raw ?? ''}{/if}
{/snippet}

<div class={['md copy', { raw: !tokens }]}>{#if tokens}{#each tokens as x}{@render one(x, 0)}{/each}{:else}{text}{/if}</div>

<style>
  .md { line-height: 1.6; overflow-wrap: anywhere; }
  .raw { white-space: pre-wrap; }
  .md > :global(:first-child) { margin-top: 0; }
  .md > :global(:last-child) { margin-bottom: 0; }
  p, ul, ol, pre, blockquote, .wide { margin: 0 0 12px; }
  h3, h4, h5, h6 { margin: 20px 0 8px; line-height: 1.3; font-weight: 700; font-size: 17px; }
  .t1 { font-size: 22px; } .t2 { font-size: 20px; } .t3 { font-size: 18px; }
  ul, ol { padding-left: 1.5em; }
  li { margin: 4px 0; }
  li > :global(:is(ul, ol)) { margin-bottom: 0; }
  .task { list-style: none; margin-left: -1.4em; }
  .box { margin-right: 6px; }
  code { padding: 2px 5px; border-radius: 6px; font-size: 0.88em; background: var(--fill); }
  pre { padding: 12px 14px; border-radius: 12px; overflow-x: auto; font-size: 14px; line-height: 1.5; background: var(--fill); }
  pre code { padding: 0; font-size: inherit; background: none; white-space: pre; }
  blockquote { padding-left: 12px; border-left: 3px solid var(--label3); color: var(--label2); }
  hr { margin: 18px 0; border: 0; border-top: 0.5px solid var(--sep); }
  a { color: var(--blue); }
  .to { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 12px; border-radius: 16px; font-size: 15px; font-weight: 600; vertical-align: middle; background: var(--fill); }
  img { display: inline-block; vertical-align: middle; max-width: 100%; max-height: 70vh; border-radius: 10px; }
  .lost { display: inline-block; padding: 6px 12px; border-radius: 10px; font-size: 14px; color: var(--label2); background: var(--fill); }
  .wide { overflow-x: auto; }
  table { border-collapse: collapse; font-size: 15px; }
  th, td { padding: 7px 12px; border: 0.5px solid var(--sep); text-align: left; }
  th { background: var(--fill); }
</style>
