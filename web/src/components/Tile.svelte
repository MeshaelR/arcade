<script lang="ts">
  import type { Snippet } from 'svelte';

  /** One grid cell. `state` uses the palette tokens (--ok / --near / --miss). Pass `onclick` to make it a button. */
  let {
    state = 'none',
    selected = false,
    onclick,
    label,
    testid,
    children,
  }: {
    state?: 'none' | 'ok' | 'near' | 'miss' | 'given' | 'blank';
    selected?: boolean;
    onclick?: (e: MouseEvent) => void;
    label?: string;
    testid?: string;
    children?: Snippet;
  } = $props();
</script>

{#if onclick}
  <button type="button" class="tile {state}" class:selected aria-label={label} data-testid={testid} {onclick}>{@render children?.()}</button>
{:else}
  <div class="tile {state}" class:selected aria-label={label} data-testid={testid}>{@render children?.()}</div>
{/if}

<style>
  .tile {
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 2px solid var(--border);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 600;
    font-size: clamp(1rem, 6cqmin, 2rem);
    text-transform: uppercase;
  }
  .tile.selected {
    border-color: var(--accent);
    box-shadow: 0 0 0 2px var(--accent);
  }
  .tile.ok {
    background: var(--ok);
    border-color: var(--ok);
    color: var(--ok-ink);
  }
  .tile.near {
    background: var(--near);
    border-color: var(--near);
    color: var(--near-ink);
  }
  .tile.miss {
    background: var(--miss);
    border-color: var(--miss);
    color: var(--miss-ink);
  }
  .tile.given {
    background: var(--surface-2);
  }
  .tile.blank {
    background: var(--text);
    border-color: var(--text);
  }
</style>
