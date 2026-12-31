<script lang="ts">
  import { tick } from 'svelte';
  import { accuse, autoCrossed, blockCount, closedUnsolved, conflicts, MAX_WRONG, shown, strikesLeft, tapCell, ticks, toggleUsed, undo, useHint } from '../../../../games/mystery/board';
  import type { AlibiPuzzle, AlibiState } from '../../../../games/mystery/types';
  import type { GameProps } from '../../../../games/core/types';
  import Sheet from '../../components/Sheet.svelte';
  import Icon from '../../components/Icon.svelte';
  import { toast } from '../../lib/toast.svelte';
  import { ui } from '../../lib/ui.svelte';

  let { puzzle, state: gs, update, ctx }: GameProps<AlibiPuzzle, AlibiState> = $props();

  const KIND_ICON = { room: '📍', item: '🎒', time: '🕒' } as const;

  /** 'list': every clue in a short scroll area; 'one': a single clue with arrows (for short screens). */
  let cluesMode = $state<'list' | 'one'>(typeof innerHeight === 'number' && innerHeight < 700 ? 'one' : 'list');
  /** In 'one' mode: 0 is the crime line, i is clue i - 1. */
  let cur = $state(0);
  let stickyH = $state(0);
  let sel = $state<{ b: number; s: number; v: number } | null>(null);
  let flash = $state<string | null>(null);
  let accuseOpen = $state(false);
  let pick = $state(-1);
  let scroller = $state<HTMLDivElement>();

  const listMode = $derived(cluesMode === 'list');
  const over = $derived(gs.solved || closedUnsolved(gs));
  const locked = $derived(ctx.done || over);
  const left = $derived(strikesLeft(gs));
  const usedCount = $derived(gs.used.length);
  const culprit = $derived(puzzle.suspects[puzzle.culprit]!);
  const cellKey = (b: number, s: number, v: number) => `${b}-${s}-${v}`;

  $effect(() => {
    if (over) {
      scroller?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  });

  function step(d: number) {
    cur = Math.min(puzzle.clues.length, Math.max(0, cur + d));
    ctx.haptic('tap');
  }

  function cellLabel(b: number, s: number, v: number): string {
    const sh = shown(puzzle, gs, b, s, v);
    const what = sh === 2 ? 'ticked' : sh === 1 ? 'crossed out' : 'blank';
    return `${puzzle.suspects[s]!.name}, ${puzzle.cats[b]!.values[v]!.name}: ${what}`;
  }

  function tap(b: number, s: number, v: number) {
    if (locked) return;
    sel = { b, s, v };
    flash = null;
    const next = tapCell(puzzle, gs, b, s, v);
    ctx.haptic(shown(puzzle, next, b, s, v) === 2 ? 'ok' : 'tap');
    update(next);
  }

  function doUndo() {
    if (locked || gs.undo.length === 0) return;
    ctx.haptic('tap');
    update(undo(gs));
  }

  async function doHint() {
    if (locked) return;
    const r = useHint(puzzle, gs, sel?.b ?? 0);
    if (!r) {
      toast('Every true square is already ticked');
      return;
    }
    const { b, s, v } = r.cell;
    ctx.hint();
    ctx.haptic('ok');
    sel = r.cell;
    flash = cellKey(b, s, v);
    update(r.state);
    toast(`Hint: ${puzzle.suspects[s]!.emoji} ${puzzle.suspects[s]!.name} ↔ ${puzzle.cats[b]!.values[v]!.name}`);
    await tick();
    scroller?.querySelector(`[data-cell="${cellKey(b, s, v)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function openAccuse() {
    if (locked) return;
    pick = -1;
    accuseOpen = true;
  }

  function confirmAccuse() {
    if (pick < 0 || locked) return;
    const who = puzzle.suspects[pick]!;
    const next = accuse(puzzle, gs, pick);
    accuseOpen = false;
    if (!next.solved) {
      ctx.haptic('err');
      toast(next.wrong.length >= MAX_WRONG ? `${who.name} was innocent. The case is closed.` : `${who.name}'s alibi holds. ${MAX_WRONG - next.wrong.length} ${MAX_WRONG - next.wrong.length === 1 ? 'chance' : 'chances'} left.`);
    }
    update(next);
  }

  function useClue(i: number) {
    if (ctx.done) return;
    ctx.haptic('tap');
    update(toggleUsed(gs, i));
  }

  /** Arrow keys walk the grid inside a block; Home/End jump to the row ends. */
  function cellKey_(e: KeyboardEvent, b: number, s: number, v: number) {
    const n = puzzle.n;
    let ns = s;
    let nv = v;
    if (e.key === 'ArrowUp') ns = Math.max(0, s - 1);
    else if (e.key === 'ArrowDown') ns = Math.min(n - 1, s + 1);
    else if (e.key === 'ArrowLeft') nv = Math.max(0, v - 1);
    else if (e.key === 'ArrowRight') nv = Math.min(n - 1, v + 1);
    else if (e.key === 'Home') nv = 0;
    else if (e.key === 'End') nv = n - 1;
    else return;
    e.preventDefault();
    (scroller?.querySelector(`[data-cell="${cellKey(b, ns, nv)}"]`) as HTMLElement | null)?.focus();
  }

  function windowKey(e: KeyboardEvent) {
    if (ui.modalCount > 0 || accuseOpen || e.defaultPrevented) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      doUndo();
    }
  }
