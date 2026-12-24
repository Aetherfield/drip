<script lang="ts">
  // hCaptcha's pictures on a sheet of our own, in place of the big box with an arrow that it would lay over the page.
  // It stands ready out of sight, and opens when somebody asks for it (human.ts).
  import { t } from './i18n.svelte';
  import Icon from './Icon.svelte';
  import { pointer } from './snap.svelte';
  let { onclose }: { onclose: () => void } = $props();
  let open = $state(false);
  let slot: HTMLElement;
  export const place = () => slot;
  // Nearly all of the sheet is another site's page, with the system's arrow. Ours would only come and go around it.
  export function show(on: boolean) { open = on; pointer.away = on; }
</script>

<svelte:window onkeydown={(e) => { if (open && e.key === 'Escape') onclose(); }} />

<div class={['veil', { open }]} inert={!open} role="presentation" onclick={(e) => { if (e.target === e.currentTarget) onclose(); }}>
  <div class="card" role="dialog" aria-modal="true" aria-label={t('确认你是真人')}>
    <div class="top"><span class="headline">{t('确认你是真人')}</span><button type="button" aria-label={t('关闭')} onclick={onclose}><Icon icon="xmark" size={13} /></button></div>
    <div class="slot" data-frames bind:this={slot}></div>
  </div>
</div>

<style>
  .veil { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 12px; background: rgba(0, 0, 0, 0.36); opacity: 0; visibility: hidden; transition: opacity 0.28s ease, visibility 0s 0.28s; }
  .veil.open { opacity: 1; visibility: visible; transition: opacity 0.28s ease; }
  /* It shows its frame by itself, before we do. */
  .veil:not(.open) :global(iframe) { visibility: hidden !important; }
  .card { max-width: 100%; max-height: calc(100dvh - 24px); overflow: auto; padding: 0 8px 8px; border-radius: 32px; background: var(--pop); box-shadow: 0 30px 90px rgba(0, 0, 0, 0.4), 0 0 0 0.5px var(--sep); transform: translateY(40px) scale(0.94); transition: transform 0.25s ease-in; }
  .open .card { transform: none; transition: transform 0.52s cubic-bezier(0.2, 1.25, 0.35, 1); }
  .top { display: flex; align-items: center; justify-content: space-between; min-height: 56px; padding: 0 6px 0 14px; }
  .top button { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; background: var(--fill); color: var(--label2); }
  .slot { border-radius: 24px; overflow: hidden; }
  .slot :global(iframe) { display: block; max-width: 100%; color-scheme: light; } /* in a dark page it would get a white ground otherwise */
  @media (max-width: 560px) {
    .veil { place-items: end center; padding: 8px; padding-bottom: calc(8px + env(safe-area-inset-bottom)); }
    .card { transform: translateY(110%); }
  }
</style>
