<script lang="ts">
  // The form that the code of a 判定器 asks for. Every row says who will see what is in it.
  import { t } from './i18n.svelte';
  import { slide } from 'svelte/transition';
  import { unfold } from './motion';
  import Menu from './Menu.svelte';
  import Icon from './Icon.svelte';
  import { rowOf, shown, whenOf, type Form, type Param, type Problem } from './riddle';
  let { list, never, form = $bindable(), problems = [], hints = {}, warnings = {}, unit = '' }: { /** Of the amounts, if not 雨额. */ unit?: string; list: Param[]; never: string[]; form: Form; problems?: Problem[]; hints?: Record<string, string>; warnings?: Record<string, string> } = $props();
  const rows = $derived(shown(list, form));
  const bad = (k: string) => problems.find((p) => p.key === k)?.message;
  const hint = (p: Param) => hints[p.key] ?? p.options?.find((o: any) => o.value === form[p.key])?.hint ?? p.hint;
  /** Picking one may fill in others. */
  function pick(p: Param, v: string) {
    form[p.key] = v;
    const set = p.options.find((o: any) => o.value === v)?.set;
    if (set) for (const [k, x] of Object.entries(set)) { const q = list.find((y) => y.key === k); if (q) form[k] = q.type === 'money' ? ((x as number) / 100).toFixed(2) : q.type === 'switch' ? x : String(x); }
  }
  const wide = (p: Param) => p.type === 'textarea' || p.type === 'list' || p.type === 'table';
</script>

<div class="group">
  {#each rows as p (p.key)}
    {const w = $derived(whenOf(p, never))}
    <div class="item" transition:slide={unfold()}>
      <svelte:element this={p.type === 'choice' || p.type === 'table' ? 'div' : 'label'} class={['row', { tall: wide(p) }]}>
        <span class="k"><span>{p.label}{#if w !== 'now'}<span class={['when', w]}><Icon icon={w === 'end' ? 'clock' : 'lock'} size={10} />{w === 'end' ? t('结束后展示') : t('秘密')}</span>{/if}</span>
          {#if bad(p.key)}<span class="footnote bad" role="alert">{bad(p.key)}</span>{:else if warnings[p.key]}<span class="footnote warn">{warnings[p.key]}</span>{:else if hint(p)}<span class="footnote">{hint(p)}</span>{/if}{#if p.type === 'key'}<span class="footnote">{t('加密存，只发给 {0}。写判定器的人看不到，红包结束就删', typeof p.to === 'string' ? new URL(p.to).host : t('你填的地址'))}</span>{/if}{#if p.guide}<a class="footnote guide" href={p.guide} target="_blank" rel="noopener noreferrer">{t('怎么弄')}</a>{/if}</span>
        {#if p.type === 'switch'}<input type="checkbox" class="switch" bind:checked={form[p.key]} />
        {:else if p.type === 'choice'}<Menu label={p.label} bind:value={() => form[p.key], (v) => pick(p, v)} options={p.options.map((o: any) => [o.value, o.label] as const)} />
        {:else if p.type === 'textarea' || p.type === 'list'}<textarea rows={p.type === 'list' ? 4 : 3} bind:value={form[p.key]} placeholder={p.type === 'list' ? t('一行一个') : ''}></textarea>
        {:else if p.type === 'table'}
          <div class="table">{#each form[p.key] as r, i (r)}<div class="line" transition:slide={unfold()}>{#each p.columns as c (c.key)}<input bind:value={r[c.key]} placeholder={c.label} aria-label={c.label} inputmode={c.type === 'text' ? 'text' : 'decimal'} class={{ num: c.type !== 'text' }} />{/each}<button type="button" class="x" aria-label={t('去掉')} onclick={() => form[p.key].splice(i, 1)}><Icon icon="minus" size={13} /></button></div>{/each}
            <button type="button" class="small" onclick={() => form[p.key].push(rowOf(p))}><Icon icon="plus" size={12} />{t('加一行')}</button></div>
        {:else}<input class={['box', { num: p.type === 'integer' || p.type === 'money' }]} type={p.type === 'key' ? 'password' : 'text'} bind:value={form[p.key]} inputmode={p.type === 'url' ? 'url' : p.type === 'integer' ? 'numeric' : p.type === 'money' ? 'decimal' : 'text'} placeholder={p.required === false ? t('可以不填') : t('要填')} autocomplete="off" />{#if p.type === 'money'}{#if unit}<span class="footnote">{unit}</span>{:else}<span class="drop"></span>{/if}{/if}{/if}
      </svelte:element>
    </div>
  {/each}
</div>

<style>
  .item + .item .row::before { opacity: 1; } .item:first-child .row::before { opacity: 0; }
  .k { flex: 1 1 50%; min-width: 0; display: flex; flex-direction: column; gap: 1px; overflow-wrap: anywhere; }
  .when { display: inline-flex; align-items: center; gap: 4px; margin-left: 8px; padding: 1px 8px 1px 6px; border-radius: 10px; font-size: 12px; font-weight: 600; vertical-align: 1px; color: var(--label2); background: var(--fill); }
  .when.never { color: #fff; background: light-dark(#5b6470, #6d7a8c); }
  .box { flex: 1 1 40%; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; }
  .tall { flex-direction: column; align-items: stretch; gap: 8px; } .tall .k { flex: none; }
  textarea { display: block; width: 100%; padding: 10px 12px; border: 0; border-radius: 12px; outline: none; background: var(--fill); color: var(--label); font: inherit; font-size: 16px; line-height: 1.5; resize: vertical; }
  .table { display: flex; flex-direction: column; gap: 8px; } .line { display: flex; gap: 6px; } .line input { flex: 1; min-width: 0; height: 40px; padding: 0 12px; border: 0; border-radius: 12px; outline: none; background: var(--fill); font-size: 16px; }
  .x { flex: none; width: 36px; color: var(--red); } .small { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .guide { color: var(--blue); } .bad { color: var(--red); } .warn { color: light-dark(#9a5b00, #ffb340); }
</style>
