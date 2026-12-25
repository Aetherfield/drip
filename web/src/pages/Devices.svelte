<script lang="ts">
  // Where I am logged in, and where I was. Any of them can be logged out from here.
  import { onMount } from 'svelte';
  import { slide } from 'svelte/transition';
  import { t, locale } from '../lib/i18n.svelte';
  import { api, loginUrl } from '../lib/api';
  import { session, refreshMe, go } from '../lib/state.svelte';
  import { unfold } from '../lib/motion';
  import Tile from '../lib/Tile.svelte';

  type D = { id: string; browser: string; system: string; country: string | null; city: string | null; at: string; seenAt: string; online: boolean; on: boolean; ended: string | null; here: boolean };
  let all = $state.raw<D[] | null>(null);
  let bad = $state(false);
  let busy = $state(false);
  let msg = $state('');
  const on = $derived(all?.filter((d) => d.on) ?? []);
  const past = $derived(all?.filter((d) => !d.on) ?? []);
  async function load() { all = (await api<{ items: D[] }>('/devices')).items; bad = false; }
  $effect(() => { if (session.me?.user && !all) load().catch(() => (bad = true)); });
  // Come back to the tab: who is here may have changed.
  onMount(() => {
    const f = () => { if (!document.hidden && all) load().catch(() => {}); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  });

  const what = (d: D) => [d.browser === '微信' ? t('微信') : d.browser, d.system].filter(Boolean).join(' · ') || t('认不出的设备');
  const place = (d: D) => {
    let c = d.country; // XX and T1 (Tor) are not countries
    try { c = c && /^[A-Z]{2}$/.test(c) && c !== 'XX' ? new Intl.DisplayNames([locale()], { type: 'region' }).of(c) ?? c : null; } catch {}
    return [c, d.city].filter(Boolean).join(' ');
  };
  const when = (s: string) => new Date(s).toLocaleString(locale(), { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const phone = (d: D) => /iPhone|iPad|Android/.test(d.system);

  let sure = $state('');
  async function twice(id: string, f: () => Promise<unknown>, said: string) {
    if (busy) return;
    if (sure !== id) { sure = id; setTimeout(() => { if (sure === id) sure = ''; }, 4000); return; }
    sure = ''; busy = true; msg = '';
    try { await f(); msg = said; } catch { msg = t('没连上，再试一次'); } finally { busy = false; }
  }
  const out = (d: D) => twice(d.id, async () => { await api(`/devices/${d.id}`, { method: 'DELETE', body: {} }); await load(); }, t('退出了，那边马上就用不了'));
  const others = () => twice('others', async () => { await api('/devices/out', { body: { here: false } }); await load(); }, t('其他设备都退出了'));
  const everywhere = () => twice('all', async () => { await api('/devices/out', { body: { here: true } }); await refreshMe(); go('/'); }, '');
</script>

<main class="page narrow">
  <h1 class="large-title">{t('登录过的设备')}</h1>
  {#if !session.loading && !session.me?.user}<a class="btn btn-dark" href={loginUrl()}>{t('用 LINUX DO 登录')}</a>
  {:else if bad}<p class="footnote" role="status">{t('没连上，刷新再试')}</p>
  {:else if !all}<div class="bone" style="height: 160px" aria-busy="true"></div>
  {:else}
    <h2 class="section-head">{t('现在登录着')}</h2>
    <div class="group">
      {#each on as d (d.id)}
        <div class="row" transition:slide={unfold()}>
          <Tile icon={phone(d) ? 'phone' : 'laptop'} tint={d.here ? '#34c759' : '#0a84ff'} />
          <span class="grow"><span>{what(d)}</span>
            <span class="footnote sub">{#if d.here || d.online}<i class="dot"></i>{d.here ? t('就是这台') : t('在线')}{:else}{t('上次用 {0}', when(d.seenAt))}{/if}{place(d) ? ` · ${place(d)}` : ''}</span>
            <span class="footnote sub">{t('{0} 登录', when(d.at))}</span></span>
          {#if !d.here}<button class="small" disabled={busy} onclick={() => out(d)}>{sure === d.id ? t('确认退出') : t('退出')}</button>{/if}
        </div>
      {/each}
    </div>
    <div class="group acts">
      {#if on.length > 1}<button class="row act" disabled={busy} onclick={others}>{sure === 'others' ? t('再点一次，退出其他设备') : t('退出其他设备')}</button>{/if}
      <button class="row act" disabled={busy} onclick={everywhere}>{sure === 'all' ? t('再点一次，这台也会退出') : t('退出所有设备')}</button>
    </div>
    <p class="footnote under" role="status">{msg || t('地方是按网络猜的，挂了代理就是代理在的地方。有不认识的就把它退出。')}</p>
    <p class="footnote under">{t('付款和开店时会记下浏览器的指纹和网络的哈希，只用来防人开小号薅立减。不存 IP，登录记录删掉时一起删。')}</p>
    <p class="footnote under">{t('令牌和密钥不是设备，这里退不掉。')} <a href="/connect">{t('去「接入」里吊销')}</a></p>
    {#if past.length}
      <h2 class="section-head">{t('以前登录过')}</h2>
      <div class="group">
        {#each past as d (d.id)}
          <div class="row"><Tile icon={phone(d) ? 'phone' : 'laptop'} tint="#8e8e93" />
            <span class="grow"><span>{what(d)}</span><span class="footnote sub">{t('{0} 退出', when(d.ended!))}{place(d) ? ` · ${place(d)}` : ''}</span></span></div>
        {/each}
      </div>
      <p class="footnote under">{t('留最近 20 台，三个月后删掉。')}</p>
    {/if}
  {/if}
</main>

<style>
  .grow { flex: 1; min-width: 0; padding: 9px 0; }
  .sub { display: block; }
  .dot { display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%; background: var(--green); vertical-align: 1px; }
  .small { min-height: 34px; padding: 0 13px; border-radius: 17px; background: var(--fill); font-size: 14px; font-weight: 600; flex: none; color: var(--red); }
  .small:disabled { opacity: 0.4; }
  .acts { margin-top: 20px; }
  .act { width: 100%; justify-content: center; color: var(--red); font-size: 17px; }
  .under { margin: 8px 16px 0; }
  .under a { color: var(--blue); }
</style>
