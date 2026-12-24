<script lang="ts">
  // Every screen at once, each one the real page in a frame of its own, and the parts they are made of.
  import { t } from '../lib/i18n.svelte';
  import Amount from '../lib/Amount.svelte';
  import Icon from '../lib/Icon.svelte';
  import Passwords from '../lib/Passwords.svelte';
  import Pointer from '../lib/Pointer.svelte';
  import RollText from '../lib/RollText.svelte';
  import Secret from '../lib/Secret.svelte';
  import Seg from '../lib/Seg.svelte';
  import Settings from '../lib/Settings.svelte';
  import SplitRule from '../lib/SplitRule.svelte';
  import { icons, type IconName } from '../lib/icons';
  import { shake } from '../lib/motion';
  import { pointer } from '../lib/snap.svelte';
  import { groups } from './scenes';

  const all = groups();
  const SIZES = { phone: { w: 390, h: 800, k: 0.8 }, shut: { w: 382, h: 580, k: 0.8 }, open: { w: 951, h: 585, k: 0.6 }, desktop: { w: 1280, h: 800, k: 0.5 } };
  let device = $state<keyof typeof SIZES>('phone');
  const size = $derived(SIZES[device]);
  // On a touch screen a live frame would swallow the scrolling, so there a tap opens it instead.
  const touch = matchMedia('(pointer: coarse)').matches;

  // A frame is a whole page, so only those on screen or about to be are there. Scrolling past loads nothing.
  let near = $state<Record<string, boolean>>({});
  const lazily = (id: string) => (el: HTMLElement) => {
    let wait: ReturnType<typeof setTimeout>;
    const soon = new IntersectionObserver(([e]) => { clearTimeout(wait); if (e.isIntersecting) wait = setTimeout(() => (near[id] = true), 140); }, { rootMargin: '160px' });
    const gone = new IntersectionObserver(([e]) => { if (!e.isIntersecting) near[id] = false; }, { rootMargin: '900px' });
    soon.observe(el); gone.observe(el);
    return () => { clearTimeout(wait); soon.disconnect(); gone.disconnect(); };
  };

  let seg = $state('a');
  let on = $state(true);
  let level = $state(40);
  let sum = $state('12.30');
  let word = $state(0);
  const WORDS = ['Drip', 'LINUX DO', 'LDC'];
  let rule = $state<'double' | 'band' | 'cut'>('double');
  let spread = $state(50);
  let codes = $state<string[]>([]);
  let shown = $state(true);
  let shaky = $state<HTMLButtonElement>();
  const COLORS = ['--bg', '--card', '--pop', '--fill', '--label', '--label2', '--label3', '--sep', '--blue', '--red', '--green', '--ink'];
  $effect(() => { document.title = t('UI 预览 · Drip'); });
</script>

