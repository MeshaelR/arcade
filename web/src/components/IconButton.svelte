<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    label,
    onclick,
    children,
    disabled = false,
    active = false,
    testid,
  }: { label: string; onclick?: (e: MouseEvent) => void; children: Snippet; disabled?: boolean; active?: boolean; testid?: string } = $props();
</script>

<button type="button" class="icon-btn" class:active aria-label={label} title={label} {onclick} {disabled} data-testid={testid}>
  {@render children()}
</button>

<style>
  .icon-btn {
    min-width: var(--tap);
    min-height: var(--tap);
    padding: 0 8px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: 0;
    border-radius: 999px;
    font-size: 1.25rem;
    line-height: 1;
    color: var(--text);
  }
  .icon-btn:active {
    background: var(--surface-2);
    transform: scale(0.94);
  }
  .icon-btn.active {
    background: var(--surface-2);
  }
  .icon-btn:disabled {
    opacity: 0.4;
  }
</style>
