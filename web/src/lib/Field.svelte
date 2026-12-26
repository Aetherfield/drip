<script lang="ts" module>
  /** More than this in a text box, and the browser takes seconds over every key. */
  export function heavy(s: string): boolean {
    if (s.length > 20_000) return true;
    let n = 0;
    for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) if (++n > 500) return true;
    return false;
  }
</script>

<script lang="ts">
  // One side of a test. What is long is never put into a text box: its beginning is shown, and its size.
  import { t, locale } from './i18n.svelte';
  import { bytesOf } from './contest';
  let { value = $bindable(), label, placeholder }: { value: string; label: string; placeholder: string } = $props();
  const big = $derived(heavy(value));
  const lines = $derived.by(() => { if (!big) return 0; let n = value.endsWith('\n') ? 0 : 1; for (let i = value.indexOf('\n'); i >= 0; i = value.indexOf('\n', i + 1)) n++; return n; });
  const head = $derived(big ? value.slice(0, 600).split('\n').slice(0, 5).map((l) => l.slice(0, 80)).join('\n') : '');
  const size = $derived.by(() => { if (!big) return ''; const b = bytesOf(value); return b < 1e6 ? `${Math.ceil(b / 1e3)} KB` : `${(b / 1e6).toFixed(1)} MB`; });
  function paste(e: ClipboardEvent & { currentTarget: HTMLTextAreaElement }) {
    const s = e.clipboardData?.getData('text/plain') ?? '';
    if (!heavy(s)) return;
    e.preventDefault();
    const a = e.currentTarget;
    value = (value.slice(0, a.selectionStart) + s + value.slice(a.selectionEnd)).replace(/\r\n?/g, '\n');
  }
</script>

{#if big}
  <div class="big" role="group" aria-label={label}><pre class="code">{head}{'\n'}…</pre><span class="footnote num">{t('{0} 行', lines.toLocaleString(locale()))} · {size}</span><button type="button" onclick={() => (value = '')}>{t('换掉')}</button></div>
{:else}
  <textarea class="code" rows="3" bind:value aria-label={label} {placeholder} spellcheck="false" autocapitalize="off" onpaste={paste}></textarea>
{/if}

<style>
  textarea { display: block; width: 100%; min-width: 0; padding: 14px 16px; border: 0; outline: none; background: transparent; color: var(--label); font-size: 14px; line-height: 1.5; resize: vertical; white-space: pre; }
  @media (max-width: 879px) { textarea { font-size: 16px; } }
  .big { min-width: 0; padding: 14px 16px; }
  pre { margin: 0 0 8px; font-size: 14px; line-height: 1.5; overflow: hidden; color: var(--label2); }
  .num { display: block; }
  button { min-height: 32px; margin-top: 8px; padding: 0 13px; border-radius: 16px; background: var(--fill); font-size: 14px; font-weight: 600; }
</style>
