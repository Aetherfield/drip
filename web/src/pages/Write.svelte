<script lang="ts">
  // Writing a 判定器: its code and its tests, and nothing about any 红包. It is there once all of its tests pass.
  import { t } from '../lib/i18n.svelte';
  import { slide } from 'svelte/transition';
  import { shake, unfold } from '../lib/motion';
  import Icon from '../lib/Icon.svelte';
  import Code from '../lib/Code.svelte';
  import Menu from '../lib/Menu.svelte';
  import { api, ApiError, loginUrl } from '../lib/api';
  import { go, session } from '../lib/state.svelte';
  import { awaited, sample, samples, type RefereePage } from '../lib/riddle';
  let { id = null, copy = false }: { id?: string | null; copy?: boolean } = $props();
  type Out = { ok: boolean; problems: string[]; testsProblem?: string | null; runs?: { name: string; passed: boolean; problem: string | null; logs: string[] }[]; id?: string | null; n?: number; name?: string | null; about?: string | null };
  let name = $state(''), about = $state(''), source = $state(''), py = $state(false), tests = $state(''), page = $state(''), pageOn = $state(false), listed = $state(false), open = $state(false), from = $state<string | null>(null), was = $state<RefereePage | null>(null);
  let ready = $state(false), side = $state<'source' | 'tests'>('source'), busy = $state(''), out = $state<Out | null>(null), err = $state(''), button = $state<HTMLButtonElement>(), clean = $state('');
  const KEY = $derived(`drip.write.${copy ? 'copy.' : ''}${id ?? 'new'}`), all = $derived(JSON.stringify({ name, about, source, lang: py ? 'py' : 'js', tests, page: pageOn ? page : '', listed, open }));
  // What was begun is still there after a reload.
  async function begin() {
    let kept: any = null;
    try { kept = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch {}
    try {
      if (id) { const r = (was = await api<RefereePage>(`/referees/${id}`)); ({ name, about } = r); source = r.source ?? ''; py = r.lang === 'py'; tests = r.tests ?? ''; page = r.pageSource ?? ''; if (copy) { from = r.id; tests ||= '{\n  "tests": [\n    { "name": "", "input": "", "expect": {} }\n  ]\n}\n'; } else ({ listed, open } = r); }
      else if (!kept) await take(samples()[0].id);
    } catch { err = t('这个判定器看不到'); return; }
    if (kept) py = kept.lang === 'py';
    if (kept) ({ name, about, source, tests, page, listed, open } = kept);
    pageOn = !!page; clean = kept ? '' : all; ready = true;
  }
  begin();
  $effect(() => { if (!ready || all === clean) return; const s = all, k = KEY, h = setTimeout(() => { try { localStorage.setItem(k, s); } catch {} }, 600); return () => clearTimeout(h); });
  async function take(k: string) { const x = await sample(k); source = x.source; py = x.lang === 'py'; tests = x.tests; page = x.page; pageOn = !!page; name = /name"?: "([^"]*)"/.exec(source)?.[1] ?? ''; about = /description"?: "([^"]*)"/.exec(source)?.[1] ?? ''; out = null; clean = ''; await Promise.resolve(); clean = all; }
  let sure = $state('');
  function pick(k: string) { if (all !== clean && sure !== k) { sure = k; setTimeout(() => { if (sure === k) sure = ''; }, 3000); return; } sure = ''; take(k); }

  let turn = 0;
  async function send(dry: boolean) {
    if (busy) return;
    if (!dry && !name.trim()) { err = t('先起个名字'); shake(button); return; }
    busy = dry ? 'test' : 'go'; err = ''; const n = ++turn;
    try {
      const r = await api<{ id?: string; problems?: string[] }>('/referees', { body: { id: copy ? null : id, from, name, about, source, lang: py ? 'py' : 'js', tests, page: pageOn ? page : '', listed, open, dry } });
      if (r.problems) { out = { ok: false, problems: r.problems }; return; }
      const x = await awaited<Out>(api, r.id!, () => n === turn);
      if (!x) { err = t('判题机没回话，等会再试'); return; }
      out = x;
      if (!x.ok) shake(button);
      else if (!dry && x.id) { try { localStorage.removeItem(KEY); } catch {} go(`/judges/${x.id}`); }
    } catch (e) { err = ({ no_judge: t('判题机现在不在线'), not_yet: t('写判定器还没对你开放'), bad_input: t('名字最多 20 个字，说明最多 60，代码、测试和页面各最多 256 KB') } as Record<string, string>)[e instanceof ApiError ? e.code : ''] ?? t('没成功，再试一次'); shake(button); }
    finally { busy = ''; }
  }
  const passed = $derived(out?.runs?.filter((r) => r.passed).length ?? 0);
</script>

<main class="page broad">
  <a class="back" href={id ? `/judges/${id}` : '/judges'}><Icon icon="back" size={14} />{id ? was?.name ?? t('返回') : t('判定器广场')}</a>
  <h1 class="large-title">{copy ? t('复制来改') : id ? t('改代码') : t('写判定器')}</h1>
  {#if !session.me?.user}{#if !session.loading}<p class="subhead">{t('登录后才能写。')}</p><a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>{/if}
  {:else if !ready}{#if err}<p class="subhead">{err}</p>{:else}<div class="bone" style="height: 420px; margin-top: 16px" aria-busy="true"></div>{/if}
  {:else}
  <p class="footnote intro">{t('写好了自己和别人都能拿去发红包。写法跟 lafish 红包站的第五版一样，那边的判定器基本能直接搬过来，自己的网页要换成这里的 SDK。也能用 Python 写。')} <a class="blue" href="https://github.com/LeUKi/hb/blob/main/kit/AGENTS.md" target="_blank" rel="noopener">{t('看完整写法')}</a></p>
  <div class="cols"><div class="col code-side">
    {#if !id}<div class="samples"><span class="footnote">{t('从模板开始')}</span>{#each samples() as x (x.id)}<button type="button" class={['small', { red: sure === x.id }]} onclick={() => pick(x.id)}>{sure === x.id ? t('会盖掉写的，再点一次') : x.name}</button>{/each}</div>{/if}
    <div class="group">
      <div class="tabs" role="tablist">{#each [['source', py ? 'judge.py' : 'judge.js'], ['tests', 'tests.json']] as [k, title] (k)}<button type="button" role="tab" aria-selected={side === k} onclick={() => (side = k as typeof side)}>{title}</button>{/each}<span class="grow"></span><Menu label={t('语言')} bind:value={() => (py ? 'py' : 'js'), (v) => (py = v === 'py')} options={[['js', 'JavaScript'], ['py', 'Python']]} /></div>
      {#if side === 'source'}<Code bind:value={source} max={262144} rows={26} ontoobig={() => (err = t('代码最多 256 KB'))} label={py ? 'judge.py' : 'judge.js'} />{:else}<Code bind:value={tests} max={262144} rows={26} ontoobig={() => (err = t('测试最多 256 KB'))} label="tests.json" />{/if}
    </div>
  </div><div class="col">
    <div class="group">
      <label class="row"><span class="k">{t('名字')}</span><input class="box" bind:value={name} maxlength="20" placeholder={t('比如：猜数字')} /></label>
      <label class="row"><span class="k">{t('说明')}</span><input class="box" bind:value={about} maxlength="60" placeholder={t('一句话')} /></label>
      <label class="row"><span class="grow">{t('发到广场')}<span class="footnote">{t('别人能看代码、用它发红包')}</span></span><input type="checkbox" class="switch" bind:checked={() => listed, (v) => { listed = v; if (v) open = true; }} /></label>
      <label class="row"><span class="grow">{t('公开代码')}<span class="footnote">{was?.open && !copy ? t('公开过就收不回来了') : t('不公开的话，用它的红包结束后才能看')}</span></span><input type="checkbox" class="switch" bind:checked={open} disabled={listed || (!!was?.open && !copy)} /></label>
    </div>
    <div class="group">
      <label class="row"><span class="grow">{t('自己的页面')}<span class="footnote">{t('代替输入框。用 hb.submit() 交，hb.view() 读公开数据。这里的页面上不了网；要上网就放到自己的网站，在 meta.page 写地址')}</span></span><input type="checkbox" class="switch" bind:checked={pageOn} /></label>
      {#if pageOn}<div transition:slide={unfold()}><Code bind:value={page} max={262144} rows={9} ontoobig={() => (err = t('页面最多 256 KB'))} label={t('页面的 HTML')} placeholder={'<button onclick="hb.submit(\'42\')">42</button>'} /></div>{/if}
    </div>
    <div class="do"><button type="button" class="btn soft" disabled={!!busy || !source.trim()} onclick={() => send(true)}>{busy === 'test' ? t('在跑…') : t('跑测试')}</button><button type="button" class="btn btn-send" bind:this={button} disabled={!!busy || !source.trim()} onclick={() => send(false)}>{busy === 'go' ? t('在跑…') : id && !copy ? t('发新版本') : t('存下来')}</button></div>
    <p class={['footnote under', { bad: err }]} role="status">{err || t('测试全过才能存。发出去的红包不受新版本影响。')}</p>
    {#if out}<div class="group" transition:slide={unfold()}>
      <div class="row"><span class={['dot', out.ok ? 'yes' : 'no']}><Icon icon={out.ok ? 'check' : 'xmark'} size={12} /></span><b class="grow">{out.runs?.length ? t('过了 {0} / {1}', passed, out.runs.length) : t('还没跑到测试')}</b></div>
      {#each [...out.problems, ...(out.testsProblem ? [out.testsProblem] : [])] as p}<div class="row"><span class="copy why bad">{p}</span></div>{/each}
      {#each [...(out.runs ?? [])].sort((a, b) => Number(a.passed) - Number(b.passed)) as r (r.name)}<div class="row"><span class={['dot', r.passed ? 'yes' : 'no']}><Icon icon={r.passed ? 'check' : 'xmark'} size={11} /></span><span class="grow"><span>{r.name}</span>{#if r.problem}<span class="footnote copy why">{r.problem}</span>{/if}{#if r.logs.length}<pre class="code copy">{r.logs.join('\n')}</pre>{/if}</span></div>{/each}
    </div>{/if}
    <h2 class="section-head">{t('还能做什么')}</h2>
    <div class="group how">
      <div class="row"><span class="grow"><b>{t('联网')}</b><span class="footnote">{t('列出要问的地址，判定时用 fetch()。每次最多问 3 回')}</span></span><code class="code">{py ? 'network = […]' : 'export const network'}</code></div>
      <div class="row"><span class="grow"><b>{t('加注')}</b><span class="footnote">{t('奖池会变大，别把总数记死')}</span></span><code class="code">meta.raise</code></div>
      <div class="row"><span class="grow"><b>{t('三方积分')}</b><span class="footnote">{t('金额按最小单位数，用 tools.money.format() 显示')}</span></span><code class="code">meta.points</code></div>
      <div class="row"><span class="grow"><b>{t('链接带记号')}</b><span class="footnote">{t('写给他，他分享的链接就带 ?p=；别人从那里进来，读得到')}</span></span><code class="code">player.param</code></div>
      <div class="row"><span class="grow"><b>{t('自己网站上的页面')}</b><span class="footnote">{t('引用 {0}，hb.identity() 能认人', `${location.origin}/sdk/v1.js`)}</span></span><code class="code">meta.page</code></div>
    </div>
    <h2 class="section-head">{t('变量怎么藏')}</h2>
    <div class="group how">
      <div class="row"><span class="grow"><b>{t('展示')}</b><span class="footnote">{t('默认就是。谁都看得到')}</span></span></div>
      <div class="row"><span class="grow"><b>{t('结束后展示')}</b><span class="footnote">{t('放答案。先公布封存值，结束后能核对没换过')}</span></span><code class="code">revealAtEnd: true</code></div>
      <div class="row"><span class="grow"><b>{t('秘密')}</b><span class="footnote">{t('永远只有发的人看得到。Drip 才有')}</span></span><code class="code">reveal: "never"</code></div>
    </div>
  </div></div>{/if}
</main>

<style>
  .back { display: inline-flex; align-items: center; gap: 6px; min-height: 36px; color: var(--blue); font-size: 15px; } .blue { color: var(--blue); } .intro { margin: 8px 0 16px; }
  .cols { display: grid; gap: 20px; } .col { min-width: 0; } .group + .group { margin-top: 16px; }
  @media (min-width: 880px) { .cols { grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr); align-items: start; } }
  .samples { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
  .small { flex: none; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; } .small.red { color: #fff; background: var(--red); }
  .tabs { align-items: center; display: flex; gap: 4px; padding: 8px 10px; border-bottom: 0.5px solid var(--sep); } .tabs button { min-height: 32px; padding: 0 14px; border-radius: 16px; font-family: var(--code); font-size: 14px; color: var(--label2); } .tabs [aria-selected='true'] { color: var(--label); background: var(--fill); }
  .k { flex: none; } .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; } .box { flex: 1; min-width: 0; height: 40px; border: 0; outline: none; background: transparent; font-size: 17px; text-align: right; }
  .group > div > :global(textarea.code) { border-top: 0.5px solid var(--sep); }
  .do { display: flex; gap: 10px; margin-top: 18px; } .do .btn { flex: 1; margin: 0; padding: 0 12px; } .soft { background: var(--fill); } .btn-send { color: #fff; background: #e0453a; } .btn[disabled] { opacity: 0.5; }
  .under { margin: 8px 16px 16px; } .bad { color: var(--red); } .why { white-space: pre-wrap; overflow-wrap: anywhere; } pre { margin: 6px 0 0; font-size: 12px; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
  .dot { flex: none; width: 24px; height: 24px; border-radius: 50%; display: inline-flex; align-items: center; justify-content: center; color: #fff; } .yes { background: #34c759; } .no { background: #ff3b30; } .how code { flex: none; font-size: 13px; }
</style>
