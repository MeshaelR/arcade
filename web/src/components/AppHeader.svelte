<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from './Icon.svelte';

  let { title, back, right }: { title: string; back?: string; right?: Snippet } = $props();
</script>

<header class="hdr">
  {#if back}<a class="back" href={back} aria-label="Back"><Icon name="back" size="24px" /></a>{/if}
  <h1>{title}</h1>
  <div class="right">{@render right?.()}</div>
</header>

<style>
  .hdr {
    flex: none;
    display: flex;
    align-items: center;
    gap: 4px;
    min-height: 56px;
    padding: calc(4px + var(--sat-hdr)) 12px 4px 16px;
  }
  h1 {
    flex: 1;
    margin: 0;
    font-size: 1.75rem;
    line-height: 1.1;
  }
  .back {
    width: var(--tap);
    height: var(--tap);
    margin-left: -8px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    text-decoration: none;
  }
  .right {
    display: flex;
    align-items: center;
    gap: 4px;
  }
</style>
