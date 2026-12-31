<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import { WORD_LEN, feedback, isOver, isSolved, keyMarks, setHard, submitGuess } from '../../../../games/guess/rules';
  import type { GuessPuzzle, GuessState, Mark } from '../../../../games/guess/rules';
  import Keyboard from '../../components/Keyboard.svelte';
  import Icon from '../../components/Icon.svelte';

  let { puzzle, state: st, update, ctx }: GameProps<GuessPuzzle, GuessState> = $props();

  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STAGGER = reduced ? 0 : 170; // ms between tiles turning over
  const FLIP = reduced ? 0 : 450; // ms one tile takes
  const REVEAL = STAGGER * (WORD_LEN - 1) + FLIP;
  const PRAISE = ['Genius!', 'Magnificent!', 'Impressive!', 'Splendid!', 'Great!', 'Phew!'];

  /** Letters typed into the current row. Not saved: only submitted guesses are part of the game state. */
  let cur = $state('');
  /** Row whose tiles are turning over right now. */
  let revealRow = $state<number | null>(null);
  let busy = $state(false);
  let shaking = $state(false);
  let note = $state('');
  let seenLen = untrack(() => st.guesses.length);
  let noteTimer: ReturnType<typeof setTimeout> | undefined;
  let revealTimer: ReturnType<typeof setTimeout> | undefined;
  /** Enter pressed while the previous row was still turning over: submitted as soon as the row is done. */
  let queuedEnter = false;

  const guesses = $derived(st.guesses);
  const solved = $derived(isSolved(puzzle, st));
  const over = $derived(ctx.done || isOver(puzzle, st));
  const marks = $derived(guesses.map((g) => feedback(g, puzzle.answer)));
  /** The keyboard learns a guess only after its tiles have turned over. */
  const keyStates = $derived(keyMarks(puzzle.answer, revealRow === null ? guesses : guesses.filter((_, i) => i !== revealRow)));
  const rows = $derived(
    Array.from({ length: puzzle.max }, (_, r) => {
      const word = guesses[r];
      const letters = word ?? (r === guesses.length && !over ? cur : '');
      return { letters, marks: word !== undefined ? (marks[r] as Mark[]) : null, active: word === undefined && r === guesses.length && !over };
    }),
  );
  const status = ['miss', 'near', 'ok'] as const;
  const spoken = ['absent', 'in the word, wrong place', 'correct'];
  const headline = $derived(
    over
      ? revealRow !== null
        ? ''
        : solved
        ? (PRAISE[st.guesses.length - 1] ?? 'Solved!')
        : `The word was ${puzzle.answer.toUpperCase()}`
      : note,
  );

  function say(text: string, ms = 1900) {
    note = text;
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => (note = ''), ms);
  }
  function reject(text: string) {
    say(text);
    shaking = true;
    ctx.haptic('err');
  }

  function submit() {
    queuedEnter = false;
    if (cur.length < WORD_LEN) return reject('Not enough letters');
    const res = submitGuess(puzzle, st, cur);
    if (!res.ok) return reject(res.reason);
    const next = res.state;
    revealRow = next.guesses.length - 1;
    busy = true;
    note = '';
    seenLen = next.guesses.length;
    cur = '';
    clearTimeout(revealTimer);
    revealTimer = setTimeout(() => {
      busy = false;
      revealRow = null;
      if (!isOver(puzzle, next)) ctx.haptic('ok');
      if (queuedEnter && !isOver(puzzle, next)) submit();
    }, REVEAL + (isSolved(puzzle, next) ? 1000 : 80));
    // Saved at once, so a reload or a closed tab at any moment keeps the guess; only the animation is local.
    update(next);
  }

  function onkey(k: string) {
    if (over) return;
    if (k === 'Enter') {
      if (busy) queuedEnter = true;
      else submit();
    } else if (k === 'Backspace') {
      queuedEnter = false;
      cur = cur.slice(0, -1);
    } else if (cur.length < WORD_LEN) {
      cur += k;
    }
  }

  function toggleHard(e: MouseEvent & { currentTarget: HTMLButtonElement }) {
    // a pointer click leaves focus on the switch, where a physical Enter would flip it again instead of submitting
    if (e.detail > 0) e.currentTarget.blur();
    if (over || puzzle.forced || st.guesses.length > 0) return;
    const next = setHard(st, !st.hard);
    ctx.haptic('tap');
    say(next.hard ? 'Hard mode: revealed hints must be used' : 'Hard mode off');
    update(next);
  }

  // Another device moved this puzzle on while it sat open: drop what was half-typed.
  $effect(() => {
    const n = st.guesses.length;
    untrack(() => {
      if (n !== seenLen) {
        seenLen = n;
        cur = '';
        revealRow = null;
        busy = false;
        queuedEnter = false;
      }
    });
  });

  onMount(() => () => {
    clearTimeout(noteTimer);
    clearTimeout(revealTimer);
  });
