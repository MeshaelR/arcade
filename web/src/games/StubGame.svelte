<script lang="ts">
  import type { StubPuzzle, StubState } from '../../../games/core/stub';
  import type { GameProps } from '../../../games/core/types';

  // Shared placeholder surface for the stubs. Each game replaces its own Game.svelte entirely.
  let { puzzle, state, update, ctx }: GameProps<StubPuzzle, StubState> = $props();
</script>

<div class="stub">
  <div class="big" aria-hidden="true">🚧</div>
  <h2>Coming soon</h2>
  <p>This game is not built yet. The shell around it (saves, timer, results, board) already works.</p>
  <p class="meta">
    Seed <code data-testid="stub-seed">{puzzle.seed}</code> · {puzzle.variant} · taps {state.taps}
  </p>
  {#if ctx.done}
    <p class="done" data-testid="stub-done">Finished.</p>
  {:else}
    <div class="row">
      <button type="button" class="btn" data-testid="stub-tap" onclick={() => update({ ...state, taps: state.taps + 1 })}>Tap</button>
      <button type="button" class="btn primary" data-testid="stub-finish" onclick={() => update({ finished: true, taps: state.taps + 1 })}>Finish (stub)</button>
    </div>
  {/if}
</div>

<style>
  .stub {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 24px;
    text-align: center;
  }
  .big {
    font-size: 3rem;
  }
  h2 {
    margin: 0;
  }
  p {
    margin: 0;
    color: var(--muted);
    max-width: 30ch;
  }
  .meta {
    font-size: 0.9rem;
  }
  .row {
    display: flex;
    gap: 10px;
    margin-top: 16px;
  }
  .done {
    color: var(--ok-text);
    font-weight: 700;
    margin-top: 12px;
  }
</style>
