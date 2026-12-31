<script lang="ts">
  import type { CwPuzzle, CwState } from '../../../../games/crossword/types';
  import type { GameProps } from '../../../../games/core/types';
  import * as play from '../../../../games/crossword/play';
  import type { CheckScope, RevealScope } from '../../../../games/crossword/play';
  import Board from '../../components/Board.svelte';
  import Icon from '../../components/Icon.svelte';
  import Keyboard from '../../components/Keyboard.svelte';
  import Sheet from '../../components/Sheet.svelte';
  import { toast } from '../../lib/toast.svelte';
  import { ui } from '../../lib/ui.svelte';

  let { puzzle, state: st, update, ctx }: GameProps<CwPuzzle, CwState> = $props();

  let menu = $state<'check' | 'reveal' | 'clues' | null>(null);
  /** Cells playing the "word finished" pop; each clears itself when its animation ends. */
  let popping = $state<number[]>([]);
  let shake = $state(0);

  /** After completion the grid is read-only, but the cursor still moves: it lives here then, not in the saved state. */
  let view = $state<{ sel: number; dir: 0 | 1 } | null>(null);
  /** The jump the last keystroke made out of a finished entry, so the next Backspace can come back to that letter. */
  let jump = $state<play.Jump | null>(null);
  const nav = $derived<CwState>(ctx.done && view ? { ...st, sel: view.sel, dir: view.dir } : st);

  const cur = $derived(play.currentEntry(puzzle, nav));
  const entry = $derived(puzzle.entries[cur]);
  const inWord = $derived(new Set(cur >= 0 ? play.entryCells(puzzle, cur) : []));
  const across = $derived(puzzle.entries.map((e, i) => ({ e, i })).filter((x) => x.e.dir === 0));
  const down = $derived(puzzle.entries.map((e, i) => ({ e, i })).filter((x) => x.e.dir === 1));
  const dirWord = (d: 0 | 1) => (d === 0 ? 'Across' : 'Down');
  const filledEntry = (i: number) => play.entryCells(puzzle, i).every((c) => st.g[c] !== '.');

  /** Cursor moves: saved while playing, kept in the component once the puzzle is done. */
  function go(next: CwState): void {
    jump = null;
    if (ctx.done) {
      if (next !== nav) view = { sel: next.sel, dir: next.dir };
    } else commit(next);
  }

  /** Send a move to the shell, and pop any entry this move just got right. */
  function commit(next: CwState): void {
    if (ctx.done || next === st) return;
    const fresh: number[] = [];
    for (let i = 0; i < puzzle.entries.length; i++) {
      if (!play.entryRight(puzzle, st, i) && play.entryRight(puzzle, next, i)) fresh.push(...play.entryCells(puzzle, i));
    }
    if (fresh.length > 0 && !play.isComplete(puzzle, next)) {
      popping = [...new Set([...popping, ...fresh])];
      ctx.haptic('ok');
    }
    if (next.g !== st.g && !next.g.includes('.') && !play.isComplete(puzzle, next)) {
      // full but not right: say so, without charging a hint (Check does that)
      ctx.haptic('err');
      toast('All filled in, but something is not right yet');
    }
    update(next);
  }

  function onkey(k: string): void {
    if (ctx.done || menu) return;
    if (k === 'Backspace') {
      const back = play.undoJump(puzzle, st, jump);
      jump = null;
      commit(back ?? play.backspace(puzzle, st));
    } else if (k === 'Enter') go(play.stepClue(puzzle, nav, 1));
    else {
      const next = play.typeLetter(puzzle, st, k);
      const j = play.jumpOf(puzzle, st, next);
      commit(next);
      jump = j;
    }
  }

  function tap(cell: number, e: MouseEvent & { currentTarget: HTMLButtonElement }): void {
    if (e.detail > 0) e.currentTarget.blur(); // keep physical keys going to the game, not to a focused button
    go(play.tapCell(puzzle, nav, cell));
  }

  /** Mouse clicks must not leave focus on a button, where a later Space or Enter would press it again. */
  function press(e: MouseEvent & { currentTarget: HTMLButtonElement }, fn: () => void): void {
    fn();
    if (e.detail > 0) e.currentTarget.blur();
  }

  function physical(e: KeyboardEvent): void {
    if (ui.modalCount > 0 || menu || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    // Tab and Space belong to the page when a link or button has focus; with the game focused they drive the clues.
    const free = !t || t === document.body || !!t.closest('.cw-grid');
    const arrows: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    const a = arrows[e.key];
    if (a) {
      e.preventDefault();
      go(play.arrow(puzzle, nav, a[0], a[1]));
    } else if (e.key === 'Tab' && free) {
      e.preventDefault();
      go(play.stepClue(puzzle, nav, e.shiftKey ? -1 : 1));
    } else if (e.key === ' ' && free) {
      e.preventDefault();
      go(play.toggleDir(nav));
    }
  }

  function runCheck(scope: CheckScope): void {
    menu = null;
    const r = play.check(puzzle, st, scope);
    if (r.checked === 0) {
      toast(scope === 'cell' ? 'Nothing typed there yet' : 'Nothing to check yet');
      return;
    }
    commit(r.state);
    if (r.wrong === 0) {
      ctx.haptic('ok');
      toast(r.checked === 1 ? 'Correct' : 'All correct so far');
    } else {
      ctx.haptic('err');
      shake++;
      toast(r.wrong === 1 ? '1 letter is wrong' : `${r.wrong} letters are wrong`);
    }
  }

  function runReveal(scope: RevealScope): void {
    menu = null;
    const r = play.reveal(puzzle, st, scope);
    if (r.revealed === 0) {
      toast('Already showing');
      return;
    }
    ctx.hint();
    commit(r.state);
  }

  function pickEntry(i: number): void {
    menu = null;
    go(play.selectEntry(puzzle, nav, i));
  }

  const cellLabel = (i: number): string => {
    const ch = st.g[i];
    return `Row ${Math.floor(i / puzzle.size) + 1}, column ${(i % puzzle.size) + 1}, ${ch === '.' ? 'empty' : (ch as string).toUpperCase()}`;
  };
</script>

<svelte:window onkeydown={physical} />

<div class="cw" class:big={puzzle.size > 5} style="--n:{puzzle.size}" data-testid="crossword" data-size={puzzle.size}>
  <Board cols={puzzle.size} gap={puzzle.size > 5 ? 3 : 4} label="Crossword grid">
    <div class="grid cw-grid" style="display: contents">
      {#each puzzle.solution.split('') as sol, i (i)}
        {#if sol === '#'}
          <div class="cell block" aria-hidden="true"></div>
        {:else}
          {@const letter = st.g[i] === '.' ? '' : st.g[i]}
          <button
            type="button"
            tabindex="-1"
            class="cell"
            class:sel={i === nav.sel}
            class:word={i !== nav.sel && inWord.has(i)}
            class:wrong={st.f[i] === 'x'}
            class:shown={st.f[i] === 'r'}
            class:pop={popping.includes(i)}
            class:win={ctx.done}
            class:shake={shake > 0 && st.f[i] === 'x'}
            style="--d:{Math.floor(i / puzzle.size) + (i % puzzle.size)}"
            aria-label={cellLabel(i)}
            aria-current={i === nav.sel ? 'true' : undefined}
            data-testid="cell-{i}"
            data-letter={letter}
            onclick={(e) => tap(i, e)}
            onanimationend={() => (popping = popping.filter((c) => c !== i))}
          >
            {#if puzzle.nums[i]}<span class="num">{puzzle.nums[i]}</span>{/if}
            {#key letter}<span class="ch" class:typed={letter !== ''}>{letter}</span>{/key}
          </button>
        {/if}
      {/each}
    </div>
  </Board>

  <div class="tools" role="toolbar" aria-label="Helpers">
    <button type="button" class="tool" disabled={ctx.done} onclick={(e) => press(e, () => (menu = 'check'))} data-testid="open-check"><Icon name="check" size="18px" weight={2.8} /> Check</button>
    <button type="button" class="tool" disabled={ctx.done} onclick={(e) => press(e, () => (menu = 'reveal'))} data-testid="open-reveal"><Icon name="eye" size="20px" /> Reveal</button>
    <button type="button" class="tool" onclick={(e) => press(e, () => (menu = 'clues'))} data-testid="open-clues"><Icon name="list" size="19px" /> All clues</button>
  </div>

  <div class="cluebar">
    <button type="button" class="nav" aria-label="Previous clue" onclick={(e) => press(e, () => go(play.stepClue(puzzle, nav, -1)))} data-testid="clue-prev"><Icon name="left" size="26px" /></button>
    <button type="button" class="clue" aria-label="Current clue; opens the clue list" onclick={(e) => press(e, () => (menu = 'clues'))} data-testid="clue-bar">
      {#if entry}
        {#key cur}
          <span class="cn">{entry.num} {dirWord(entry.dir)}<small>{' '}· {entry.len} letters</small></span>
          <span class="ct" data-testid="clue-text">{entry.clue}</span>
        {/key}
      {/if}
    </button>
    <button type="button" class="nav" aria-label="Next clue" onclick={(e) => press(e, () => go(play.stepClue(puzzle, nav, 1)))} data-testid="clue-next"><Icon name="right" size="26px" /></button>
  </div>

  <Keyboard {onkey} enterLabel="Next" disabled={ctx.done} />
</div>

<Sheet open={menu === 'check'} title="Check" onclose={() => (menu = null)} testid="check-sheet">
  <p class="note">Wrong letters get marked. Each check counts as one hint.</p>
  <div class="opts">
    <button type="button" class="btn block" onclick={() => runCheck('cell')} data-testid="check-cell">This letter</button>
    <button type="button" class="btn block" onclick={() => runCheck('word')} data-testid="check-word">This word</button>
    <button type="button" class="btn block" onclick={() => runCheck('grid')} data-testid="check-grid">Whole grid</button>
  </div>
</Sheet>

<Sheet open={menu === 'reveal'} title="Reveal" onclose={() => (menu = null)} testid="reveal-sheet">
  <p class="note">Fills in the answer. Each letter shown counts as one hint.</p>
  <div class="opts">
    <button type="button" class="btn block" onclick={() => runReveal('letter')} data-testid="reveal-letter">This letter</button>
    <button type="button" class="btn block" onclick={() => runReveal('word')} data-testid="reveal-word">This word</button>
  </div>
</Sheet>

<Sheet open={menu === 'clues'} title="Clues" onclose={() => (menu = null)} testid="clue-sheet">
  {#each [{ label: 'Across', list: across }, { label: 'Down', list: down }] as group (group.label)}
    <h3>{group.label}</h3>
    <ul>
      {#each group.list as { e, i } (i)}
        <li>
          <button type="button" class="row" class:on={i === cur} class:full={filledEntry(i)} onclick={() => pickEntry(i)} data-testid="clue-row-{i}">
            <b>{e.num}</b>
            <span>{e.clue}</span>
            <small>{e.len}</small>
          </button>
        </li>
      {/each}
    </ul>
  {/each}
</Sheet>

<style>
  .cw {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    --edge-cell: color-mix(in srgb, var(--muted) 45%, var(--surface));
  }
  .cell {
    position: relative;
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 0;
    padding: 0;
    border: 2px solid var(--edge-cell);
    border-radius: 13px;
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 600;
    font-size: clamp(0.95rem, calc(55cqmin / var(--n)), 3rem);
    text-transform: uppercase;
    overflow: hidden;
    transition:
      background-color 0.12s ease-out,
      border-color 0.12s ease-out;
  }
  .block {
    background: color-mix(in srgb, #46302b 82%, var(--bg));
    border-color: transparent;
  }
  .cell.word {
    background: color-mix(in srgb, var(--accent) 20%, var(--surface));
  }
  .cell.sel {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
    box-shadow: 0 0 0 2px color-mix(in srgb, var(--accent) 45%, transparent);
    z-index: 1;
  }
  .cell.shown .ch {
    color: var(--accent);
  }
  .cell.shown::after {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    border-style: solid;
    border-width: 0 0.6rem 0.6rem 0;
    border-color: transparent var(--accent) transparent transparent;
    opacity: 0.8;
  }
  .cell.sel.shown .ch {
    color: var(--accent-ink);
  }
  .cell.sel.shown::after {
    border-right-color: var(--accent-ink);
  }
  /* wrong letters: tinted, struck through (not colour alone) */
  .cell.wrong {
    background: color-mix(in srgb, var(--danger) 26%, var(--surface));
    color: var(--danger);
  }
  .cell.wrong:not(.sel)::before {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(to top right, transparent calc(50% - 1px), var(--danger) calc(50% - 1px), var(--danger) calc(50% + 1px), transparent calc(50% + 1px));
    opacity: 0.7;
    pointer-events: none;
  }
  .cell.sel.wrong {
    background: var(--danger);
    color: var(--bg);
    border-color: var(--danger);
  }
  .num {
    position: absolute;
    top: 3px;
    left: 6px;
    font-family: var(--font);
    font-size: clamp(0.7rem, calc(18cqmin / var(--n)), 0.88rem);
    font-weight: 800;
    line-height: 1;
    opacity: 0.8;
    pointer-events: none;
  }
  .ch {
    line-height: 1;
    margin-top: 0.12em;
  }
  /* more, smaller cells: thinner lines, rounder numbers of pixels, and the clue number tucked into the corner */
  .big .cell {
    border-width: 1.5px;
    border-radius: 9px;
  }
  .big .num {
    top: 2px;
    left: 3px;
    font-size: clamp(0.56rem, calc(20cqmin / var(--n)), 0.8rem);
  }
  .big .ch {
    margin-top: 0.22em;
  }
  .ch.typed {
    animation: type 0.14s ease-out;
  }
  .cell.pop {
    animation: pop 0.5s ease-out;
    animation-delay: calc(var(--d) * 28ms);
    z-index: 2;
  }
  .cell.shake {
    animation: shake 0.3s ease-in-out;
  }
  .cell.win {
    animation: win 0.7s ease-out both;
    animation-delay: calc(var(--d) * 70ms);
  }

  .tools {
    flex: none;
    display: flex;
    justify-content: center;
    gap: 8px;
    padding: 0 12px 6px;
  }
  .tool {
    flex: 1;
    max-width: 140px;
    min-height: var(--tap);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border: 2px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    color: var(--text);
    font-weight: 700;
    font-size: 0.92rem;
    white-space: nowrap;
  }
  .tool:active:not(:disabled) {
    background: var(--surface-2);
  }
  .tool:disabled {
    opacity: 0.45;
  }

  .cluebar {
    flex: none;
    display: flex;
    align-items: stretch;
    gap: 4px;
    margin: 0 6px;
    min-height: 64px;
    background: var(--surface);
    border-radius: 20px;
  }
  .nav {
    flex: none;
    width: 48px;
    border: 0;
    background: transparent;
    color: var(--text);
    display: grid;
    place-items: center;
    border-radius: var(--radius);
  }
  .nav:active:not(:disabled) {
    background: color-mix(in srgb, var(--text) 10%, transparent);
  }
  .nav:disabled {
    opacity: 0.35;
  }
  .clue {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: 6px 2px;
    border: 0;
    background: transparent;
    color: var(--text);
    text-align: center;
  }
  .cn {
    font-size: 0.85rem;
    font-weight: 700;
    color: var(--muted);
    animation: slide 0.16s ease-out;
  }
  .cn small {
    font-weight: 600;
  }
  .ct {
    font-size: 1.12rem;
    font-weight: 700;
    line-height: 1.2;
    animation: slide 0.16s ease-out;
  }

  .note {
    margin: 0 0 12px;
    color: var(--muted);
  }
  .opts {
    display: grid;
    gap: 8px;
  }
  h3 {
    margin: 14px 0 6px;
    font-size: 1.1rem;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .row {
    width: 100%;
    min-height: var(--tap);
    display: grid;
    grid-template-columns: 28px 1fr auto;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border: 0;
    border-radius: var(--radius-sm);
    background: transparent;
    color: var(--text);
    text-align: left;
    font-size: 1rem;
  }
  .row b {
    color: var(--accent);
  }
  .row small {
    color: var(--muted);
  }
  .row.full span {
    opacity: 0.55;
  }
  .row.on {
    background: color-mix(in srgb, var(--accent) 20%, var(--surface));
  }

  /* short phones: give the height back to the grid so its cells stay near the 44 px tap size */
  @media (max-height: 700px) {
    .big :global(.wrap) {
      padding: 2px 8px;
    }
    .tools {
      padding-bottom: 2px;
    }
    .cluebar {
      min-height: 52px;
    }
    .clue {
      padding: 2px;
    }
    .ct {
      font-size: 0.95rem;
    }
  }

  @keyframes type {
    from {
      transform: scale(0.55);
      opacity: 0.2;
    }
  }
  @keyframes pop {
    40% {
      transform: scale(1.08);
      background: var(--ok);
      color: var(--ok-ink);
    }
  }
  @keyframes win {
    0%,
    100% {
      transform: none;
    }
    45% {
      transform: scale(1.1);
      background: var(--ok);
      color: var(--ok-ink);
    }
  }
  @keyframes shake {
    25% {
      transform: translateX(-2px);
    }
    75% {
      transform: translateX(2px);
    }
  }
  @keyframes slide {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .ch.typed,
    .cell.pop,
    .cell.shake,
    .cell.win,
    .cn,
    .ct {
      animation: none;
    }
  }
</style>
