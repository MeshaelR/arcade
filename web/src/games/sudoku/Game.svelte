<script lang="ts">
  import type { GameProps } from '../../../../games/core/types';
  import type { SudokuPuzzle } from '../../../../games/sudoku/generate';
  import * as R from '../../../../games/sudoku/rules';
  import type { SudokuState } from '../../../../games/sudoku/rules';
  import NumPad from '../../components/NumPad.svelte';
  import Icon from '../../components/Icon.svelte';
  import Board from '../../components/Board.svelte';
  import { ui } from '../../lib/ui.svelte';

  let { puzzle, state: st, update, ctx }: GameProps<SudokuPuzzle, SudokuState> = $props();

  const CELLS = Array.from({ length: 81 }, (_, i) => i);
  const NOTE_DIGITS = [1, 2, 3, 4, 5, 6, 7, 8, 9];

  let notes = $state(false);
  // Start on the first empty cell so the number pad works from the first tap.
  let selected = $state(CELLS.find((i) => !R.isGiven(puzzle, i) && st.g.charCodeAt(i) === 48) ?? -1);
  /** The cell that last changed by the player's hand (drives the small "pop"). */
  let popped = $state(-1);
  let celebrate = $state(false);
  let wasDone: boolean | undefined;

  const digits = $derived(CELLS.map((i) => R.digitAt(puzzle, st, i)));
  const counts = $derived(R.digitCounts(puzzle, st));
  const remaining = $derived(counts.map((c) => Math.max(0, 9 - c)));
  const selDigit = $derived(selected >= 0 ? (digits[selected] ?? 0) : 0);
  const selRow = $derived(selected >= 0 ? Math.floor(selected / 9) : -1);
  const selCol = $derived(selected >= 0 ? selected % 9 : -1);
  const selBox = $derived(selected >= 0 ? 3 * Math.floor(selRow / 3) + Math.floor(selCol / 3) : -1);
  // The hint button needs to know about cells that are not right yet; the status line must not, or it would check every entry for free.
  const open = $derived(CELLS.reduce((n, i) => n + (R.isOpen(puzzle, st, i) ? 1 : 0), 0));
  const empty = $derived(CELLS.reduce((n, i) => n + (digits[i] === 0 ? 1 : 0), 0));
  const clash = $derived(R.clashes(puzzle, st));
  const fullButWrong = $derived(empty === 0 && !ctx.done);
  const canUndo = $derived(st.u.length > 0);

  $effect(() => {
    // The win ripple plays only when the puzzle is finished during this visit, not when a solved one is reopened.
    if (ctx.done && wasDone === false) {
      celebrate = true;
      selected = -1;
    }
    wasDone = ctx.done;
  });

  function pick(i: number) {
    selected = i;
  }

  function put(d: number) {
    if (ctx.done || selected < 0 || R.isGiven(puzzle, selected)) return;
    const i = selected;
    if (notes) {
      const next = R.toggleNote(puzzle, st, i, d);
      if (next !== st) update(next);
      return;
    }
    const next = R.placeDigit(puzzle, st, i, d);
    if (next === st) return;
    popped = i;
    if (next.x > st.x) ctx.haptic('err');
    update(next);
  }

  function erase() {
    if (ctx.done || selected < 0) return;
    const next = R.erase(puzzle, st, selected);
    if (next !== st) update(next);
  }

  function undo() {
    if (ctx.done || !canUndo) return;
    ctx.haptic('tap');
    // show where the undo landed: select the restored cell and let it pop
    const i = st.u[st.u.length - 1]![0]! & 127;
    update(R.undo(st));
    selected = i;
    popped = i;
  }

  function hint() {
    if (ctx.done) return;
    const i = R.hintCell(puzzle, st, selected);
    if (i < 0) return;
    ctx.hint();
    selected = i;
    popped = i;
    update(R.applyHint(puzzle, st, i));
  }

  function toggleMistakes() {
    if (ctx.done) return;
    ctx.haptic('tap');
    update(R.toggleMistakes(st));
  }

  function move(dr: number, dc: number) {
    if (selected < 0) {
      selected = 40;
      return;
    }
    const r = Math.min(8, Math.max(0, selRow + dr));
    const c = Math.min(8, Math.max(0, selCol + dc));
    selected = r * 9 + c;
  }

  function keydown(e: KeyboardEvent) {
    if (ui.modalCount > 0 || e.altKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (e.key.toLowerCase() === 'z') undo();
    else if (e.ctrlKey) return;
    else if (e.key.toLowerCase() === 'n') notes = !notes;
    else if (e.key === 'ArrowUp') move(-1, 0);
    else if (e.key === 'ArrowDown') move(1, 0);
    else if (e.key === 'ArrowLeft') move(0, -1);
    else if (e.key === 'ArrowRight') move(0, 1);
    else if (e.key === 'Escape') selected = -1;
    else return;
    e.preventDefault();
  }

  function label(i: number): string {
    const d = digits[i] ?? 0;
    const where = `Row ${Math.floor(i / 9) + 1}, column ${(i % 9) + 1}`;
    if (R.isGiven(puzzle, i)) return `${where}, given ${d}`;
    if (d) return `${where}, ${d}`;
    const m = st.n[i] ?? 0;
    return m ? `${where}, empty, notes ${NOTE_DIGITS.filter((k) => m & (1 << (k - 1))).join(' ')}` : `${where}, empty`;
  }
</script>

<svelte:window onkeydown={keydown} />

<!-- A pointer click leaves focus on the button it hit; blur it, so a later Enter or Space cannot press it again. Keyboard activations have detail 0 and keep focus. -->
<div class="sudoku" class:celebrate role="presentation" onclick={(e) => e.detail > 0 && (document.activeElement as HTMLElement | null)?.blur()}>
  <Board cols={9} gap={0} label="Sudoku grid">
    {#each CELLS as i (i)}
      {@const d = digits[i] ?? 0}
      {@const given = R.isGiven(puzzle, i)}
      {@const row = Math.floor(i / 9)}
      {@const col = i % 9}
      {@const mask = st.n[i] ?? 0}
      <button
        type="button"
        class="cell"
        class:given
        class:sel={i === selected}
        class:peer={selected >= 0 && i !== selected && (row === selRow || col === selCol || 3 * Math.floor(row / 3) + Math.floor(col / 3) === selBox)}
        class:same={selDigit !== 0 && d === selDigit && i !== selected}
        class:wrong={st.sm && !given && R.isWrong(puzzle, st, i)}
        class:clash={clash[i] === 1}
        class:r2={col % 3 === 2 && col !== 8}
        class:b2={row % 3 === 2 && row !== 8}
        class:tl={i === 0}
        class:tr={i === 8}
        class:bl={i === 72}
        class:br={i === 80}
        style="--k:{row + col}"
        tabindex="-1"
        aria-label={label(i)}
        aria-current={i === selected ? 'true' : undefined}
        data-testid={`cell-${i}`}
        data-digit={d || undefined}
        onclick={() => pick(i)}
      >
        {#if d}
          <span class="d" class:pop={i === popped}>{d}</span>
        {:else if mask}
          <span class="notes" aria-hidden="true">
            {#each NOTE_DIGITS as k (k)}
              <i class:hit={selDigit === k}>{mask & (1 << (k - 1)) ? k : ''}</i>
            {/each}
          </span>
        {/if}
      </button>
    {/each}
  </Board>

  <p class="status" class:alert={fullButWrong} data-testid="sudoku-status" aria-live="polite">
    {#if fullButWrong}{st.sm ? 'Full board, but not right. Fix the red ones.' : 'Full board, but not right. Try Mistakes.'}{:else}{empty === 0 ? 'All filled' : `${empty} to go`}{/if}{#if st.h > 0}<span>{st.h} {st.h === 1 ? 'hint' : 'hints'}</span>{/if}{#if st.x > 0}<span class="bad">{st.x} {st.x === 1 ? 'mistake' : 'mistakes'}</span>{/if}
  </p>

  <div class="tools" role="toolbar" aria-label="Sudoku tools">
    <button type="button" class="tool" disabled={ctx.done || !canUndo} onclick={undo} data-testid="sudoku-undo"><Icon name="undo" size="22px" /> Undo</button>
    <button type="button" class="tool" class:on={notes} aria-pressed={notes} disabled={ctx.done} onclick={() => (notes = !notes)} data-testid="sudoku-notes"><Icon name="pencil" size="22px" /> Notes</button>
    <button type="button" class="tool" disabled={ctx.done || open === 0} onclick={hint} data-testid="sudoku-hint"><Icon name="bulb" size="22px" /> Hint</button>
    <button type="button" class="tool" class:on={st.sm} aria-pressed={st.sm} disabled={ctx.done} onclick={toggleMistakes} data-testid="sudoku-mistakes">
      <Icon name={st.sm ? 'check' : 'eye'} size="22px" /> Mistakes
    </button>
  </div>

  <NumPad onnum={put} onerase={erase} bind:notes showNotes={false} {remaining} disabled={ctx.done} />
</div>

<style>
  .sudoku {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    --line: var(--border);
    --strong: color-mix(in srgb, var(--text) 78%, var(--surface));
    --hl-peer: color-mix(in srgb, var(--accent) 11%, var(--surface));
    --hl-same: color-mix(in srgb, var(--accent) 30%, var(--surface));
    --hl-sel: color-mix(in srgb, var(--accent) 46%, var(--surface));
  }

  /* the grid rides high; the spare height of a tall phone sits between it and the controls */
  .sudoku :global(.wrap) {
    place-items: start center;
    padding: 6px 10px;
  }

  .cell {
    position: relative;
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 0;
    padding: 0;
    margin: 0;
    border: 0;
    border-right: 1px solid var(--line);
    border-bottom: 1px solid var(--line);
    border-radius: 0;
    background: var(--surface);
    color: var(--accent);
    font-family: var(--font-display);
    font-weight: 500;
    font-size: calc(min(100cqw, 100cqh) / 9 * 0.66);
    line-height: 1;
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    outline: none;
  }
  .cell.given {
    color: var(--text);
    font-weight: 600;
  }
  /* strong 3x3 box lines and the outer frame */
  .cell.r2 {
    border-right: 2px solid var(--strong);
  }
  .cell.b2 {
    border-bottom: 2px solid var(--strong);
  }
  .cell:nth-child(9n + 9) {
    border-right: 2px solid var(--strong);
  }
  .cell:nth-child(9n + 1) {
    border-left: 2px solid var(--strong);
  }
  .cell:nth-child(-n + 9) {
    border-top: 2px solid var(--strong);
  }
  .cell:nth-child(n + 73) {
    border-bottom: 2px solid var(--strong);
  }
  .cell.tl {
    border-top-left-radius: 16px;
  }
  .cell.tr {
    border-top-right-radius: 16px;
  }
  .cell.bl {
    border-bottom-left-radius: 16px;
  }
  .cell.br {
    border-bottom-right-radius: 16px;
  }

  .cell.peer {
    background: var(--hl-peer);
  }
  .cell.same {
    background: var(--hl-same);
  }
  .cell.sel {
    background: var(--hl-sel);
    box-shadow: inset 0 0 0 3px var(--accent);
    z-index: 1;
  }
  .cell.wrong {
    color: var(--danger);
    background: color-mix(in srgb, var(--danger) 16%, var(--surface));
  }
  /* the same digit twice in a unit: a plain rule break, shown whether or not Mistakes is on */
  .cell.clash {
    color: var(--danger);
  }
  .cell.wrong.sel {
    background: color-mix(in srgb, var(--danger) 28%, var(--surface));
  }
  @media (hover: hover) {
    .cell:not(.sel):hover {
      background: var(--hl-same);
    }
  }

  .d {
    display: block;
  }
  .d.pop {
    animation: pop 0.22s cubic-bezier(0.2, 1.3, 0.4, 1);
  }
  @keyframes pop {
    from {
      transform: scale(0.45);
      opacity: 0.2;
    }
    60% {
      transform: scale(1.12);
    }
  }

  .notes {
    position: absolute;
    inset: 2px;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    grid-template-rows: repeat(3, 1fr);
    font-size: calc(min(100cqw, 100cqh) / 9 * 0.31);
    font-weight: 700;
    color: var(--text);
    pointer-events: none;
  }
  .notes i {
    display: grid;
    place-items: center;
    font-style: normal;
  }
  .notes i.hit {
    color: var(--accent);
    font-weight: 800;
    transform: scale(1.25);
  }

  .status {
    display: none;
    margin: 0;
    padding: 0 14px 2px;
    text-align: center;
    color: var(--muted);
    font-size: 0.95rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .status span::before {
    content: ' · ';
    white-space: pre;
    color: var(--muted);
  }
  .status .bad {
    color: var(--danger);
  }
  .status.alert {
    display: block;
    color: var(--danger);
    font-weight: 600;
  }
  @media (min-height: 720px) {
    .status {
      display: block;
    }
  }

  .tools {
    display: flex;
    gap: 5px;
    padding: 6px 10px 0;
  }
  .tool {
    flex: 1 1 0;
    min-width: 0;
    min-height: var(--tap);
    padding: 0 2px;
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    line-height: 1.1;
    border: 0;
    border-radius: 14px;
    background: var(--surface);
    box-shadow: inset 0 0 0 1.5px var(--border);
    color: var(--text);
    font-weight: 700;
    font-size: 0.82rem;
    touch-action: manipulation;
  }
  .tool:active:not(:disabled) {
    filter: brightness(0.92);
  }
  .tool:disabled {
    opacity: 0.45;
  }
  .tool.on {
    background: var(--accent);
    box-shadow: none;
    color: var(--accent-ink);
  }

  /* the win ripple: a diagonal wave over the grid */
  .celebrate .cell {
    animation: wave 0.7s ease-out both;
    animation-delay: calc(var(--k) * 45ms);
  }
  @keyframes wave {
    35% {
      transform: scale(1.12);
      background: var(--ok);
      color: var(--ok-ink);
      z-index: 2;
    }
  }
</style>
