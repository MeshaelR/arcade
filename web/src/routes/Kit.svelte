<script lang="ts">
  import AppHeader from '../components/AppHeader.svelte';
  import Board from '../components/Board.svelte';
  import Keyboard from '../components/Keyboard.svelte';
  import NumPad from '../components/NumPad.svelte';
  import Tile from '../components/Tile.svelte';
  import type { KeyState } from '../lib/types';

  // Unlinked gallery of the shared components (/kit). Game authors: copy the patterns from here.
  let typed = $state('');
  let states = $state<Record<string, KeyState>>({ q: 'ok', w: 'near', e: 'miss' });
  let num = $state('');
  let notes = $state(false);
  let cells = $state<('none' | 'ok' | 'near' | 'miss')[]>(Array.from({ length: 25 }, () => 'none'));
  const cycle = { none: 'ok', ok: 'near', near: 'miss', miss: 'none' } as const;

  function onkey(k: string) {
    if (k === 'Backspace') typed = typed.slice(0, -1);
    else if (k === 'Enter') typed += '|';
    else {
      typed += k;
      states[k] = states[k] === 'ok' ? 'near' : 'ok';
    }
  }
</script>

<AppHeader title="Kit" back="/" />
<div class="col">
  <p class="out" data-testid="kit-typed">{typed}</p>
  <p class="out" data-testid="kit-num">{num} {notes ? '(notes)' : ''}</p>
  <Board cols={5} label="Demo board">
    {#each cells as c, i (i)}
      <Tile state={c} testid={`kit-tile-${i}`} onclick={() => (cells[i] = cycle[c])}>{i % 26 < 26 ? String.fromCharCode(97 + (i % 26)) : ''}</Tile>
    {/each}
  </Board>
  <NumPad onnum={(n) => (num = `${num}${n}`)} onerase={() => (num = num.slice(0, -1))} bind:notes />
  <Keyboard {onkey} {states} />
</div>

<style>
  .col {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .out {
    margin: 0;
    padding: 2px 16px;
    min-height: 1.4em;
    font-family: var(--font-mono);
  }
</style>
