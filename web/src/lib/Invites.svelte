<script lang="ts">
  // Invitations: to a card, or to be an admin. For one person by name, or for whoever has the link, up to a number.
  import { t, locale } from './i18n.svelte';
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';
  import Seg from './Seg.svelte';
  import Stepper from './Stepper.svelte';
  import Tile from './Tile.svelte';
  import { ApiError } from './api';
  import { shake, unfold } from './motion';
  import type { IconName } from './icons';
  import type { Look } from './card';
  export type Invite = { id: string; look: Look; /** Only they can open it. */ who: string | null; most: number; endsAt: number; ended: boolean; link: string; taken: { name: string; at: number }[] };
  type Unit = 'min' | 'hour' | 'day';
  let { looks, left: seats = {}, list, onmake, onmove, onend }: { /** What this person may invite to. */ looks: Look[]; /** How many more of each; nothing said: no limit. */ left?: Partial<Record<Look, number | null>>; list: Invite[]; onmake: (v: { look: Look; who: string | null; most: number; minutes: number }) => Promise<Invite>; onmove: (id: string, minutes: number) => Promise<void>; onend: (id: string) => Promise<void> } = $props();

  const NAME: Record<Look, string> = { drip: '', pro: 'Pro', max: 'Max', staff: t('管理员') };
  const TILE: Record<Look, [IconName, string]> = { drip: ['drop', '#0a84ff'], pro: ['card', '#6b7682'], max: ['card', '#11151c'], staff: ['key', '#b3261c'] };
  const EACH: Record<Unit, number> = { min: 1, hour: 60, day: 1440 }, YEAR = 365 * 1440;
  const UNITS = [['min', t('分钟')], ['hour', t('小时')], ['day', t('天')]] as const;
  // svelte-ignore state_referenced_locally
  let look = $state<Look>(looks[0]), mode = $state<'one' | 'any'>('one'), who = $state(''), most = $state(5);
  let long = $state('7'), unit = $state<Unit>('day'), now = $state(Date.now()), busy = $state(false), err = $state(''), button = $state<HTMLButtonElement>();
  let open = $state<string | null>(null), copied = $state(''), sure = $state(''), moving = $state(false), newLong = $state('1'), newUnit = $state<Unit>('day');
  // An admin is somebody, never "whoever has the link".
  const how = $derived(look === 'staff' ? 'one' : mode);
  const minutes = (n: string, u: Unit) => (/^\d{1,6}$/.test(n.trim()) ? Number(n) * EACH[u] : 0);
  const bad = (m: number) => (m < 1 ? t('最短 1 分钟') : m > YEAR ? t('最长 365 天') : '');
  const problem = $derived(how === 'one' && !/^@?[\w.-]{1,60}$/.test(who.trim()) ? t('写上对方的 LINUX DO 用户名') : bad(minutes(long, unit)));
  const date = (at: number) => new Date(at).toLocaleString(locale(), { year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const live = (x: Invite) => !x.ended && x.endsAt > now && x.taken.length < x.most;
  function left(at: number) { const s = Math.max(0, Math.ceil((at - now) / 1000)); return s < 60 ? t('还有 {0} 秒', s) : s < 3600 ? t('还有 {0} 分钟', Math.ceil(s / 60)) : s < 172800 ? t('还有 {0} 小时', Math.floor(s / 3600)) : t('还有 {0} 天', Math.floor(s / 86400)); }
  const stands = (x: Invite) => (x.taken.length >= x.most ? (x.who ? t('接受了') : t('满了')) : x.ended ? t('提前结束了') : x.endsAt <= now ? t('过期了') : left(x.endsAt));
  const shown = $derived([...list].sort((a, b) => Number(live(b)) - Number(live(a))));

  const ERR: Record<string, string> = { quota: t('名额不够了'), missing: t('没找到这个人。管理员只能给登录过 Drip 的人'), self: t('不能邀请自己'), not_yours: t('你现在不能发这种邀请'), over: t('这个邀请已经结束了') };
  const room = $derived(seats[look] ?? null);
  async function copy(x: Invite) { try { await navigator.clipboard.writeText(x.link); } catch {} copied = x.id; setTimeout(() => (copied = ''), 1600); }
  async function make() {
    if (busy) return;
    if (problem) { err = problem; shake(button); return; }
    busy = true; err = '';
    try { const x = await onmake({ look, who: how === 'one' ? who.trim().replace(/^@/, '') : null, most: how === 'one' ? 1 : most, minutes: minutes(long, unit) }); who = ''; open = x.id; moving = false; copy(x); }
    catch (e) { err = (e instanceof ApiError && ERR[e.code]) || t('没成功，再试一次'); shake(button); } finally { busy = false; }
  }
  async function end(id: string) { if (sure !== id) { sure = id; setTimeout(() => (sure = ''), 4000); return; } sure = ''; await onend(id).catch(() => {}); }
  async function move(id: string) { const m = minutes(newLong, newUnit); if (bad(m)) return; await onmove(id, m).catch(() => {}); moving = false; }
  onMount(() => { const h = setInterval(() => (now = Date.now()), 1000); return () => clearInterval(h); });
</script>

{#if looks.length}
<div class="group">
  <div class="row"><span class="k">{t('邀请当')}</span><Seg small label={t('邀请当')} bind:value={look} options={looks.map((x) => [x, NAME[x]] as const)} /></div>
  {#if look !== 'staff'}<div class="row" transition:slide={unfold()}><span class="k">{t('给谁')}</span><Seg small label={t('给谁')} bind:value={mode} options={[['one', t('指定的人')], ['any', t('拿到链接的人')]]} /></div>{/if}
  {#if how === 'one'}<label class="row" transition:slide={unfold()}><span class="k">{t('用户名')}</span><input bind:value={who} maxlength="61" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="@" oninput={() => (err = '')} /></label>
  {:else}<div class="row" transition:slide={unfold()}><span class="k">{t('最多几个人')}</span><Stepper less={t('少一个')} more={t('多一个')} atMin={most <= 1} onstep={(d) => (most = Math.max(1, Math.min(100, room ?? 100, most + d)))}><span class="num n">{most}</span></Stepper></div>{/if}
  <div class="row"><span class="k">{t('多久过期')}</span><input class="num long" inputmode="numeric" maxlength="6" bind:value={long} aria-label={t('多久过期')} /><Menu label={t('单位')} bind:value={unit} options={UNITS} /></div>
</div>
<button class="btn btn-dark make" bind:this={button} disabled={busy || room === 0} onclick={make}>{busy ? t('在生成…') : t('生成链接')}</button>
<p class={['footnote note', { bad: !!err }]} role="status">{err || (room === 0 ? t('名额用完了。提前结束没人接受的，名额会回来。') : room !== null ? `${t('还能邀请 {0} 个。', room)}` : '') + (bad(minutes(long, unit)) || (look === 'staff' ? t('只有这个人能打开，{0} 前有效。', date(now + minutes(long, unit) * 60_000)) : t('{0} 前有效，之后还能改。', date(now + minutes(long, unit) * 60_000))))}</p>

{/if}
{#if shown.length}
  <h2 class="section-head">{t('发出去的')}</h2>
  <div class="group">
    {#each shown as x (x.id)}
      <div class={['item', { dim: !live(x) && !x.taken.length }]}>
        <button class="row" aria-expanded={open === x.id} onclick={() => { open = open === x.id ? null : x.id; moving = false; sure = ''; }}>
          <Tile icon={TILE[x.look][0]} tint={TILE[x.look][1]} />
          <span class="grow"><span class="one">{NAME[x.look]} · {x.who ? `@${x.who}` : t('拿到链接的人')}</span><span class="footnote">{x.who ? '' : t('{0} / {1} 人 · ', x.taken.length, x.most)}{stands(x)}</span></span>
          <span class={['arrow', { up: open === x.id }]}><Icon icon="down" size={14} /></span>
        </button>
        {#if open === x.id}
          <div class="more" transition:slide={unfold()}>
            {#if live(x)}
              <button class="link" onclick={() => copy(x)}><span class="code one">{x.link.replace('https://', '')}</span><b>{copied === x.id ? t('复制好了') : t('复制')}</b></button>
              <div class="line"><span class="footnote grow">{t('{0} 过期', date(x.endsAt))}</span><button class="small" onclick={() => (moving = !moving)}>{t('改时间')}</button><button class={['small', { red: sure === x.id }]} onclick={() => end(x.id)}>{sure === x.id ? t('再点一次') : t('提前结束')}</button></div>
              {#if moving}<div class="line" transition:slide={unfold()}><span class="footnote">{t('从现在起')}</span><input class="num box" inputmode="numeric" maxlength="6" bind:value={newLong} aria-label={t('从现在起')} /><Menu label={t('单位')} bind:value={newUnit} options={UNITS} /><span class="grow"></span><button class="small go" disabled={!!bad(minutes(newLong, newUnit))} onclick={() => move(x.id)}>{bad(minutes(newLong, newUnit)) || t('改好了')}</button></div>{/if}
            {/if}
            {#if x.taken.length}<ul>{#each x.taken as p (p.name)}<li><span class="av">{p.name[0].toUpperCase()}</span><span class="grow one">@{p.name}</span><span class="footnote">{date(p.at)}</span></li>{/each}</ul>
            {:else}<p class="footnote none">{live(x) ? t('还没有人接受') : t('没有人接受')}</p>{/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>
{/if}

<style>
  .group { overflow: visible; } .group > .row:first-child::before { display: none; }
  .k { flex: 1; }
  .row > input { min-width: 0; height: 40px; border: 0; outline: none; background: transparent; text-align: right; font-size: 17px; flex: 1.600; }
  .row > input.long { flex: 0 0 84px; }
  .n { min-width: 34px; text-align: center; }
  .make { width: 100%; margin-top: 14px; }
  .note { margin: 10px 16px 0; } .bad { color: var(--red); }
  .item + .item { border-top: 0.5px solid var(--sep); }
  .item > .row { border-radius: var(--r-card); } .item > .row::before { display: none; }
  .dim > .row { opacity: 0.55; }
  .grow { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  .one { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .arrow { display: inline-flex; color: var(--label3); transition: transform 0.35s cubic-bezier(0.3, 1.500, 0.4, 1); } .arrow.up { transform: rotate(180deg); }
  .more { padding: 0 16px 14px; }
  .link { display: flex; align-items: center; gap: 12px; width: 100%; min-height: 44px; padding: 0 14px; border-radius: 14px; background: var(--fill); font-size: 14px; }
  .link .code { flex: 1; text-align: left; } .link b { flex: none; color: var(--blue); font-weight: 600; }
  .line { display: flex; align-items: center; gap: 8px; margin-top: 10px; }
  .small { flex: none; min-height: 34px; padding: 0 14px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; }
  .small.red { color: #fff; background: #d8352a; } .small.go { color: #fff; background: var(--blue-fill); } .small[disabled] { color: var(--label3); background: var(--fill); }
  .box { width: 72px; height: 34px; padding: 0 10px; border: 0; border-radius: 10px; outline: none; background: var(--fill); text-align: center; font-size: 16px; }
  ul { margin: 12px 0 0; padding: 0; list-style: none; } li { display: flex; align-items: center; gap: 10px; min-height: 38px; font-size: 15px; }
  .av { flex: none; width: 26px; height: 26px; display: grid; place-items: center; border-radius: 50%; color: #fff; background: linear-gradient(#5ab0ff, #2a6fe0); font-size: 12px; font-weight: 700; }
  .none { margin: 12px 0 0; }
</style>
