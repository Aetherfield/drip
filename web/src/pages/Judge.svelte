<script lang="ts">
  // One 判定器: what it asks for, its code, its versions, and what is being played with it.
  import { t, locale } from '../lib/i18n.svelte';
  import { slide } from 'svelte/transition';
  import { unfold } from '../lib/motion';
  import Icon from '../lib/Icon.svelte';
  import Tile from '../lib/Tile.svelte';
  import Amount from '../lib/Amount.svelte';
  import Oops_ from '../lib/Oops.svelte';
  import { api, avatar } from '../lib/api';
  import { oopsOf, type Oops } from '../lib/oops';
  import { session } from '../lib/state.svelte';
  import { told, whenName, whenOf, type Param, type RefereePage } from '../lib/riddle';
  let { id }: { id: string } = $props();
  let r = $state<RefereePage | null>(null), bad = $state<Oops | null>(null), open = $state(''), copied = $state(false), msg = $state('');
  let name = $state(''), about = $state(''), listed = $state(false), code = $state(false), saving = $state(false);
  async function load() { try { r = await api<RefereePage>(`/referees/${id}`); ({ name, about, listed, open: code } = r); } catch (e) { bad = oopsOf(e); } }
  load();
  const has = (f: string) => !!session.me?.features?.includes(f);
  const TYPES: Record<string, string> = { text: t('文字'), textarea: t('多行文字'), integer: t('整数'), money: t('金额'), switch: t('开关'), choice: t('选一个'), list: t('一行一个'), table: t('表格'), key: t('密钥'), url: t('地址') };
  const range = (p: Param) => { const f = (n: number) => (p.type === 'money' ? (n / 100).toFixed(2) : String(n)); return p.type === 'integer' || p.type === 'money' ? (p.min !== undefined && p.max !== undefined ? `${f(p.min)}–${f(p.max)}` : p.min !== undefined ? t('至少 {0}', f(p.min)) : p.max !== undefined ? t('最多 {0}', f(p.max)) : '') : p.type === 'choice' ? p.options.map((o: any) => o.label).join(' / ') : ''; };
  async function save() { if (saving) return; saving = true; msg = ''; try { await api(`/referees/${id}`, { body: { name, about, listed, open: code } }); msg = t('存好了'); await load(); } catch { msg = t('没存上，看看名字是不是空的'); } finally { saving = false; } }
  async function admin(b: object) { try { await api(`/admin/referees/${id}`, { body: b }); await load(); } catch { msg = t('没成功，再试一次'); } }
  let why = $state('');
  async function copy(s: string) { try { await navigator.clipboard.writeText(s); copied = true; setTimeout(() => (copied = false), 1600); } catch {} }
  const day = (s: string) => new Date(s).toLocaleDateString(locale(), { month: 'short', day: 'numeric' });
  const dirty = $derived(!!r && (name !== r.name || about !== r.about || listed !== r.listed || code !== r.open));
</script>