<main>
  <header>
    <div>
      <h1 class="large-title">{t('UI 预览')}</h1>
      <p class="subhead">{t('每个框都是真页面，数据是假的，随便点。不用登录，也不会动到真账。')}</p>
    </div>
    <div class="group set">
      <Settings />
      <div class="line"><span class="subhead">{t('框的大小')}</span><Seg small label={t('框的大小')} bind:value={device} options={[['phone', t('手机')], ['shut', t('Duo 合上')], ['open', t('Duo 展开')], ['desktop', t('电脑')]]} /></div>
    </div>
  </header>

  <nav class="jump" aria-label={t('分组')}>
    {#each all as g, i}<a class="btn btn-plain" href="#g{i}">{g.name}</a>{/each}
    <a class="btn btn-plain" href="#parts">{t('零件')}</a>
  </nav>

  {#each all as g, i}
    <h2 class="title2" id="g{i}">{g.name}</h2>
    <div class="grid">
      {#each g.scenes as s (s.id)}
        <figure style="--w:{size.w}px; --h:{size.h}px; --k:{size.k}">
          <figcaption><span class="headline">{s.name}</span><a class="footnote" href="/ui/{s.id}" target="_blank">{t('单独打开')}</a></figcaption>
          <div class="frame" {@attach lazily(s.id)}>
            {#if near[s.id]}<iframe src="/ui/{s.id}" title={s.name} class={{ touch }} onload={(e) => e.currentTarget.classList.add('in')}></iframe>{/if}
            {#if touch}<a class="cover" href="/ui/{s.id}" target="_blank" aria-label={s.name}></a>{/if}
          </div>
        </figure>
      {/each}
    </div>
  {/each}

  <h2 class="title2" id="parts">{t('零件')}</h2>
  <div class="parts">
    <section><h3 class="section-head">{t('按钮')}</h3>
      <div class="group pad col">
        <button class="btn btn-dark">{t('主要')}</button><button class="btn btn-plain">{t('普通')}</button><button class="btn btn-red">{t('危险')}</button><button class="btn btn-dark" disabled>{t('不能点')}</button>
        <button class="btn btn-plain" bind:this={shaky} onclick={() => shake(shaky)}>{t('出错时会抖')}</button>
      </div></section>
    <section><h3 class="section-head">{t('选择')}</h3>
      <div class="group pad col">
        <Seg label={t('选择')} bind:value={seg} options={[['a', t('手机')], ['b', t('电脑')], ['c', t('都行')]]} />
        <Seg small label={t('选择')} bind:value={seg} options={[['a', t('手机')], ['b', t('电脑')], ['c', t('都行')]]} />
      </div>
      <div class="group gap"><label class="row"><span class="grow">{t('开关')}</span><input type="checkbox" class="switch" bind:checked={on} /></label><label class="row"><span class="grow">{t('不能点')}</span><input type="checkbox" class="switch" disabled /></label></div></section>
    <section><h3 class="section-head">{t('数字')}</h3>
      <div class="group pad col mid">
        <Amount value={sum} size={48} tween /><Amount value={sum} size={22} tween /><Amount value={sum} unit="ldc" tween />
        <button class="btn btn-plain" onclick={() => (sum = (Math.random() * 200).toFixed(2))}>{t('换一个数')}</button>
        <span class="title2"><RollText text={WORDS[word]} /></span>
        <button class="btn btn-plain" onclick={() => (word = (word + 1) % WORDS.length)}>{t('换一个词')}</button>
      </div></section>
    <section><h3 class="section-head">{t('文字')}</h3>
      <div class="group pad col"><span class="large-title">{t('大标题')}</span><span class="title2">{t('标题')}</span><span class="headline">{t('小标题')}</span><span>{t('正文')}</span><span class="subhead">{t('说明')}</span><span class="footnote">{t('注脚')}</span><span class="code">0O1lI drip_pat_…</span></div></section>
    <section><h3 class="section-head">{t('颜色')}</h3>
      <div class="group pad swatches">{#each COLORS as c}<span><i style="background: var({c})"></i><span class="footnote code">{c}</span></span>{/each}</div></section>
    <section><h3 class="section-head">{t('滑块')}</h3><div class="group pad col"><input type="range" class="range" min="0" max="100" bind:value={level} style="--v:{level / 100}" aria-label={t('滑块')} /></div></section>
    <section><h3 class="section-head">{t('拼手气算法')}</h3><SplitRule bind:rule bind:spread cents={2000} count={8} /></section>
    <section><h3 class="section-head">{t('口令')}</h3><div class="group"><Passwords bind:values={codes} /></div></section>
    <section><h3 class="section-head">{t('只显示一次的密钥')}</h3>
      {#if shown}<Secret items={[[t('密钥'), `drip_${'demo'.repeat(8)}`]]} ondone={() => (shown = false)} />{:else}<button class="btn btn-plain" onclick={() => (shown = true)}>{t('再显示')}</button>{/if}</section>
    <section><h3 class="section-head">{t('读取中')}</h3><div class="bone" style="height: 120px"></div></section>
    <section class="wide"><h3 class="section-head">{t('图标')}</h3>
      <div class="group pad icons">{#each Object.keys(icons) as IconName[] as n}<span><Icon icon={n} size={26} /><span class="footnote">{n}</span></span>{/each}</div></section>
  </div>
</main>

{#if pointer.on && pointer.possible}<Pointer />{/if}

<style>
  main { max-width: 1400px; margin: 0 auto; padding: 40px 20px 80px; }
  header { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 20px; }
  header .subhead { margin: 6px 0 0; color: var(--label2); }
  .set { width: min(420px, 100%); padding: 4px 0; }
  .set .subhead { margin: 0; color: inherit; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 10px 12px; }
  .jump { display: flex; flex-wrap: wrap; gap: 8px; margin: 20px 0 0; }
  .jump .btn { min-height: 38px; padding: 0 16px; font-size: 15px; }
  h2 { margin: 44px 0 14px !important; scroll-margin-top: 16px; }
  .grid { display: flex; flex-wrap: wrap; gap: 28px 24px; }
  figure { margin: 0; width: calc(var(--w) * var(--k)); max-width: 100%; }
  figcaption { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; margin: 0 4px 8px; }
  figcaption a { color: var(--blue); white-space: nowrap; }
  .frame { position: relative; width: 100%; height: calc(var(--h) * var(--k)); overflow: hidden; border-radius: 28px; background: var(--card); box-shadow: 0 0 0 1px var(--sep), 0 12px 34px rgba(0, 0, 0, 0.1); }
  iframe { width: var(--w); height: var(--h); border: 0; transform: scale(var(--k)); transform-origin: 0 0; opacity: 0; transition: opacity 0.25s ease; }
  iframe:global(.in) { opacity: 1; }
  iframe.touch { pointer-events: none; }
  .cover { position: absolute; inset: 0; }
  .parts { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr)); gap: 0 24px; align-items: start; }
  .parts h3 { margin-top: 18px; }
  .wide { grid-column: 1 / -1; }
  .pad { padding: 16px; }
  .gap { margin-top: 12px; }
  .col { display: flex; flex-direction: column; gap: 12px; }
  .mid { align-items: center; }
  .grow { flex: 1; }
  .swatches { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
  .swatches span { display: flex; flex-direction: column; gap: 4px; }
  .swatches i { height: 40px; border-radius: 10px; box-shadow: inset 0 0 0 1px var(--sep); }
  .icons { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 18px 8px; }
  .icons > span { display: flex; flex-direction: column; align-items: center; gap: 6px; }
</style>