</script>

<svelte:window onkeydown={windowKey} />

<div class="alibi" data-testid="alibi" data-over={over}>
  <div class="scroll" bind:this={scroller} data-testid="alibi-scroll" style:scroll-padding-top={`${stickyH + 8}px`}>
    <div class="left">
      <section class="case" aria-label="The case">
        <div class="case-head">
          <span class="seal" aria-hidden="true">{puzzle.emoji}</span>
          <div class="case-title">
            <h2>{puzzle.title}</h2>
            <p class="scene">{puzzle.scene}</p>
          </div>
          {#key gs.wrong.length}
            <div class="strikes" class:hit={gs.wrong.length > 0} role="img" aria-label={`${gs.wrong.length} of ${MAX_WRONG} wrong accusations`} data-testid="strikes" title="Wrong accusations">
              {#each Array.from({ length: MAX_WRONG }) as _, i (i)}<span class="pip" class:on={i < gs.wrong.length}></span>{/each}
            </div>
          {/key}
        </div>
        <p class="crime" data-testid="crime">{puzzle.crime}</p>
        <ul class="suspects" aria-label="Suspects">
          {#each puzzle.suspects as s, i (i)}
            <li class:cleared={gs.wrong.includes(i)} class:guilty={over && i === puzzle.culprit}>
              <span aria-hidden="true">{s.emoji}</span> <b>{s.name}</b> <i>{s.trait}</i>
            </li>
          {/each}
        </ul>
      </section>

      {#if over}
        <section class="verdict" class:solved={gs.solved} data-testid="epilogue">
          <h3>{gs.solved ? '🎉 Case solved' : '🔒 Case closed, unsolved'}</h3>
          <p class="who">{culprit.emoji} <b>{culprit.name}</b> did it.</p>
          <p>{puzzle.epilogue}</p>
        </section>
      {/if}

      <!-- On a phone this panel sticks to the top of the scroll area, so a clue stays in view while the board scrolls under it. -->
      <div class="sticky" bind:clientHeight={stickyH} data-testid="clues-sticky">
        <section class="clues" aria-label="Clues">
          <div class="clues-head">
            <span class="ttl">Clues</span>
            <span class="count">{usedCount}/{puzzle.clues.length} used</span>
            <button type="button" class="mode" aria-pressed={!listMode} onclick={() => (cluesMode = listMode ? 'one' : 'list')} data-testid="clues-toggle">
              {listMode ? 'One at a time' : 'Show all'}
            </button>
          </div>
          {#if listMode}
            <ol class="clue-list" data-testid="clues-list">
              <li class="given-row"><span class="num" aria-hidden="true">📌</span><span class="txt">{puzzle.crime}</span></li>
              {#each puzzle.clues as c, i (i)}
                {@const used = gs.used.includes(i)}
                <li>
                  <button type="button" class="clue" class:used aria-pressed={used} onclick={() => useClue(i)} data-testid={`clue-${i}`}>
                    <span class="num">{i + 1}</span>
                    <span class="txt">{c.text}</span>
                  </button>
                </li>
              {/each}
            </ol>
          {:else}
            <div class="one-row">
              <button type="button" class="nav" aria-label="Previous clue" disabled={cur === 0} onclick={() => step(-1)} data-testid="clues-prev"><Icon name="left" size="24px" /></button>
              {#if cur === 0}
                <p class="clue given-row one" data-testid="one-given"><span class="num" aria-hidden="true">📌</span><span class="txt">{puzzle.crime}</span></p>
              {:else}
                {@const i = cur - 1}
                {@const used = gs.used.includes(i)}
                <button type="button" class="clue one" class:used aria-pressed={used} onclick={() => useClue(i)} data-testid={`clue-${i}`}>
                  <span class="num">{cur}</span>
                  <span class="txt">{puzzle.clues[i]!.text}</span>
                </button>
              {/if}
              <button type="button" class="nav" aria-label="Next clue" disabled={cur === puzzle.clues.length} onclick={() => step(1)} data-testid="clues-next"><Icon name="right" size="24px" /></button>
            </div>
          {/if}
        </section>
      </div>
    </div>

    <section class="boards" aria-label="Deduction board">
      <p class="tip top">Tap a square: ✕ rules it out, ✓ confirms it. A ✓ crosses out the rest of its row and column. Tap a clue to strike it off once used.</p>
      {#each puzzle.cats as cat, b (b)}
        <div class="bblock" data-testid={`block-${b}`}>
          <h3><span aria-hidden="true">{KIND_ICON[cat.kind]}</span> {cat.label}</h3>
          <div class="grid" style:--cols={puzzle.n} role="group" aria-label={cat.label}>
            <span class="corner"></span>
            {#each cat.values as val, v (v)}
              <span class="colh" class:hl={sel && sel.b === b && sel.v === v} class:time={cat.kind === 'time'} title={val.name}>
                {#if cat.kind !== 'time'}<span class="e" aria-hidden="true">{val.emoji}</span>{/if}
                <span class="l">{val.short}</span>
              </span>
            {/each}
            {#each puzzle.suspects as sus, s (s)}
              <span class="rowh" class:hl={sel && sel.b === b && sel.s === s} title={sus.name}>
                <span class="e" aria-hidden="true">{sus.emoji}</span><span class="l">{sus.name}</span>
              </span>
              {#each cat.values as _, v (v)}
                {@const sh = shown(puzzle, gs, b, s, v)}
                <button
                  type="button"
                  class="cell"
                  class:x={sh === 1}
                  class:auto={sh === 1 && autoCrossed(puzzle, gs, b, s, v)}
                  class:t={sh === 2}
                  class:bad={conflicts(puzzle, gs, b, s, v)}
                  class:ray={sel && sel.b === b && (sel.s === s || sel.v === v)}
                  class:flash={flash === cellKey(b, s, v)}
                  disabled={locked}
                  aria-label={cellLabel(b, s, v)}
                  data-cell={cellKey(b, s, v)}
                  data-testid={`cell-${b}-${s}-${v}`}
                  data-mark={sh}
                  onclick={() => tap(b, s, v)}
                  onfocus={() => (sel = { b, s, v })}
                  onkeydown={(e) => cellKey_(e, b, s, v)}
                >
                  {#if sh === 2}<span class="g" aria-hidden="true">✓</span>{:else if sh === 1}<span class="g" aria-hidden="true">✕</span>{/if}
                </button>
              {/each}
            {/each}
          </div>
        </div>
      {/each}
      <p class="tip bottom">{ticks(gs)} of {puzzle.n * blockCount(puzzle)} squares ticked</p>
    </section>
  </div>

  {#if !over}
    <div class="bar" data-testid="alibi-bar">
      <button type="button" class="btn" onclick={doUndo} disabled={locked || gs.undo.length === 0} data-testid="undo"><Icon name="undo" size="20px" /> Undo</button>
      <button type="button" class="btn" onclick={doHint} disabled={locked} data-testid="hint"><Icon name="bulb" size="20px" /> Hint{gs.hints > 0 ? ` · ${gs.hints}` : ''}</button>
      <button type="button" class="btn primary accuse" onclick={openAccuse} disabled={locked} data-testid="accuse-open"><Icon name="search" size="20px" weight={2.6} /> Accuse</button>
    </div>
  {/if}
</div>

<Sheet open={accuseOpen} title="Who did it?" onclose={() => (accuseOpen = false)} testid="accuse-sheet">
  <p class="crime sheet-crime">{puzzle.crime}</p>
  <p class="warn">
    {left === 1 ? 'Last chance.' : `${left} chances left.`} A wrong accusation counts as a hint.
  </p>
  <div class="sus-list" role="radiogroup" aria-label="Suspects">
    {#each puzzle.suspects as s, i (i)}
      {@const cleared = gs.wrong.includes(i)}
      <button
        type="button"
        class="sus"
        class:picked={pick === i}
        class:cleared
        role="radio"
        aria-checked={pick === i}
        disabled={cleared}
        onclick={() => {
          pick = i;
          ctx.haptic('tap');
        }}
        data-testid={`accuse-s-${i}`}
      >
        <span class="e" aria-hidden="true">{s.emoji}</span>
        <span class="nm"><b>{s.name}</b><i>{cleared ? 'alibi holds' : s.trait}</i></span>
        <span class="mark" aria-hidden="true">{pick === i ? '●' : ''}</span>
      </button>
    {/each}
  </div>
  <div class="sheet-actions">
    <button type="button" class="btn primary block" disabled={pick < 0} onclick={confirmAccuse} data-testid="accuse-confirm">
      {pick < 0 ? 'Pick a suspect' : `Accuse ${puzzle.suspects[pick]!.name}`}
    </button>
    <button type="button" class="btn block" onclick={() => (accuseOpen = false)}>Keep investigating</button>
  </div>
</Sheet>

<style>
  .alibi {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    touch-action: pan-y;
    padding: 4px 8px 16px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    scroll-padding-bottom: 12px;
  }
  .scroll > * {
    flex: none;
  }

  /* ---- case card ---- */
  .case {
    background: var(--surface);
    border: 0;
    border-radius: 22px;
    padding: 10px 12px 12px;
  }
  .case-head {
    display: flex;
    align-items: flex-start;
    gap: 10px;
  }
  .seal {
    font-size: 1.9rem;
    line-height: 1;
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    background: var(--surface-2);
    border-radius: 50%;
    flex: none;
  }
  .case-title {
    flex: 1;
    min-width: 0;
  }
  h2 {
    margin: 0;
    font-size: 1.3rem;
    line-height: 1.15;
  }
  .scene {
    margin: 2px 0 0;
    color: var(--muted);
    font-size: 0.92rem;
    line-height: 1.3;
  }
  .strikes {
    display: flex;
    gap: 5px;
    padding-top: 4px;
    flex: none;
  }
  .strikes.hit {
    animation: shake 0.4s ease-out;
  }
  .pip {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid var(--border);
    background: transparent;
    transition: background 0.2s;
  }
  .pip.on {
    background: var(--danger);
    border-color: var(--danger);
  }
  .crime {
    margin: 10px 0 8px;
    padding: 8px 10px;
    background: var(--tint, var(--surface-2));
    border-radius: 14px;
    font-weight: 700;
    line-height: 1.35;
  }
  .suspects {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .suspects li {
    font-size: 0.86rem;
    padding: 4px 11px;
    border: 1.5px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
    white-space: nowrap;
  }
  .suspects i {
    color: var(--muted);
    font-style: normal;
  }
  .suspects li.cleared {
    opacity: 0.55;
    text-decoration: line-through;
  }
  .suspects li.guilty {
    border-color: var(--danger);
    color: var(--danger);
    font-weight: 700;
  }

  /* ---- verdict ---- */
  .verdict {
    border: 2px solid var(--danger);
    background: var(--surface);
    border-radius: var(--radius);
    padding: 10px 14px 12px;
    animation: pop 0.35s ease-out;
  }
  .verdict.solved {
    border-color: var(--ok);
  }
  .verdict h3 {
    margin: 0 0 4px;
    font-size: 1.1rem;
  }
  .verdict p {
    margin: 4px 0 0;
    line-height: 1.4;
  }
  .verdict .who {
    font-size: 1.1rem;
  }

  /* ---- clues ---- */
  .left {
    display: contents;
  }
  .sticky {
    position: sticky;
    top: 0;
    z-index: 4;
    margin: 0 -8px;
    padding: 4px 8px 8px;
    background: var(--bg);
  }
  .clues {
    background: var(--surface);
    border: 0;
    border-radius: 22px;
    overflow: hidden;
    box-shadow: 0 6px 12px -8px rgb(94 56 38 / 0.4);
  }
  .clues-head {
    min-height: var(--tap);
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 6px 0 14px;
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.12rem;
  }
  .clues-head .count {
    flex: 1;
    font-family: var(--font);
    color: var(--muted);
    font-weight: 600;
    font-size: 0.88rem;
  }
  .mode {
    min-height: var(--tap);
    padding: 0 10px;
    background: transparent;
    border: 0;
    color: var(--accent);
    font-family: var(--font);
    font-weight: 700;
    font-size: 0.92rem;
  }
  .clue-list {
    list-style: none;
    margin: 0;
    padding: 0 6px 4px;
    max-height: 30dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    touch-action: pan-y;
    border-top: 1px solid var(--border);
  }
  .clue,
  .given-row {
    width: 100%;
    min-height: var(--tap);
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 8px;
    background: transparent;
    border: 0;
    border-top: 1px solid var(--border);
    text-align: left;
    line-height: 1.3;
    font-size: 0.95rem;
    border-radius: 0;
  }
  li:first-child > .clue,
  li.given-row:first-child {
    border-top: 0;
  }
  li.given-row {
    font-weight: 600;
    background: var(--surface-2);
    border-radius: var(--radius-sm);
  }
  .num {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    display: grid;
    place-items: center;
    font-size: 0.75rem;
    font-weight: 700;
    background: var(--surface-2);
    color: var(--muted);
  }
  .given-row .num {
    background: transparent;
    font-size: 0.95rem;
  }
  .clue.used .txt {
    text-decoration: line-through;
    text-decoration-thickness: 2px;
    text-decoration-color: var(--muted);
    opacity: 0.5;
  }
  .clue.used .num {
    background: var(--ok);
    color: var(--ok-ink);
    font-size: 0;
  }
  .clue.used .num::after {
    content: '✓';
    font-size: 0.8rem;
  }
  .clue:active {
    background: var(--surface-2);
  }
  .one-row {
    display: flex;
    align-items: stretch;
    border-top: 1px solid var(--border);
  }
  .one-row .clue {
    flex: 1;
    min-width: 0;
    border-top: 0;
    min-height: 56px;
  }
  .nav {
    flex: none;
    width: 44px;
    min-height: 56px;
    padding: 0;
    background: transparent;
    border: 0;
    font-size: 1.6rem;
    line-height: 1;
    color: var(--accent);
  }
  .nav:disabled {
    opacity: 0.3;
  }
  .tip {
    margin: 0;
    padding: 6px 12px 8px;
    font-size: 0.86rem;
    color: var(--muted);
  }
  .tip.top {
    padding: 0 4px;
  }
  .tip.bottom {
    text-align: center;
    padding: 0;
  }

  /* ---- board ---- */
  .boards {
    display: flex;
    flex-direction: column;
    gap: 10px;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: pan-y;
  }
  .bblock {
    background: var(--surface);
    border: 0;
    border-radius: 22px;
    padding: 8px 6px 10px;
  }
  .bblock h3 {
    margin: 0 0 6px 6px;
    font-size: 1.12rem;
  }
  .grid {
    display: grid;
    grid-template-columns: clamp(74px, 21vw, 96px) repeat(var(--cols), minmax(0, 1fr));
    gap: 4px 3px;
    align-items: stretch;
  }
  .colh {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 1px;
    min-width: 0;
    padding: 2px 0 4px;
    border-radius: var(--radius-sm);
    text-align: center;
    line-height: 1.1;
  }
  .colh .e {
    font-size: 1.2rem;
  }
  .colh .l {
    max-width: 100%;
    font-size: clamp(0.6rem, 2.7vw, 0.78rem);
    font-weight: 600;
    letter-spacing: -0.03em;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .colh.time .l {
    font-size: clamp(0.68rem, 3.1vw, 0.85rem);
    font-weight: 700;
    line-height: 1.3;
    overflow: visible;
    color: var(--text);
  }
  .rowh {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    padding: 0 3px;
    border-radius: var(--radius-sm);
    font-weight: 700;
    font-size: 0.88rem;
  }
  .rowh .e {
    font-size: 1.15rem;
    flex: none;
  }
  .rowh .l {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .colh.hl .l {
    color: var(--text);
    font-weight: 700;
  }
  .colh.hl,
  .rowh.hl {
    background: var(--surface-2);
  }

  .cell {
    position: relative;
    min-height: 46px;
    min-width: 0;
    padding: 0;
    display: grid;
    place-items: center;
    border: 1.5px solid var(--border);
    border-radius: 13px;
    background: var(--bg);
    color: var(--muted);
    touch-action: manipulation;
    transition: background 0.12s, border-color 0.12s;
  }
  .cell.ray {
    background: var(--surface-2);
  }
  .cell:disabled {
    opacity: 1;
    cursor: default;
  }
  .cell .g {
    font-size: 1.1rem;
    font-weight: 800;
    line-height: 1;
    animation: pop 0.18s ease-out;
  }
  .cell.x .g {
    font-size: 0.95rem;
    font-weight: 600;
  }
  .cell.auto .g {
    opacity: 0.45;
    animation: none;
  }
  .cell.t {
    background: var(--ok);
    border-color: var(--ok);
    color: var(--ok-ink);
  }
  .cell.t .g {
    font-size: 1.4rem;
  }
  .cell.bad {
    background: var(--danger);
    border-color: var(--danger);
    color: var(--danger-ink);
  }
  .cell.flash {
    animation: ring 1.2s ease-out 2;
  }
  .cell:focus-visible {
    outline-offset: 0;
    z-index: 1;
  }

  /* ---- bottom bar ---- */
  .bar {
    flex: none;
    display: grid;
    grid-template-columns: 1fr 1fr 1.5fr;
    gap: 8px;
    padding: 8px 12px calc(8px + var(--sab));
    background: var(--surface);
    border-radius: 24px 24px 0 0;
    box-shadow: 0 -4px 14px rgb(94 56 38 / 0.1);
  }
  .bar .btn {
    padding: 0 8px;
    min-height: 48px;
    white-space: nowrap;
  }
  .bar .btn:disabled {
    opacity: 0.45;
  }
  .accuse {
    font-size: 1.02rem;
  }

  /* ---- accuse sheet ---- */
  .sheet-crime {
    margin-top: 0;
    font-size: 0.95rem;
  }
  .warn {
    margin: 0 0 10px;
    color: var(--muted);
    font-size: 0.88rem;
  }
  .sus-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .sus {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 52px;
    padding: 4px 14px;
    border: 2px solid var(--border);
    border-radius: var(--radius);
    background: var(--bg);
    text-align: left;
  }
  .sus .e {
    font-size: 1.6rem;
  }
  .sus .nm {
    flex: 1;
    display: flex;
    flex-direction: column;
    line-height: 1.2;
  }
  .sus .nm i {
    font-style: normal;
    color: var(--muted);
    font-size: 0.82rem;
  }
  .sus.picked {
    border-color: var(--accent);
    background: var(--surface-2);
  }
  .sus .mark {
    color: var(--accent);
    font-size: 1.1rem;
  }
  .sus.cleared {
    opacity: 0.5;
  }
  .sus.cleared .nm b {
    text-decoration: line-through;
  }
  .sheet-actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
  }
  .sheet-actions .btn:disabled {
    opacity: 0.5;
  }

  @keyframes pop {
    from {
      transform: scale(0.6);
      opacity: 0;
    }
  }
  @keyframes shake {
    20% {
      transform: translateX(-4px);
    }
    40% {
      transform: translateX(4px);
    }
    60% {
      transform: translateX(-3px);
    }
    80% {
      transform: translateX(2px);
    }
  }
  @keyframes ring {
    0% {
      box-shadow: 0 0 0 0 var(--accent);
    }
    70% {
      box-shadow: 0 0 0 8px transparent;
    }
    100% {
      box-shadow: 0 0 0 0 transparent;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .strikes.hit,
    .verdict,
    .cell .g,
    .cell.flash {
      animation: none;
    }
    .cell {
      transition: none;
    }
  }
</style>
