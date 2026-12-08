<script lang="ts">
  import { onDestroy } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import type { SpiderPuzzle } from '../../../../games/spider/index';
  import { COLS, canDeal, canMove, isMovable, play, rankTargets, undoLast } from '../../../../games/spider/rules';
  import type { Action, SpiderState } from '../../../../games/spider/rules';
  import { Hinter } from '../../../../games/spider/solver';
  import { GLYPHS, PAD, RANKS, RANK_NAMES, SUIT_NAMES, layout } from './layout';
  import { ui } from '../../lib/ui.svelte';

  let { puzzle, state: bd, update, ctx }: GameProps<SpiderPuzzle, SpiderState> = $props();

  // Remembers the winning line a hint found, so pressing Hint again follows it instead of searching afresh.
  const hinter = $derived(new Hinter(puzzle.stock));

  let tw = $state(0);
  let th = $state(0);
  let tableEl: HTMLDivElement | undefined;
  const L = $derived(tw > 0 && th > 0 ? layout(tw, th, bd.cols, bd.down) : null);

  const suitOf = (c: number) => (c / 13) | 0;
  const rankOf = (c: number) => c % 13;

  // Transient, per-board feedback. Each remembers the board object it belongs to, so any later change of
  // the board (a move, an undo, a sync from another device) retires it without bookkeeping.
  // $state.raw: these hold board references, which a deep proxy would break.
  type At<T> = T & { at: SpiderState };
  let sel = $state.raw<At<{ col: number; idx: number }> | null>(null);
  let hintMv = $state.raw<At<{ action: Action }> | null>(null);
  let landing = $state.raw<At<{ col: number; from: number }> | null>(null);
  let dealt = $state.raw<{ at: SpiderState } | null>(null);
  let flash = $state.raw<At<{ col: number }> | null>(null);
  let warn = $state.raw<{ at: SpiderState } | null>(null);
  let cursor = $state.raw<{ col: number; idx: number } | null>(null);
  let shake = $state('');
  let msg = $state('');
  let drag = $state.raw<{ col: number; idx: number; x: number; y: number; over: number } | null>(null);

  let msgTimer: ReturnType<typeof setTimeout> | undefined;
  let shakeTimer: ReturnType<typeof setTimeout> | undefined;
  let hintTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string, ms = 2400) {
    msg = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => (msg = ''), ms);
  }
  /** A successful action retires any old message, so the move counter comes back. */
  function hush() {
    msg = '';
    clearTimeout(msgTimer);
  }
  function rattle(key: string) {
    shake = key;
    clearTimeout(shakeTimer);
    shakeTimer = setTimeout(() => (shake = ''), 320);
  }
  onDestroy(() => {
    clearTimeout(msgTimer);
    clearTimeout(shakeTimer);
    clearTimeout(hintTimer);
    clearTimeout(down?.lp);
  });

  const live = <T extends { at: SpiderState }>(x: T | null): T | null => (x && x.at === bd ? x : null);
  const selNow = $derived(live(sel));
  const hintNow = $derived(live(hintMv));
  const landNow = $derived(live(landing));
  const dealtNow = $derived(live(dealt));
  const flashNow = $derived(live(flash));
  const warnNow = $derived(live(warn));
  const hintDeal = $derived(hintNow?.action.kind === 'deal');

  // --- actions -----------------------------------------------------------------------------------

  /** Play a move from `base` (the live board, or the board a cycling tap started from). */
  function doMove(from: number, idx: number, to: number, base: SpiderState = bd): SpiderState | null {
    const next = play(puzzle.stock, base, { kind: 'move', from, idx, to });
    if (!next) return null;
    const removed = next.found.length > base.found.length;
    landing = removed ? null : { at: next, col: to, from: (base.cols[to] as number[]).length };
    flash = removed ? { at: next, col: to } : null;
    ctx.haptic(removed ? 'ok' : 'tap');
    hush();
    update(next);
    return next;
  }

  function deal() {
    if (ctx.done || bd.stock === 0) return;
    if (!canDeal(bd)) {
      say('Fill every empty column before dealing');
      warn = { at: bd };
      ctx.haptic('err');
      return;
    }
    const next = play(puzzle.stock, bd, { kind: 'deal' });
    if (!next) return;
    dealt = { at: next };
    flash = next.found.length > bd.found.length ? { at: next, col: -1 } : null;
    ctx.haptic(flash ? 'ok' : 'tap');
    hush();
    update(next);
  }

  function undo() {
    if (ctx.done) return;
    const next = undoLast(bd);
    if (!next) return;
    ctx.haptic('tap');
    hush();
    update(next);
  }

  function hint() {
    if (ctx.done) return;
    const a = hinter.next(bd);
    if (!a) {
      say('No new move to suggest. Try Undo.');
      ctx.haptic('err');
      return;
    }
    const next: SpiderState = { ...bd, hints: bd.hints + 1 };
    hintMv = { at: next, action: a };
    ctx.hint();
    hush();
    update(next);
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => (hintMv = null), 5000);
    if (a.kind === 'deal') say('Hint: deal a new row');
  }

  // --- taps --------------------------------------------------------------------------------------

  /** A tap that moved a run, so a second tap on it can try the next destination. */
  let cycle: { base: SpiderState; from: number; idx: number; n: number; dests: number[]; pos: number; result: SpiderState } | null = null;

  let tipShown = false;

  /** Where the run that just moved now starts, for the keyboard cursor to follow. */
  const landedAt = (next: SpiderState | null, to: number, n: number): { col: number; idx: number } | null =>
    next ? { col: to, idx: Math.max(0, (next.cols[to] as number[]).length - n) } : null;

  function tapCard(col: number, idx: number): { col: number; idx: number } | null {
    const cards = bd.cols[col] as number[];
    if (cycle && bd === cycle.result && cycle.dests.length > 1) {
      const to = cycle.dests[cycle.pos] as number;
      if (col === to && idx === (bd.cols[to] as number[]).length - cycle.n) {
        const pos = (cycle.pos + 1) % cycle.dests.length;
        const dest = cycle.dests[pos] as number;
        const next = doMove(cycle.from, cycle.idx, dest, cycle.base);
        if (next) cycle = { ...cycle, pos, result: next };
        return landedAt(next, dest, cycle?.n ?? 1);
      }
    }
    cycle = null;
    if (!isMovable(cards, bd.down[col] as number, idx)) {
      if (idx >= (bd.down[col] as number)) say('Only a run of one suit, in order, moves together');
      rattle(`${col}-${idx}`);
      ctx.haptic('err');
      return null;
    }
    const dests = rankTargets(bd, col, idx);
    if (dests.length === 0) {
      say('No place for that run');
      rattle(`${col}-${idx}`);
      ctx.haptic('err');
      return null;
    }
    const base = bd;
    const n = cards.length - idx;
    const next = doMove(col, idx, dests[0] as number);
    if (next) {
      cycle = { base, from: col, idx, n, dests, pos: 0, result: next };
      if (dests.length > 1 && !tipShown) {
        tipShown = true;
        say('Tap it again for another column', 3600);
      }
    }
    return landedAt(next, dests[0] as number, n);
  }

  function selectCard(col: number, idx: number) {
    cycle = null;
    if (!isMovable(bd.cols[col] as number[], bd.down[col] as number, idx)) {
      rattle(`${col}-${idx}`);
      ctx.haptic('err');
      return;
    }
    if (selNow && selNow.col === col && selNow.idx === idx) {
      sel = null;
      return;
    }
    hintMv = null; // acting on the hint: its outline would hide the selection
    sel = { at: bd, col, idx };
    ctx.haptic('tap');
  }

  /** With a run selected, a tap anywhere in a column tries to drop it there. */
  function dropSelected(col: number): { col: number; idx: number } | null {
    const s = selNow;
    if (!s) return null;
    sel = null;
    cycle = null;
    if (col === s.col) return null;
    if (!canMove(bd, s.col, s.idx, col)) {
      say('That run does not fit there');
      ctx.haptic('err');
      return null;
    }
    const n = (bd.cols[s.col] as number[]).length - s.idx;
    return landedAt(doMove(s.col, s.idx, col), col, n);
  }

  // --- pointer: tap, long-press or right-click to select, drag to move ----------------------------

  interface Down {
    id: number;
    col: number;
    idx: number;
    x: number;
    y: number;
    select: boolean;
    movable: boolean;
    dragging: boolean;
    longPressed: boolean;
    grabDy: number;
    lp?: ReturnType<typeof setTimeout>;
  }
  let down: Down | null = null;

  const colAt = (clientX: number): number => {
    const r = tableEl!.getBoundingClientRect();
    return Math.max(0, Math.min(COLS - 1, Math.floor((clientX - r.left - PAD) / (L?.cell ?? 1))));
  };

  function pdown(e: PointerEvent) {
    if (ctx.done || !L || down) return;
    // The card is found from where the finger landed, never from e.target: a card that is still
    // animating in (Deal) would otherwise swallow taps meant for the strip beneath it.
    const col = colAt(e.clientX);
    const y = e.clientY - tableEl!.getBoundingClientRect().top;
    const ys = L.ys[col] as number[];
    let idx = -1;
    if (ys.length > 0 && y >= (ys[0] as number) && y <= (ys[ys.length - 1] as number) + L.cardH) {
      idx = 0;
      while (idx + 1 < ys.length && (ys[idx + 1] as number) <= y) idx++;
    }
    const movable = idx >= 0 && isMovable(bd.cols[col] as number[], bd.down[col] as number, idx);
    const cardTop = idx >= 0 ? tableEl!.getBoundingClientRect().top + (ys[idx] as number) : e.clientY;
    down = {
      id: e.pointerId,
      col,
      idx,
      x: e.clientX,
      y: e.clientY,
      select: e.button === 2 || e.shiftKey,
      movable,
      dragging: false,
      longPressed: false,
      grabDy: e.clientY - cardTop,
    };
    try {
      tableEl!.setPointerCapture(e.pointerId);
    } catch {
      /* a synthetic pointer has nothing to capture */
    }
    if (movable && !down.select) {
      const d = down;
      d.lp = setTimeout(() => {
        if (down === d && !d.dragging) {
          d.longPressed = true;
          selectCard(d.col, d.idx);
        }
      }, 480);
    }
  }

  function pmove(e: PointerEvent) {
    const d = down;
    if (!d || e.pointerId !== d.id) return;
    if (!d.dragging) {
      if (!d.movable || d.select || d.longPressed || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
      d.dragging = true;
      clearTimeout(d.lp);
      cycle = null;
      sel = null;
      hintMv = null;
      ctx.haptic('tap');
    }
    const r = tableEl!.getBoundingClientRect();
    drag = { col: d.col, idx: d.idx, x: e.clientX - r.left, y: e.clientY - r.top - d.grabDy, over: colAt(e.clientX) };
  }

  function pup(e: PointerEvent) {
    const d = down;
    if (!d || e.pointerId !== d.id) return;
    down = null;
    clearTimeout(d.lp);
    if (d.dragging) {
      const over = colAt(e.clientX);
      drag = null;
      if (over !== d.col) {
        if (!doMove(d.col, d.idx, over)) {
          ctx.haptic('err');
          say('That run does not fit there');
        }
      }
      return;
    }
    if (d.longPressed) return;
    cursor = null;
    if (d.idx < 0) {
      cycle = null;
      dropSelected(d.col);
      return;
    }
    if (selNow && !d.select) {
      if (selNow.col === d.col && selNow.idx === d.idx) sel = null;
      else dropSelected(d.col);
      return;
    }
    if (d.select) selectCard(d.col, d.idx);
    else tapCard(d.col, d.idx);
  }

  function pcancel(e: PointerEvent) {
    if (down && e.pointerId === down.id) {
      clearTimeout(down.lp);
      down = null;
      drag = null;
    }
  }

  // --- keyboard ----------------------------------------------------------------------------------

  /** The cursor kept on a card that exists: moves, undo and deal change column lengths under it. */
  const cur = $derived.by(() => {
    if (!cursor) return null;
    const cards = bd.cols[cursor.col] as number[];
    const idx = Math.max(bd.down[cursor.col] as number, Math.min(cursor.idx, cards.length - 1));
    return { col: cursor.col, idx: Math.max(0, idx) };
  });

  function moveCursor(dc: number, dr: number) {
    const c0 = cur?.col ?? 0;
    const col = Math.max(0, Math.min(COLS - 1, c0 + dc));
    const cards = bd.cols[col] as number[];
    let idx = cur && dc === 0 ? cur.idx + dr : cards.length - 1;
    idx = Math.max(bd.down[col] as number, Math.min(cards.length - 1, idx));
    cursor = { col, idx: Math.max(0, idx) };
  }

  function onkey(e: KeyboardEvent) {
    if (ctx.done || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')) return;
    if (ui.modalCount > 0) return;
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      undo();
      return;
    }
    if (e.ctrlKey || e.metaKey) return;
    const onButton = el?.tagName === 'BUTTON';
    if (k === 'u') undo();
    else if (k === 'h') hint();
    else if (k === 'd') deal();
    else if (k === 'arrowleft') moveCursor(-1, 0);
    else if (k === 'arrowright') moveCursor(1, 0);
    else if (k === 'arrowup') moveCursor(0, -1);
    else if (k === 'arrowdown') moveCursor(0, 1);
    else if (k === 'escape') {
      sel = null;
      cursor = null;
      cycle = null;
    } else if ((k === 'enter' || k === ' ' || k === 's') && !onButton && cur) {
      const at = cur;
      if (k === 's') selectCard(at.col, at.idx);
      else {
        // the cursor travels with the run, so Enter again tries its next column
        const moved = selNow ? dropSelected(at.col) : tapCard(at.col, at.idx);
        if (moved) cursor = moved;
      }
    } else return;
    e.preventDefault();
  }

  // --- view helpers ------------------------------------------------------------------------------

  const label = (card: number) => `${RANK_NAMES[rankOf(card)]} of ${SUIT_NAMES[suitOf(card)]}`;
  const stockPips = $derived(Array.from({ length: bd.stock }, (_, i) => i));
  const dragCards = $derived(drag ? (bd.cols[drag.col] as number[]).slice(drag.idx) : []);
  const dropOk = $derived(drag && drag.over !== drag.col ? canMove(bd, drag.col, drag.idx, drag.over) : false);
  const hintFrom = $derived(hintNow?.action.kind === 'move' ? hintNow.action : null);
  const empty = $derived(bd.cols.every((c) => c.length === 0));
</script>

<svelte:window onkeydown={onkey} />

<div class="spider" data-testid="spider" data-variant={puzzle.variant} data-deal={puzzle.deal}>
  <div class="top">
    <div class="found" role="img" aria-label="{bd.found.length} of 8 runs complete" data-testid="spider-found">
      {#each Array.from({ length: 8 }, (_, i) => i) as i (i)}
        {@const s = bd.found[i]}
        <span class="pip s{s ?? ''}" class:on={s !== undefined} class:pop={flashNow !== null && i === bd.found.length - 1}>{s !== undefined ? GLYPHS[s] : ''}</span>
      {/each}
    </div>
    <div class="info" aria-live="polite" data-testid="spider-msg">{msg || `${bd.moves} ${bd.moves === 1 ? 'move' : 'moves'}`}</div>
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div
    class="table play-surface"
    bind:this={tableEl}
    bind:clientWidth={tw}
    bind:clientHeight={th}
    role="application"
    aria-label="Spider tableau: tap a card to move its run, drag to place it"
    tabindex="0"
    onpointerdown={pdown}
    onpointermove={pmove}
    onpointerup={pup}
    onpointercancel={pcancel}
    oncontextmenu={(e) => e.preventDefault()}
    data-testid="spider-table"
    style:--cw="{L?.cardW ?? 0}px"
    style:--ch="{L?.cardH ?? 0}px"
    style:--fs="{Math.max(11, Math.round((L?.cardW ?? 30) * 0.37))}px"
  >
    {#if L}
      {#each bd.cols as col, c (c)}
        <div class="col" class:flash={flashNow && (flashNow.col === c || flashNow.col === -1)} class:over={dropOk && drag?.over === c} data-col={c} data-testid="col-{c}">
          {#if col.length === 0}
            <div
              class="slot"
              class:warn={warnNow}
              class:hint-dst={hintFrom?.to === c}
              class:cursor={cur?.col === c}
              aria-label="Empty column"
              data-testid="slot-{c}"
            ></div>
          {/if}
          {#each col as card, i (i)}
            {@const faceDown = i < (bd.down[c] as number)}
            {@const inSel = selNow && selNow.col === c && i >= selNow.idx}
            {@const inHint = hintFrom && hintFrom.from === c && i >= hintFrom.idx}
            <div
              class="card s{suitOf(card)}"
              class:down={faceDown}
              class:sel={inSel}
              class:hint={inHint}
              class:hint-dst={hintFrom?.to === c && i === col.length - 1}
              class:land={landNow && landNow.col === c && i >= landNow.from}
              class:dealt={dealtNow && i === col.length - 1}
              class:shake={shake === `${c}-${i}`}
              class:lifted={drag && drag.col === c && i >= drag.idx}
              class:cursor={cur && cur.col === c && cur.idx === i}
              style:top="{L.ys[c]?.[i] ?? 0}px"
              style:--c={c}
              data-idx={i}
              data-card={faceDown ? undefined : `${rankOf(card)}-${suitOf(card)}`}
              data-testid="card-{c}-{i}"
              role="img"
              aria-label={faceDown ? 'Face-down card' : label(card)}
            >
              {#if !faceDown}
                <span class="rk">{RANKS[rankOf(card)]}<i>{GLYPHS[suitOf(card)]}</i></span>
                <span class="pp">{GLYPHS[suitOf(card)]}</span>
              {/if}
            </div>
          {/each}
        </div>
      {/each}

      {#if drag}
        <div class="ghost" style:left="{drag.x - L.cardW / 2}px" style:top="{drag.y}px" aria-hidden="true">
          {#each dragCards as card, i (i)}
            <div class="card s{suitOf(card)}" style:top="{i * Math.min(L.cardH * 0.4, 26)}px">
              <span class="rk">{RANKS[rankOf(card)]}<i>{GLYPHS[suitOf(card)]}</i></span>
              <span class="pp">{GLYPHS[suitOf(card)]}</span>
            </div>
          {/each}
        </div>
      {/if}
      {#if empty}<div class="cleared" aria-hidden="true">All eight runs cleared</div>{/if}
    {/if}
  </div>

  <div class="bar">
    <button type="button" class="btn act" onclick={undo} disabled={ctx.done || bd.undo.length === 0} data-testid="spider-undo" aria-label="Undo">
      <span class="ic" aria-hidden="true">↶</span> Undo
    </button>
    <button type="button" class="btn act" onclick={hint} disabled={ctx.done} data-testid="spider-hint" aria-label="Hint">
      <span class="ic" aria-hidden="true">💡</span> Hint{bd.hints > 0 ? ` ${bd.hints}` : ''}
    </button>
    <button
      type="button"
      class="btn act deal"
      class:pulse={hintDeal}
      onclick={deal}
      disabled={ctx.done || bd.stock === 0}
      data-testid="spider-deal"
      aria-label={bd.stock === 0 ? 'No deals left' : `Deal ten cards, ${bd.stock} ${bd.stock === 1 ? 'deal' : 'deals'} left`}
    >
      <span class="stack" aria-hidden="true">
        {#each stockPips as i (i)}<span class="back" style:left="{i * 5}px"></span>{/each}
      </span>
      <span class="dl">Deal</span>
      <b data-testid="spider-stock">{bd.stock}</b>
    </button>
  </div>
</div>

<style>
  .spider {
    --card: #fffdf8;
    --card-edge: #b6b0a2;
    --ink: #1c2524;
    --red: #c0392b;
    --green: #1f7a3a;
    --blue: #1f5fb8;
    --back-a: color-mix(in srgb, var(--accent) 80%, #fff);
    --back-b: color-mix(in srgb, var(--accent) 100%, #000 15%);
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  :global(:root[data-theme='dark']) .spider {
    --card: #e3e9e8;
    --card-edge: #0b1211;
    --red: #b8352a;
    --green: #1b6e35;
    --blue: #1d57a8;
    --back-a: color-mix(in srgb, var(--accent) 55%, #000);
    --back-b: color-mix(in srgb, var(--accent) 38%, #000);
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .spider {
      --card: #e3e9e8;
      --card-edge: #0b1211;
      --red: #b8352a;
      --green: #1b6e35;
      --blue: #1d57a8;
      --back-a: color-mix(in srgb, var(--accent) 55%, #000);
      --back-b: color-mix(in srgb, var(--accent) 38%, #000);
    }
  }

  .top {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 8px 2px;
    min-height: 30px;
  }
  .found {
    display: flex;
    gap: 4px;
  }
  .pip {
    width: 20px;
    height: 26px;
    border-radius: 4px;
    border: 1.5px dashed var(--border);
    display: grid;
    place-items: center;
    font-size: 14px;
    line-height: 1;
    color: var(--ink);
  }
  .pip.on {
    border: 1px solid var(--card-edge);
    background: var(--card);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.25);
  }
  .pip.s1.on {
    color: var(--red);
  }
  .pip.s2.on {
    color: var(--green);
  }
  .pip.s3.on {
    color: var(--blue);
  }
  .pip.pop {
    animation: pippop 0.6s ease-out;
  }
  .info {
    color: var(--muted);
    font-size: 0.9rem;
    font-variant-numeric: tabular-nums;
    text-align: right;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .table {
    flex: 1;
    min-height: 0;
    position: relative;
    display: grid;
    grid-template-columns: repeat(10, 1fr);
    padding: 0 3px;
    outline-offset: -3px;
    outline-width: 2px;
    overflow: hidden;
    border-radius: 14px;
    background: color-mix(in srgb, var(--accent) 9%, var(--bg));
  }
  .col {
    position: relative;
    min-width: 0;
    border-radius: 6px;
  }
  .col.over {
    background: color-mix(in srgb, var(--accent) 22%, transparent);
  }
  .col.flash::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: 6px;
    background: radial-gradient(closest-side, color-mix(in srgb, var(--near) 60%, transparent), transparent);
    animation: flash 0.6s ease-out forwards;
    pointer-events: none;
  }

  .card,
  .slot {
    position: absolute;
    left: calc((100% - var(--cw)) / 2);
    width: var(--cw);
    height: var(--ch);
    border-radius: 5px;
  }
  .slot {
    top: 1px;
    border: 2px dashed color-mix(in srgb, var(--muted) 55%, transparent);
  }
  .slot.warn {
    border-color: var(--danger);
    animation: shake 0.3s;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--card-edge);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.28);
    color: var(--ink);
    overflow: hidden;
    user-select: none;
  }
  .card.down {
    background: repeating-linear-gradient(135deg, var(--back-a) 0 3px, var(--back-b) 3px 6px);
    border-color: color-mix(in srgb, var(--back-b) 70%, #000);
  }
  .card.s1 {
    color: var(--red);
  }
  .card.s2 {
    color: var(--green);
  }
  .card.s3 {
    color: var(--blue);
  }
  .rk {
    position: absolute;
    top: 1px;
    left: 2px;
    right: 1px;
    display: flex;
    align-items: baseline;
    font-size: var(--fs);
    font-weight: 800;
    line-height: 1.15;
    letter-spacing: -0.04em;
    white-space: nowrap;
  }
  .rk i {
    font-style: normal;
    font-weight: 700;
    margin-left: 1px;
  }
  .card:not(:last-child) .pp {
    display: none; /* only the last card of a column shows its whole face */
  }
  .pp {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 12%;
    text-align: center;
    font-size: calc(var(--cw) * 0.62);
    line-height: 1;
  }
  .card.sel {
    outline: 2.5px solid var(--accent);
    outline-offset: 0;
    z-index: 5;
    filter: brightness(1.04);
  }
  .card.cursor,
  .slot.cursor {
    outline: 2px dotted var(--text);
    outline-offset: 1px;
    z-index: 6;
  }
  .card.hint:not(.sel) {
    outline: 2.5px solid var(--near);
    z-index: 5;
    animation: hint 0.9s ease-in-out infinite alternate;
  }
  .card.hint-dst,
  .slot.hint-dst {
    outline: 2.5px dashed var(--near);
    outline-offset: 1px;
    z-index: 5;
    animation: hint 0.9s ease-in-out infinite alternate;
  }
  .card.lifted {
    opacity: 0.3;
  }
  .card.land {
    animation: land 0.2s ease-out;
  }
  .card.dealt {
    animation: dealin 0.28s ease-out backwards;
    animation-delay: calc(var(--c) * 28ms);
  }
  .card.shake {
    animation: shake 0.3s;
  }
  .ghost {
    position: absolute;
    width: var(--cw);
    height: var(--ch);
    z-index: 30;
    pointer-events: none;
    filter: drop-shadow(0 6px 8px rgb(0 0 0 / 0.35));
    transform: scale(1.06);
  }
  .ghost .card {
    left: 0;
  }
  .cleared {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-weight: 700;
    font-size: 1.1rem;
    color: var(--muted);
    pointer-events: none;
  }

  .bar {
    flex: none;
    display: grid;
    grid-template-columns: 1fr 1fr 1.25fr;
    gap: 8px;
    padding: 6px 10px calc(6px + var(--sab));
  }
  .act {
    min-height: 48px;
    font-size: 1rem;
    padding: 0 8px;
    gap: 6px;
    white-space: nowrap;
  }
  .act:active:not(:disabled) {
    background: var(--surface-2);
  }
  .act:disabled {
    opacity: 0.45;
  }
  .ic {
    font-size: 1.15rem;
  }
  .deal b {
    font-variant-numeric: tabular-nums;
    min-width: 1ch;
  }
  .deal.pulse {
    animation: hintbtn 0.9s ease-in-out infinite alternate;
    border-color: var(--near);
  }
  .stack {
    position: relative;
    width: 34px;
    height: 24px;
    flex: none;
  }
  .back {
    position: absolute;
    top: 0;
    width: 14px;
    height: 24px;
    border-radius: 3px;
    border: 1px solid color-mix(in srgb, var(--back-b) 70%, #000);
    background: repeating-linear-gradient(135deg, var(--back-a) 0 2px, var(--back-b) 2px 4px);
    box-shadow: 1px 0 1px rgb(0 0 0 / 0.25);
  }

  @keyframes land {
    from {
      transform: translateY(-5px) scale(1.07);
      box-shadow: 0 6px 8px rgb(0 0 0 / 0.3);
    }
  }
  @keyframes dealin {
    from {
      transform: translateY(-22px);
      opacity: 0;
    }
  }
  @keyframes shake {
    25% {
      transform: translateX(-3px);
    }
    75% {
      transform: translateX(3px);
    }
  }
  @keyframes hint {
    to {
      filter: brightness(1.12);
      outline-color: color-mix(in srgb, var(--near) 45%, transparent);
    }
  }
  @keyframes hintbtn {
    to {
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--near) 55%, transparent);
    }
  }
  @keyframes flash {
    from {
      opacity: 1;
      transform: scale(0.6);
    }
    to {
      opacity: 0;
      transform: scale(1.5);
    }
  }
  @keyframes pippop {
    0% {
      transform: scale(0.4) rotate(-12deg);
    }
    60% {
      transform: scale(1.25) rotate(4deg);
    }
    100% {
      transform: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .card,
    .slot,
    .pip,
    .col::after,
    .deal {
      animation: none !important;
    }
  }
</style>
