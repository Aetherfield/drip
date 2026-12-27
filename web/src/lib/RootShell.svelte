<script lang="ts">
  // Commands as root on a judge machine. Signed here with the key that judge.sh showed; Drip only passes them on.
  import { t, locale } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { api } from './api';
  let { id, again }: { id: string; /** judge.sh has to be run there once more. */ again: boolean } = $props();
  type Order = { id: string; cmd: string; out: string; code: number | null; state: 'queued' | 'running' | 'done' | 'stopped' | 'late' | 'lost'; at: string };
  let items = $state<Order[]>([]), cmd = $state(''), key = $state(''), typed = $state(''), msg = $state(''), busy = $state(false);
  const slot = $derived(`drip-root:${id}`), AGAIN = `set -o pipefail; curl -fsSL ${location.origin}/judge.sh | sh`;
  const live = $derived(items.some((o) => o.state === 'queued' || o.state === 'running'));
  const load = async () => { try { items = (await api<{ items: Order[] }>(`/admin/judges/${id}/shell`)).items; } catch { msg = t('没连上，刷新再试'); } };
  onMount(() => {
    try { key = localStorage.getItem(slot) ?? ''; } catch {}
    load(); const h = setInterval(() => { if (live && document.visibilityState === 'visible') load(); }, 2000);
    return () => clearInterval(h);
  });
  function keep() { const k = typed.trim().toLowerCase(); if (!/^[0-9a-f]{32}$/.test(k)) { msg = t('钥匙是 32 位的，机器装完时显示过'); return; } key = k; typed = msg = ''; try { localStorage.setItem(slot, k); } catch {} }
  function forget() { key = ''; try { localStorage.removeItem(slot); } catch {} }
  async function run(line: string) {
    if (busy || !line.trim() || !key) return;
    busy = true; msg = '';
    try {
      const o = { id: crypto.randomUUID(), at: Date.now(), cmd: line }, u = new TextEncoder();
      const k = await crypto.subtle.importKey('raw', u.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const mac = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, u.encode(`drip-root\n${o.id}\n${o.at}\n${o.cmd}`)))].map((x) => x.toString(16).padStart(2, '0')).join('');
      await api(`/admin/judges/${id}/shell`, { body: { ...o, mac } });
      if (line === cmd) cmd = '';
      await load();
    } catch { msg = t('没成功，再试一次'); } finally { busy = false; }
  }
  const stop = async (o: Order) => { try { await api(`/admin/judges/${id}/shell`, { body: { stop: o.id } }); await load(); } catch { msg = t('没成功，再试一次'); } };
  const SAID = $derived<Record<string, string>>({ queued: t('等机器来拿'), running: t('在跑'), stopped: t('停掉了'), late: t('机器没来拿，没执行'), lost: t('没消息了，可能断线或重启了') });
  const when = (s: string) => new Date(s).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
</script>

<div class="shell">
  {#if !key}
    <form class="line" onsubmit={(e) => { e.preventDefault(); keep(); }}><input bind:value={typed} placeholder={t('这台机器的钥匙')} aria-label={t('这台机器的钥匙')} autocomplete="off" autocapitalize="off" spellcheck="false" /><button class="small go" disabled={!typed.trim()}>{t('记住')}</button></form>
    <p class="footnote">{t('装的时候机器显示过，只记在这个浏览器里。忘了就在机器上看 /etc/drip-judge/root-key。')}</p>
  {:else}
    <form class="line" onsubmit={(e) => { e.preventDefault(); run(cmd); }}><textarea bind:value={cmd} rows="2" placeholder={t('命令')} aria-label={t('命令')} autocomplete="off" autocapitalize="off" spellcheck="false" onkeydown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); run(cmd); } }}></textarea><button class="small go" disabled={busy || !cmd.trim()}>{t('执行')}</button></form>
    <div class="line"><button class={['small', { go: again }]} disabled={busy} onclick={() => run(AGAIN)}>{t('重跑安装')}</button><button class="small" onclick={forget}>{t('忘掉钥匙')}</button></div>
    <p class="footnote">{t('命令会记在后台日志里，别写密码。')}</p>
  {/if}
  {#if msg}<p class="footnote red" role="status">{msg}</p>{/if}
  {#each items as o (o.id)}
    <div class="order"><div class="line"><code class="code cmd">{o.cmd}</code><span class={['footnote', { red: o.state === 'lost' || o.state === 'late' || !!o.code }]}>{SAID[o.state] ?? (o.code ? t('退出码 {0}', o.code) : t('好了'))} · {when(o.at)}</span>{#if o.state === 'queued' || o.state === 'running'}<button class="small" onclick={() => stop(o)}>{t('停')}</button>{/if}</div>
      {#if o.out}<pre class="code" {@attach (e) => { void o.out; e.scrollTop = e.scrollHeight; }}>{o.out}</pre>{/if}</div>
  {/each}
</div>

<style>
  .shell { display: flex; flex-direction: column; gap: 10px; padding: 4px 16px 16px; }
  .line { display: flex; align-items: center; gap: 8px; }
  input, textarea { flex: 1; min-width: 0; padding: 10px 12px; border: 0; border-radius: 12px; background: var(--fill); font: 16px/1.4 ui-monospace, Menlo, Consolas, monospace; resize: vertical; }
  .small { flex: none; min-height: 36px; padding: 0 14px; border-radius: 18px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .go { color: #fff; background: var(--blue-fill); } .small:disabled { opacity: 0.4; }
  .order { display: flex; flex-direction: column; gap: 6px; } .cmd { flex: 1; min-width: 0; font-size: 14px; overflow-wrap: anywhere; }
  pre { margin: 0; padding: 10px 12px; max-height: 280px; overflow: auto; border-radius: 12px; background: #0b0f16; color: #dbe4ee; font-size: 12px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; user-select: text; }
  p { margin: 0; } .red { color: var(--red); }
</style>
