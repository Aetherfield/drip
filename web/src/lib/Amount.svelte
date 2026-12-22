<script lang="ts">
  // A number followed by our 💧 mark.
  let { value, size }: { value: string; size?: number } = $props();
</script>

<span class="amt" style:font-size={size ? `${size}px` : null}><span class="num">{value}</span><span class="drop" role="img" aria-label="雨额"></span></span>

<style>
  .amt { white-space: nowrap; }
</style>
