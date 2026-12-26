<script lang="ts">
  // 邀请, with the server behind it.
  import { onMount } from 'svelte';
  import { api } from './api';
  import Invites, { type Invite } from './Invites.svelte';
  import type { Look } from './card';
  let { head }: { head?: string } = $props();
  let may = $state<{ look: Look; left: number | null }[]>([]), items = $state<Invite[]>([]);
  async function load() { const r = await api<{ may: typeof may; items: Invite[] }>('/invites'); may = r.may; items = r.items; }
  onMount(() => { load().catch(() => {}); });
</script>

{#if may.length || items.length}
  {#if head}<h2 class="section-head">{head}</h2>{/if}
  <Invites looks={may.map((m) => m.look)} left={Object.fromEntries(may.map((m) => [m.look, m.left]))} list={items}
    onmake={async (v) => { const x = await api<Invite>('/invites', { body: v }); await load(); return x; }}
    onmove={async (id, minutes) => { try { await api(`/invites/${id}/time`, { body: { minutes } }); } finally { await load(); } }}
    onend={async (id) => { try { await api(`/invites/${id}/end`, { body: {} }); } finally { await load(); } }} />
{/if}