</script>

<div class="five" data-testid="five">
  <div class="top" class:over>
    {#if over}
      <span class="badge" data-testid="mode-badge">{st.hard ? 'Hard mode' : 'Standard'}</span>
      {#if !solved && revealRow === null}
        <!-- the shell's result sheet covers the board and the note on a phone, so the answer also sits up here -->
        <span class="answer" data-testid="answer">The word was <b>{puzzle.answer.toUpperCase()}</b></span>
      {/if}
    {:else}
      <button
        type="button"
        class="hard"
        class:on={st.hard}
        role="switch"
        aria-checked={st.hard}
        disabled={puzzle.forced || st.guesses.length > 0}
        onclick={toggleHard}
        data-testid="hard-toggle"
      >
        <span class="track" aria-hidden="true"><span class="knob"></span></span>
        <span>Hard mode</span>
        {#if puzzle.forced || st.guesses.length > 0}<span class="lock"><Icon name="lock" size="16px" /></span>{/if}
      </button>
    {/if}
    <span class="count" data-testid="guess-count">{over ? `${solved ? st.guesses.length : 'X'} / ${puzzle.max}` : `Guess ${st.guesses.length + 1} of ${puzzle.max}`}</span>
  </div>

  <div class="stage">
    <div class="board play-surface" style="--tries:{puzzle.max}" data-testid="board" data-busy={busy} role="group" aria-label="Guesses">
      {#each rows as row, r (r)}
        <div
          class="row"
          class:shake={shaking && row.active}
          role="group"
          aria-label={`Guess ${r + 1}`}
          onanimationend={(e) => {
            if (e.animationName.includes('shake')) shaking = false;
          }}
        >
          {#each { length: WORD_LEN } as _, c (c)}
            {@const ch = row.letters[c] ?? ''}
            {@const m = row.marks?.[c] ?? null}
            <div
              class="cell {m === null ? '' : status[m]}"
              class:filled={ch !== ''}
              class:flip={revealRow === r && m !== null}
              class:bounce={solved && revealRow === r && m !== null}
              style="--d:{c * STAGGER}ms;--b:{reduced ? 0 : c * 70}ms"
              data-testid={`tile-${r}-${c}`}
              data-state={m === null ? 'empty' : status[m]}
              aria-label={ch === '' ? 'empty' : m === null ? ch : `${ch}, ${spoken[m]}`}
            >
              {ch}
            </div>
          {/each}
        </div>
      {/each}
    </div>
  </div>

  <div class="note" class:end={over} class:lost={over && !solved} role="status" aria-live="polite" data-testid="note">{headline}</div>

  <Keyboard {onkey} states={keyStates} disabled={over} />
</div>

<style>
  .five {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 12px;
    min-height: var(--tap);
  }
  .top.over {
    min-height: 30px;
  }
  .badge {
    font-weight: 600;
    font-size: 0.9rem;
    color: var(--muted);
  }
  .answer {
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--text);
    animation: fade 0.15s ease-out;
  }
  .answer b {
    letter-spacing: 0.08em;
    font-weight: 800;
  }
  .hard {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: var(--tap);
    padding: 0 6px;
    border: 0;
    background: none;
    font-weight: 600;
    font-size: 0.95rem;
  }
  .hard:disabled {
    cursor: default;
  }
  .hard:disabled:not(.on) {
    opacity: 0.55;
  }
  .track {
    position: relative;
    width: 38px;
    height: 22px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--muted) 50%, transparent);
    transition: background 0.18s;
    flex: none;
  }
  .knob {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: var(--surface);
    transition: transform 0.18s;
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.3);
  }
  .on .track {
    background: var(--accent);
  }
  .on .knob {
    transform: translateX(16px);
  }
  .lock {
    font-size: 0.8rem;
  }
  .count {
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    color: var(--muted);
  }

  .stage {
    flex: 1;
    min-height: 0;
    container-type: size;
    display: grid;
    place-items: center;
    padding: 4px 10px;
  }
  .board {
    --gap: 6px;
    --bw: min(100cqw, calc(100cqh * 5 / var(--tries)), 340px);
    display: grid;
    grid-template-rows: repeat(var(--tries), 1fr);
    gap: var(--gap);
    width: var(--bw);
    aspect-ratio: 5 / var(--tries);
  }
  .row {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: var(--gap);
    perspective: 500px;
  }
  .cell {
    --c: var(--surface);
    --ink: var(--text);
    display: grid;
    place-items: center;
    min-width: 0;
    min-height: 0;
    border: 2.5px solid var(--border);
    border-radius: 14px;
    background: var(--surface);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 600;
    font-size: calc(var(--bw) / 5 * 0.6);
    line-height: 1;
    text-transform: uppercase;
  }
  .cell.filled {
    border-color: var(--accent);
    animation: pop 0.1s ease-out;
  }
  .cell.ok {
    --c: var(--ok);
    --ink: var(--ok-ink);
  }
  .cell.near {
    --c: var(--near);
    --ink: var(--near-ink);
  }
  .cell.miss {
    --c: var(--miss);
    --ink: var(--miss-ink);
  }
  .cell.ok,
  .cell.near,
  .cell.miss {
    background: var(--c);
    border-color: var(--c);
    color: var(--ink);
    animation: none;
  }
  /* a grey tile in dark mode is nearly the page colour: keep a hairline so the row still reads */
  :global(:root[data-theme='dark']) .cell.miss {
    border-color: var(--border);
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .cell.miss {
      border-color: var(--border);
    }
  }
  .cell.flip {
    animation: flip 0.45s ease-in-out var(--d) both;
  }
  .cell.bounce {
    animation:
      flip 0.45s ease-in-out var(--d) both,
      bounce 0.5s ease-out calc(1.13s + var(--b)) forwards;
  }

  .row.shake {
    animation: shake 0.45s ease-in-out;
  }

  .note {
    flex: none;
    min-height: 32px;
    padding: 2px 12px 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    text-align: center;
    font-weight: 700;
    color: var(--text);
    animation: fade 0.15s ease-out;
  }
  .note:empty {
    animation: none;
  }
  .note.end {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.3rem;
    color: var(--ok-text);
  }
  .note.end.lost {
    color: var(--text);
  }

  @keyframes pop {
    50% {
      transform: scale(1.1);
    }
  }
  @keyframes flip {
    0% {
      transform: rotateX(0);
      background: var(--surface);
      border-color: var(--accent);
      color: var(--text);
    }
    49% {
      transform: rotateX(90deg);
      background: var(--surface);
      border-color: var(--accent);
      color: var(--text);
    }
    50% {
      transform: rotateX(90deg);
      background: var(--c);
      border-color: var(--c);
      color: var(--ink);
    }
    100% {
      transform: rotateX(0);
      background: var(--c);
      border-color: var(--c);
      color: var(--ink);
    }
  }
  @keyframes bounce {
    0%,
    100% {
      transform: translateY(0);
    }
    40% {
      transform: translateY(-14%);
    }
    70% {
      transform: translateY(3%);
    }
  }
  @keyframes shake {
    0%,
    100% {
      transform: translateX(0);
    }
    15%,
    55% {
      transform: translateX(-7px);
    }
    35%,
    75% {
      transform: translateX(7px);
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
      transform: translateY(3px);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .cell,
    .row,
    .note,
    .knob,
    .track {
      animation: none !important;
      transition: none !important;
    }
  }
</style>
