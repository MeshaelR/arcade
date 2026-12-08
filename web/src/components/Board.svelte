<script lang="ts">
  import type { Snippet } from 'svelte';

  /**
   * Square-ish play grid that fills the free space above the input area and keeps its aspect ratio.
   * Put <Tile> children inside. `gap` in px. Drag handling stays in the game (the surface is touch-action: none).
   */
  let {
    cols,
    rows = cols,
    gap = 3,
    label = 'Puzzle board',
    children,
  }: { cols: number; rows?: number; gap?: number; label?: string; children: Snippet } = $props();
</script>

<div class="wrap">
  <div class="board play-surface" style="--cols:{cols};--rows:{rows};--gap:{gap}px" role="group" aria-label={label} data-testid="board-grid">
    {@render children()}
  </div>
</div>

<style>
  .wrap {
    flex: 1;
    min-height: 0;
    width: 100%;
    container-type: size;
    display: grid;
    place-items: center;
    padding: 8px;
    box-sizing: border-box;
  }
  .board {
    display: grid;
    grid-template-columns: repeat(var(--cols), 1fr);
    grid-template-rows: repeat(var(--rows), 1fr);
    gap: var(--gap);
    width: min(100cqw, calc(100cqh * var(--cols) / var(--rows)));
    aspect-ratio: var(--cols) / var(--rows);
  }
</style>
