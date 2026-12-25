<script lang="ts">
  // A place to write a program. Tab indents; after Escape it leaves the box, as it does everywhere else.
  let { value = $bindable(), label, placeholder = '', rows = 14 }: { value: string; label: string; placeholder?: string; rows?: number } = $props();
  let away = false;
  function key(e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
    if (e.key === 'Escape') { away = true; return; }
    if (e.key !== 'Tab' || away || e.shiftKey || e.isComposing) { away = false; return; }
    e.preventDefault();
    const a = e.currentTarget, at = a.selectionStart;
    a.setRangeText('  ', at, a.selectionEnd, 'end');
    value = a.value;
  }
</script>

<textarea class="code" {rows} bind:value aria-label={label} {placeholder} spellcheck="false" autocapitalize="off" autocomplete="off" wrap="off" onkeydown={key}></textarea>

<style>
  textarea { display: block; width: 100%; padding: 14px 16px; border: 0; outline: none; background: transparent; color: var(--label); font-size: 14px; line-height: 1.55; resize: vertical; tab-size: 4; white-space: pre; overflow: auto; }
  @media (max-width: 879px) { textarea { font-size: 16px; } }
</style>
