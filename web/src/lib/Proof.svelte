<script lang="ts">
  // 拼手气, worked out again in this browser: the same file as on the server (worker/draw.ts), from what the server has told.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import { untrack } from 'svelte';
  import { drawn, sealOf } from '../../../worker/draw';
  import type { Rule } from '../../../worker/money';
  import Icon from './Icon.svelte';
  import Tile from './Tile.svelte';
  import { api, demo, type Packet } from './api';
  import { unfold } from './motion';

  type Batch = { n: number; total: number; count: number; step: number; seal: string; seed: string | null; shares: { amount: number; who: string | null }[] | null };
  type Proof = { id: string; rule: string | null; spread: number | null; batches: Batch[] };
  let { p }: { p: Packet } = $props();
  const seals = $derived(p.seals ?? []), final = $derived(p.over || p.left === 0);
  let open = $state(false), x = $state<Proof | null>(null), busy = $state(false), bad = $state(''), all = $state(false);
  let said = $state<Record<number, 'ok' | 'seal' | 'amounts' | 'changed'>>({}), early = $state(false);

  // The seals as this browser first saw them, while there was still something to take. Whoever came later has only our word.
  const KEY = untrack(() => `drip.seal.${p.code}`);
  const seen = (): Record<string, string> => { if (demo.on) return Object.fromEntries((x?.batches ?? []).map((b) => [b.n, b.seal])); try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
  $effect(() => {
    if (demo.on || final || !seals.length) return;
    const had = seen(), more = seals.filter((s) => !(s.n in had));
    if (more.length) try { localStorage.setItem(KEY, JSON.stringify({ ...had, ...Object.fromEntries(more.map((s) => [s.n, s.seal])) })); } catch {}
  });
  // Another share taken, or more of them added: what may be told has changed.
  $effect(() => { p.left; p.over; seals.length; if (open) untrack(load); });
  async function load() { try { x = await api<Proof>(`/packets/${p.code}/proof`); bad = ''; } catch { bad = t('没连上，再试一次'); } }
  async function check() {
    if (busy) return;
    busy = true; bad = ''; await load();
    try {
      const had = seen(), out: typeof said = {};
      for (const b of x?.batches ?? []) {
        if (!b.seed || !b.shares) continue;
        const rule = (x!.rule === 'band' ? { name: 'band', spread: x!.spread } : { name: x!.rule ?? 'double' }) as Rule;
        const again = await drawn({ packet: x!.id, n: b.n, total: b.total, count: b.count, step: b.step, rule }, b.seed);
        out[b.n] = b.n in had && had[b.n] !== b.seal ? 'changed' : (await sealOf(x!.id, b.n, b.seed)) !== b.seal ? 'seal' : again.length !== b.shares.length || again.some((a, i) => a !== b.shares![i].amount) ? 'amounts' : 'ok';
      }
      said = out; early = !!x?.batches.length && x.batches.every((b) => b.n in had);
    } catch { bad = t('没算成，再试一次'); } finally { busy = false; }
  }
  const SAID = { ok: t('对上了：金额和顺序都跟封存的一样'), seal: t('对不上：种子和封存值不是一对'), amounts: t('对不上：金额不是这个种子算出来的'), changed: t('对不上：封存值跟你第一次打开时看到的不一样') };
  const ready = $derived(!!x?.batches.some((b) => b.seed)), shares = $derived(x?.batches.flatMap((b) => b.shares ?? []) ?? []);
  const money = (n: number) => (n / 100).toFixed(2);
</script>

{#if seals.length}
  <div class="group proof">
    <button class="row" aria-expanded={open} onclick={() => { open = !open; if (open) load(); }}><Tile icon="lock" tint="#30b0c7" /><span class="grow">{t('金额能自己核对')}<span class="footnote">{final ? t('种子公开了，点开重算一遍') : t('发出时就定死封好了，抢完公开种子')}</span></span><Icon icon={open ? 'up' : 'down'} size={14} /></button>
    {#if open}<div class="more" transition:slide={unfold()}>
      {#if x}
        {#each x.batches as b (b.n)}
          <span class="footnote head">{b.n ? t('第 {0} 次加注，{1} 份', b.n, b.count) : t('发出时的 {0} 份', b.count)}</span>
          <code class="code copy"><i>{t('封存值')}</i>{b.seal}</code>
          {#if b.seed}<code class="code copy"><i>{t('种子')}</i>{b.seed}</code>{:else}<span class="footnote">{t('这批还没抢完，种子先不公开')}</span>{/if}
          {#if said[b.n]}<p class={['said', { no: said[b.n] !== 'ok' }]} role="status"><Icon icon={said[b.n] === 'ok' ? 'check' : 'xmark'} size={12} />{SAID[said[b.n]]}</p>{/if}
        {/each}
        {#if ready}<button class="again" disabled={busy} onclick={check}>{busy ? t('在算…') : Object.keys(said).length ? t('再算一遍') : t('在这个浏览器里重算')}</button>{/if}
        {#if Object.keys(said).length}
          <p class="footnote">{early ? t('封存值跟你抢完之前看到的是同一个。') : t('你是后来才看到封存值的，它之前换没换过，这个浏览器证明不了。')}</p>
          <ol class="shares">{#each all ? shares : shares.slice(0, 12) as s, i}<li><span class="num">{i + 1}</span><b class="num">{money(s.amount)}</b><span class="who">{s.who ?? t('没人抢')}</span></li>{/each}</ol>
          {#if shares.length > 12 && !all}<button class="again" onclick={() => (all = true)}>{t('全部 {0} 份', shares.length)}</button>{/if}
        {/if}
        <p class="footnote">{t('能证明金额和先后从发出起就没改过。证明不了的是：站长有没有提前看过种子。')} <a href="https://github.com/Aetherfield/drip/blob/main/worker/draw.ts" target="_blank" rel="noopener">{t('算法')}</a></p>
      {:else if !bad}<div class="bone" style="height: 90px; border-radius: 12px"></div>{/if}
      {#if bad}<p class="footnote" role="status">{bad}</p>{/if}
    </div>{/if}
  </div>
{/if}

<style>
  .proof { margin-top: 20px; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; text-align: left; }
  .more { display: flex; flex-direction: column; gap: 6px; padding: 0 16px 14px; } .more p { margin: 4px 0; } .head:not(:first-child) { margin-top: 10px; }
  .code { font-size: 13px; line-height: 18px; overflow-wrap: anywhere; } .code i { font-style: normal; color: var(--label2); margin-right: 8px; user-select: none; }
  .said { display: flex; align-items: center; gap: 7px; font-size: 15px; font-weight: 600; color: light-dark(#1f8a3b, #30d158); } .said.no { color: var(--red); }
  .again { align-self: flex-start; min-height: 36px; margin: 6px 0 2px; padding: 0 16px; border-radius: 18px; background: var(--fill); font-size: 15px; font-weight: 600; }
  .shares { display: grid; grid-template-columns: repeat(auto-fill, minmax(136px, 1fr)); gap: 2px 14px; margin: 4px 0; padding: 0; list-style: none; font-size: 14px; line-height: 22px; } .shares li { display: flex; gap: 8px; min-width: 0; } .shares li > .num:first-child { min-width: 2ch; text-align: right; color: var(--label2); } .who { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--label2); }
  a { color: var(--blue); }
</style>
