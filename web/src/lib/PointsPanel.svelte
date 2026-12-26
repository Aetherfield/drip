<script lang="ts">
  // 三方积分, for the 站长: which other sites' points 红包 may be sent in. Each is tested first, for real.
  import { t } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { shake, unfold } from './motion';
  import { api, ApiError } from './api';
  import Icon from './Icon.svelte';
  import { session } from './state.svelte';
  type P = { id: string; name: string; unit: string; step: string; url: string; on: boolean; used: number; tested: { name: string; ok: boolean; said: string }[] | null; testedAt: string | null };
  let all = $state<P[] | null>(null), open = $state(''), f = $state({ id: '', name: '', unit: '', step: '1', url: '' }), key = $state(''), to = $state(''), busy = $state(''), msg = $state(''), form = $state<HTMLElement>();
  onMount(async () => { try { all = (await api<{ items: P[] }>('/admin/points')).items; } catch { msg = t('没连上，刷新再试'); } to = String(session.me?.user?.id ?? ''); });
  const ERR: Record<string, string> = { bad_input: t('有格子没填对：名称和单位最多 8 个字，最小单位像 0.01 或 1'), bad_url: t('地址要 https:// 开头，不能带端口和参数'), name: t('这个名称有了'), used: t('有红包用过，地址和最小单位不能改了'), untested: t('接口测试全过才能开') };
  async function run(what: string, path: string, body: object, done = () => {}) {
    if (busy) return; busy = what; msg = '';
    try { all = (await api<{ items: P[] }>(path, { body })).items; done(); } catch (e) { msg = (e instanceof ApiError && ERR[e.code]) || t('没成功，再试一次'); shake(form); } finally { busy = ''; }
  }
  const edit = (p: P | null) => { f = p ? { id: p.id, name: p.name, unit: p.unit, step: p.step, url: p.url } : { id: '', name: '', unit: '', step: '1', url: '' }; open = p ? p.id : 'new'; msg = ''; };
</script>

<p class="footnote top">{t('别的网站的积分，也能拿来发红包。对方要做 lafish 那套三方积分接口。领到的直接进领取人在那边的账户，Drip 不经手。')}</p>
{#if msg}<p class="footnote bad" role="status">{msg}</p>{/if}
{#snippet fields()}<div class="fields" transition:slide={unfold()} bind:this={form}>
  <label class="row"><span class="k">{t('名称')}</span><input bind:value={f.name} maxlength="8" placeholder={t('星星')} /></label>
  <label class="row"><span class="k">{t('单位')}</span><input bind:value={f.unit} maxlength="8" placeholder={t('星星')} /></label>
  <label class="row"><span class="k">{t('最小单位')}</span><input class="num" bind:value={f.step} inputmode="decimal" /></label>
  <label class="row"><span class="k">{t('接口地址')}</span><input bind:value={f.url} inputmode="url" placeholder="https://stars.example.com/hb" /></label>
  <div class="row"><span class="grow"></span><button class="small" disabled={!!busy} onclick={() => run('save', '/admin/points', f, () => { if (open === 'new') open = ''; })}>{busy === 'save' ? t('在存…') : t('存')}</button></div></div>{/snippet}
{#if all}<div class="group">
  {#each all as p (p.id)}
    <div class="row"><button class="grow left" aria-expanded={open === p.id} onclick={() => (open === p.id ? (open = '') : edit(p))}><b>{p.name}</b><span class="footnote one">{p.url}</span><span class="footnote">{t('最小 {0} {1}，用过 {2} 次', p.step, p.unit, p.used)}{p.tested ? (p.tested.every((x) => x.ok) ? t(' · 测试过了') : t(' · 测试没过')) : t(' · 还没测试')}</span></button>
      <input type="checkbox" class="switch" aria-label={p.name} checked={p.on} disabled={!!busy} onclick={(e) => { e.preventDefault(); run('on', `/admin/points/${p.id}/on`, { on: !p.on }); }} /></div>
    {#if open === p.id}{@render fields()}<div class="fields" transition:slide={unfold()}>
      <label class="row"><span class="k">{t('测试密钥')}</span><input type="password" bind:value={key} autocomplete="off" maxlength="400" placeholder={t('只用这一次，不存')} /></label>
      <label class="row"><span class="k">{t('发给谁')}</span><input class="num" bind:value={to} inputmode="numeric" placeholder="LINUX DO ID" /></label>
      <div class="row"><span class="footnote grow">{t('会真的转走 {0} {1}', p.step, p.unit)}</span><button class="small" disabled={!!busy || !key.trim() || !to.trim()} onclick={() => run('test', `/admin/points/${p.id}/test`, { key, to: Number(to) }, () => (key = ''))}>{busy === 'test' ? t('在测…') : t('接口测试')}</button></div>
      {#each p.tested ?? [] as x (x.name)}<div class="row"><span class={['dot', x.ok ? 'yes' : 'no']}><Icon icon={x.ok ? 'check' : 'xmark'} size={11} /></span><span class="grow">{x.name}{#if !x.ok}<span class="footnote code copy">{x.said}</span>{/if}</span></div>{/each}</div>{/if}
  {/each}
  <button class="row" aria-expanded={open === 'new'} onclick={() => (open === 'new' ? (open = '') : edit(null))}><span class="grow left blue">{t('加一种')}</span></button>
  {#if open === 'new'}{@render fields()}{/if}
</div>{:else if !msg}<div class="bone" style="height: 160px" aria-busy="true"></div>{/if}

<style>
  .top { margin: 4px 4px 14px; } .bad { color: var(--red); margin: 0 4px 12px; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .left { text-align: left; align-items: flex-start; } .blue { color: var(--blue); } .one { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .fields { background: color-mix(in srgb, var(--fill) 40%, transparent); } .k { flex: none; } .row input:not([type=checkbox]) { flex: 1; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; }
  .small { min-height: 36px; padding: 0 16px; border-radius: 18px; background: var(--fill); font-size: 15px; font-weight: 600; } .code { overflow-wrap: anywhere; font-size: 12px; }
  .dot { flex: none; width: 22px; height: 22px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: #fff; } .yes { background: #34c759; } .no { background: #ff3b30; }
</style>
