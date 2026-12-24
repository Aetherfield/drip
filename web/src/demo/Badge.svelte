<script lang="ts">
  import { t } from '../lib/i18n.svelte';
</script>

<a href="/ui" target="_self">{t('预览，都是假数据 · 看全部')}</a>

<style>
  a { position: fixed; z-index: 50; left: 50%; bottom: max(14px, env(safe-area-inset-bottom)); transform: translateX(-50%); padding: 9px 16px; border-radius: 20px; background: var(--ink); color: var(--on-ink); font-size: 13px; font-weight: 600; white-space: nowrap; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25); }
</style>