{#if bad}<Oops_ oops={bad} retry={() => { bad = null; load(); }} />
{:else}
<main class="page split">
  <a class="back" href="/judges"><Icon icon="back" size={14} />{t('判定器广场')}</a>
  {#if !r}<div class="bone" style="height: 260px; margin-top: 12px" aria-busy="true"></div>
  {:else}
  <div class="cols"><div class="col">
    <h1 class="large-title copy">{r.name}</h1>
    <p class="subhead about">{r.about || t('没写说明')}</p>
    <p class="footnote who">{#if avatar(r.author.avatar, 64)}<img src={avatar(r.author.avatar, 64)} alt="" width="22" height="22" />{/if}{r.author.username}{t(' · 第 {0} 版', r.n)}{r.used ? t(' · 发过 {0} 个，玩过 {1} 次，{2} 人次拿到', r.used, r.judged, r.paid) : ''}</p>
    {#if r.from}<p class="footnote">{t('改自 {0} 的「{1}」', r.from.username, r.from.name)}{#if r.from.id} · <a class="blue" href="/judges/{r.from.id}">{t('去看看')}</a>{/if}</p>{/if}
    {#if r.down}<p class="footnote bad" role="status">{t('被站长下架了，不能再用它发红包。')}{r.downWhy ? t('原因：{0}', r.downWhy) : ''}</p>{/if}
    <div class="acts">
      {#if has('riddle') && !r.down}<a class="btn btn-send" href="/send/{r.id}">{t('用它发红包')}</a>{:else if !r.down}<p class="footnote">{session.me?.user ? t('用判定器发红包还没对你开放。') : t('登录后才能用它发红包。')}</p>{/if}
      {#if has('write')}{#if r.own}<a class="btn soft" href="/judges/{r.id}/edit">{t('改代码')}</a>{:else if r.source !== null}<a class="btn soft" href="/judges/{r.id}/copy">{t('复制来改')}</a>{/if}{/if}
    </div>
    {const can = $derived([r.lang === 'py' && 'Python', r.decl.network && t('会联网'), r.decl.page && t('有自己网站上的页面'), r.decl.points && t('能发三方积分'), r.decl.raise && t('能加注')].filter(Boolean) as string[])}
    {#if can.length}<p class="can">{#each can as x}<span class="when">{x}</span>{/each}</p>{/if}
    {#if r.decl.network}<p class="footnote">{t('判定时会问：{0}', r.decl.network.map((x) => (typeof x === 'string' ? x : 'url' in x ? x.url : t('发的人填的地址'))).join(t('、')))}</p>{/if}
    <h2 class="section-head">{t('变量')}</h2>
    {#if r.decl.params.length}<div class="group">{#each r.decl.params as p (p.key)}{const w = $derived(whenOf(p, r.decl.never))}<div class="row"><span class="grow"><span>{p.label}</span><span class="footnote">{[TYPES[p.type], range(p), p.default !== undefined && p.type !== 'table' ? t('默认 {0}', told(p as any, p.default)) : '', p.required === false ? t('可以不填') : ''].filter(Boolean).join(' · ')}</span>{#if p.hint}<span class="footnote">{p.hint}</span>{/if}</span><span class={['when', w]}>{whenName(w)}</span></div>{/each}</div>
      <p class="footnote under">{t('「展示」谁都看得到；「结束后展示」先公布封存值，结束后能核对；「秘密」只有发的人看得到。判定器的回复会不会说漏，要看它的代码。')}</p>
    {:else}<div class="group"><div class="row"><span class="footnote">{t('什么都不用填')}</span></div></div>{/if}
  </div><div class="col">
    {#if r.own}
      <h2 class="section-head first">{t('设置')}</h2>
      <div class="group">
        <label class="row"><span class="k">{t('名字')}</span><input class="box" bind:value={name} maxlength="20" /></label>
        <label class="row"><span class="k">{t('说明')}</span><input class="box" bind:value={about} maxlength="60" placeholder={t('一句话')} /></label>
        <label class="row"><span class="grow">{t('发到广场')}<span class="footnote">{t('别人能看代码、用它发红包')}</span></span><input type="checkbox" class="switch" bind:checked={() => listed, (v) => { listed = v; if (v) code = true; }} /></label>
        <label class="row"><span class="grow">{t('公开代码')}<span class="footnote">{r.open ? t('公开过就收不回来了') : t('不公开的话，用它的红包结束后才能看')}</span></span><input type="checkbox" class="switch" bind:checked={code} disabled={r.open || listed} /></label>
        {#if dirty}<div class="row" transition:slide={unfold()}><span class="grow"></span><button class="small go" disabled={saving || !name.trim()} onclick={save}>{t('存')}</button></div>{/if}
      </div>
    {/if}
    {#if msg}<p class="footnote under" role="status">{msg}</p>{/if}
    <h2 class={['section-head', { first: !r.own }]}>{t('代码')}</h2>
    {#if r.source === null}<div class="group"><div class="row"><span class="footnote">{t('没有公开。用它的红包结束以后能看。')}</span></div></div>
    {:else}<div class="group">
      {#each [['source', r.lang === 'py' ? 'judge.py' : 'judge.js', r.source], ['page', t('自己的页面'), r.pageSource], ['tests', 'tests.json', r.tests]] as [k, title, text] (k)}{#if text}
        <button class="row" aria-expanded={open === k} onclick={() => (open = open === k ? '' : k!)}><Tile icon="terminal" tint="#8e8e93" /><span class="grow">{title}<span class="footnote">{t('{0} 行', text.trimEnd().split('\n').length)}</span></span><Icon icon={open === k ? 'up' : 'down'} size={13} /></button>
        {#if open === k}<div class="code-box" transition:slide={unfold()}><button class="small" onclick={() => copy(text!)}>{copied ? t('复制了') : t('复制')}</button><pre class="code copy">{text}</pre></div>{/if}{/if}{/each}
    </div>{/if}
    {#if r.packets.length}<h2 class="section-head">{t('用它的红包')}</h2>
      <div class="group">{#each r.packets as p (p.code)}<a class="row" href="/r/{p.code}"><span class="chip" data-cover={p.cover}></span><span class="grow"><span class="one">{p.title}</span><span class="footnote">{p.sender}{p.over ? t(' · 结束了') : ''}</span></span><Amount value={p.total} /></a>{/each}</div>{/if}
    <h2 class="section-head">{t('版本')}</h2>
    <div class="group">{#each r.versions.slice(0, 8) as v (v.n)}<div class="row"><span class="grow">{t('第 {0} 版', v.n)}</span><span class="footnote">{day(v.at)}{v.used ? t(' · 发过 {0} 个', v.used) : ''}</span></div>{/each}</div>
    <p class="footnote under">{t('发出去的红包一直用发的时候那一版。')}</p>
    {#if session.me?.isAdmin}<h2 class="section-head">{t('站长')}</h2><div class="group">
      {#if r.listed}<label class="row"><span class="grow">{t('放进精选')}</span><input type="checkbox" class="switch" checked={r.picked} onchange={(e) => admin({ picked: e.currentTarget.checked })} /></label>{/if}
      {#if !r.down}<label class="row"><input class="box left" bind:value={why} maxlength="200" placeholder={t('下架原因，作者看得到')} /><button class="small red" disabled={!why.trim()} onclick={() => admin({ down: true, why })}>{t('下架')}</button></label>{:else}<div class="row"><span class="grow">{t('已经下架')}</span><button class="small" onclick={() => admin({ down: false })}>{t('放回去')}</button></div>{/if}</div>{/if}
  </div></div>{/if}
</main>
{/if}

<style>
  .back { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; color: var(--blue); font-size: 15px; } .about { margin: 6px 0 10px; color: var(--label2); } .who { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; margin: 0 0 4px; } .who img { border-radius: 50%; } .blue { color: var(--blue); }
  .acts { display: flex; flex-wrap: wrap; gap: 10px; margin: 16px 0 6px; } .acts .btn { width: auto; flex: 0 1 auto; margin: 0; padding: 0 24px; } .btn-send { color: #fff; background: #e0453a; } .soft { background: var(--fill); }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .k { flex: none; }
  .box { flex: 1; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; } .left { text-align: left; }
  .can { display: flex; flex-wrap: wrap; gap: 6px; margin: 14px 0 6px; }
  .when { flex: none; padding: 3px 10px; border-radius: 11px; font-size: 13px; font-weight: 600; color: var(--label2); background: var(--fill); } .never { color: #fff; background: light-dark(#5b6470, #6d7a8c); }
  .small { flex: none; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; } .small[disabled] { opacity: 0.45; } .go { color: #fff; background: var(--blue-fill); } .red, .bad { color: var(--red); }
  .code-box { position: relative; padding: 0 16px 14px; } .code-box .small { position: absolute; right: 14px; top: 4px; z-index: 1; background: var(--pop); } pre { margin: 0; font-size: 13px; line-height: 1.55; max-height: 460px; overflow: auto; }
  .chip { flex: none; width: 22px; height: 28px; border-radius: 6px; background: var(--e2); } .under { margin: 8px 16px 18px; } .first { margin-top: 0; }
  @media (max-width: 879px) { .first { margin-top: 28px; } }
</style>
