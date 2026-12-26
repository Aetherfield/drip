<script lang="ts">
  // The page a game brought along, in its cage (worker/frame.ts). All it can do is talk to us.
  import { onMount, untrack } from 'svelte';
  let { page, me, pot, onsend, onerror, hidden = false, full = false }: { page: string; me: { id: number; name: string } | null; /** In 💧. */ pot: number; onsend: (d: unknown) => void; onerror?: (s: string) => void; hidden?: boolean; full?: boolean } = $props();
  let frame = $state<HTMLIFrameElement>(), height = $state(420), up = $state(false);
  let wait: unknown[] = [];
  const post = (m: object) => frame?.contentWindow?.postMessage(m, '*');
  export function hear(d: unknown) { up ? post({ d }) : wait.push(d); }
  onMount(() => {
    const f = (e: MessageEvent) => {
      if (!frame || e.source !== frame.contentWindow || typeof e.data !== 'object' || !e.data) return;
      const m = e.data as { frame?: 1; send?: unknown; height?: number; error?: string };
      if (m.frame) { up = true; }
      else if ('send' in m) onsend(m.send);
      else if (typeof m.height === 'number' && m.height > 0) height = Math.min(900, Math.max(200, Math.ceil(m.height)));
      else if (typeof m.error === 'string') onerror?.(m.error.slice(0, 300));
    };
    addEventListener('message', f);
    return () => removeEventListener('message', f);
  });
  $effect(() => { if (up) { post({ page }); untrack(() => post({ me: $state.snapshot(me), pot })); for (const d of wait.splice(0)) post({ d }); } });
  $effect(() => { if (up) post({ pot }); });
</script>

<iframe class={{ hidden, full }} title="game" bind:this={frame} src="/api/games/frame" sandbox="allow-scripts allow-forms allow-pointer-lock" style:height={full || hidden ? undefined : `${height}px`} referrerpolicy="no-referrer"></iframe>

<style>
  iframe { display: block; width: 100%; border: 0; background: var(--bg); transition: height 0.35s cubic-bezier(0.3, 1, 0.4, 1); }
  .full { height: 100%; }
  .hidden { position: absolute; width: 0; height: 0; visibility: hidden; }
</style>
