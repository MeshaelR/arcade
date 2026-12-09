<!--
  Spider on the shared card table (lib/cards/CardTable.svelte). The table makes everything move; this file says where
  every card is (layout.ts), what the rules allow (games/spider/rules.ts) and in what order things happen (motion.ts).

  Every one of the 104 cards is a persistent table card (its code is its id): 54 in the tableau, 50 in the stock (five
  piles of ten, face down), and finished runs stacked on a foundation place, King on top.

  A move that finishes a run is shown in two steps although the state changes in one: the cards LAND (the table shows
  `stage`, the move applied and nothing removed), then thirteen cards fly to the next foundation place Ace first, then the
  card under them turns over. Input is blocked only for the first step.
-->
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import type { SpiderPuzzle } from '../../../../games/spider/index';
  import { COLS, DEALS, canDeal, canMove, describeMove, hasAnyMove, isMovable, isWon, nextRow, play, rankTargets, restartState, scoreOf, undoLast } from '../../../../games/spider/rules';
  import type { Action, Board, SpiderState } from '../../../../games/spider/rules';
  import { Hinter } from '../../../../games/spider/solver';
  import Sheet from '../../components/Sheet.svelte';
  import CardTable from '../../lib/cards/CardTable.svelte';
  import type { CardView, DropZone, SlotView } from '../../lib/cards/types';
  import { play as sfx, unlockSound } from '../../lib/sound';
  import { toast } from '../../lib/toast.svelte';
  import { ui } from '../../lib/ui.svelte';
  import { cardViews, dropZones, geometry, slotOfChunk, slotViews } from './layout';
  import { dealDelays, interimBoard, introDelays, landMs, runDelays, uncovered } from './motion';

  let { puzzle, state: gs, update, ctx }: GameProps<SpiderPuzzle, SpiderState> = $props();

  // the Hinter remembers the winning line it found, so pressing Hint again follows it instead of searching afresh
  const hinter = $derived(new Hinter(puzzle.stock));

  // ---- geometry -----------------------------------------------------------------------------------------
  let tw = $state(0);
  let th = $state(0);
  const geo = $derived(tw > 0 && th > 0 ? geometry(tw, th) : null);
  /** A new table size (a resize, a turn of the phone) moves everything at once instead of gliding. */
  const geoKey = $derived(`${tw}x${th}`);
  let table = $state<ReturnType<typeof CardTable>>();
  let felt = $state<HTMLDivElement>();

  // ---- feedback state -----------------------------------------------------------------------------------
  /** A fresh deal waits at the stock for one frame, then flies out to the columns. */
  let intro = $state(untrack(() => gs.moves === 0 && !ctx.done));
  /** The first step of a move that completes a run (input blocked). */
  let busy = $state(false);
  /** While set, the table shows this board: the picture between a move and the run it takes off. */
  let stage = $state.raw<Board | null>(null);
  let restartOpen = $state(false);
  /** A run is flying to its place: its cards keep their own shadows meanwhile (at rest the thirteen share one). */
  let runFly = $state(false);
  let msg = $state('');
  let warn = $state(false);
  let showStuck = $state(false);
  /** Per-card start delays of the action just made: replaced by every action, cleared when a state arrives from elsewhere. */
  let delays = $state.raw<Map<number, number>>(new Map());
  let hint = $state.raw<{ action: Action; at: number } | null>(null);
  let sel = $state.raw<{ col: number; idx: number; at: number } | null>(null);
  let cursor = $state.raw<{ col: number; idx: number } | null>(null);
  const hintOn = $derived(hint !== null && hint.at === gs.moves ? hint : null);
  const selOn = $derived(sel !== null && sel.at === gs.moves ? sel : null);
  const locked = $derived(ctx.done || busy || intro);
  const shown = $derived<Board>(stage ?? gs);

  let destroyed = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  function later(ms: number, fn: () => void): void {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!destroyed) fn();
    }, ms);
    timers.add(t);
  }
  let msgTimer: ReturnType<typeof setTimeout> | undefined;
  let warnTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string, ms = 2600): void {
    msg = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => (msg = ''), ms);
  }
  function hush(): void {
    msg = '';
    clearTimeout(msgTimer);
  }

  /** Where each tableau card is, by id (what the table's callbacks get). */
  const where = $derived.by(() => {
    const m = new Map<number, { col: number; idx: number }>();
    gs.cols.forEach((col, c) => col.forEach((code, i) => m.set(code, { col: c, idx: i })));
    return m;
  });

  /** The keyboard cursor kept on a card that exists: moves, undo and deal change column lengths under it. */
  const cur = $derived.by(() => {
    if (!cursor) return null;
    const cards = gs.cols[cursor.col]!;
    const idx = Math.max(gs.down[cursor.col]!, Math.min(cursor.idx, cards.length - 1));
    return { col: cursor.col, idx: Math.max(0, idx) };
  });

  // ---- what the table shows -----------------------------------------------------------------------------
  const views = $derived.by<CardView[]>(() => {
    const g = geo;
    if (!g) return [];
    const front = g.stock[slotOfChunk(0)]!;
    const hintMove = hintOn?.action.kind === 'move' ? hintOn.action : null;
    const hintDealCard = hintOn?.action.kind === 'deal' ? puzzle.stock[(DEALS - gs.stock) * COLS + COLS - 1] : -1;
    const hintDst = hintMove ? (gs.cols[hintMove.to]!.at(-1) ?? -1) : -1;
    const sr = selOn ? new Set(gs.cols[selOn.col]!.slice(selOn.idx)) : null;
    const hr = hintMove && !selOn ? new Set(gs.cols[hintMove.from]!.slice(hintMove.idx)) : null;
    const cc = cur && !selOn ? gs.cols[cur.col]![cur.idx] : undefined;
    return cardViews(shown, puzzle.stock, g).map((c) => {
      let v = c;
      if (intro && c.pile[0] === 't') v = { ...c, x: front.x, y: front.y, up: false, covered: true };
      else if (dealing && c.pile[0] === 't') v = { ...c, covered: true };
      const d = delays.get(c.id);
      if (d !== undefined) v = { ...v, delay: d, ...(runFly && c.pile[0] === 'f' ? { covered: false } : {}) };
      if (shown === gs) {
        if (sr?.has(c.id)) v = { ...v, hl: 'src' };
        else if (hr?.has(c.id)) v = { ...v, hl: 'src' };
        else if (c.id === hintDst && !selOn) v = { ...v, hl: 'dst' };
        else if (c.id === hintDealCard) v = { ...v, hl: 'src' };
        else if (c.id === cc) v = { ...v, hl: 'cursor' };
      }
      return v;
    });
  });
  const byId = $derived(new Map(views.map((c) => [c.id, c])));
  const slotList = $derived.by<SlotView[]>(() => {
    if (!geo) return [];
    const hintMove = hintOn?.action.kind === 'move' ? hintOn.action : null;
    return slotViews(shown, geo, warn).map((s) => {
      if (s.key[0] !== 't') return s;
      const c = Number(s.key.slice(1));
      if (shown !== gs || gs.cols[c]!.length > 0) return s;
      if (hintMove && hintMove.to === c) return { ...s, hl: 'dst' as const };
      if (cur && cur.col === c && !selOn) return { ...s, hl: 'cursor' as const };
      return s;
    });
  });

  // ---- the deal-in --------------------------------------------------------------------------------------
  let dealScheduled = false;
  const frames: number[] = [];
  /** The opening deal is under way: the cards still waiting on the stock have no shadow, or fifty-four would pile into one black edge. */
  let dealing = $state(false);
  function startDeal(): void {
    if (destroyed) return;
    delays = introDelays(gs);
    intro = false;
    dealing = true;
    later(1200, () => (dealing = false));
    for (let i = 0; i < 27; i++) sfx('deal', i * 26);
  }
  $effect(() => {
    if (!intro || !geo || dealScheduled) return;
    dealScheduled = true;
    // the cards must exist at the stock for a frame before they move: two animation frames
    frames.push(requestAnimationFrame(() => frames.push(requestAnimationFrame(startDeal))));
  });

  onMount(() => {
    return () => {
      destroyed = true;
      for (const t of timers) clearTimeout(t);
      clearTimeout(msgTimer);
      clearTimeout(warnTimer);
      for (const f of frames) cancelAnimationFrame(f);
    };
  });

  // a state that did not come from here (another device, a reload mid-game) just animates into place
  let lastOwn: SpiderState | null = null;
  $effect.pre(() => {
    const s = gs;
    untrack(() => {
      if (s !== lastOwn) {
        delays = new Map();
        stage = null;
        busy = false;
      }
    });
  });

  // ---- the notice when nothing can move -----------------------------------------------------------------
  const stuck = $derived(geo !== null && !ctx.done && !busy && !intro && !hasAnyMove(gs));
  $effect(() => {
    if (!stuck) {
      showStuck = false;
      return;
    }
    // not while the last move's cards are still flying
    const t = setTimeout(() => (showStuck = true), 800);
    return () => clearTimeout(t);
  });

  // ---- the win ------------------------------------------------------------------------------------------
  let wasDone = untrack(() => ctx.done);
  /** Set by the move that wins: it plays its own closing sequence (last run, then the celebration). */
  let winPlanned = false;
  $effect(() => {
    const d = ctx.done;
    // a finished game that was merely opened shows its finished table; one that finishes elsewhere celebrates at once
    if (d && !wasDone && !winPlanned) {
      hint = null;
      sfx('win');
      table?.celebrate(180);
    }
    wasDone = d;
  });

  // ---- one action, with its sounds and its two steps ----------------------------------------------------
  type How = 'move' | 'deal' | 'undo' | 'restart';

  /** Every state change goes through here: the table animates whatever changed, we add the sound, the feel and the steps. */
  function commit(base: SpiderState, made: SpiderState, how: How, action?: Action): SpiderState {
    const next = made.hints === gs.hints ? made : { ...made, hints: gs.hints };
    lastOwn = next;
    hush();
    hint = null;
    sel = null;
    if ((how === 'move' || how === 'deal') && action) {
      const info = describeMove(puzzle.stock, base, action);
      if (info?.completes) {
        stepped(base, next, action);
        return next;
      }
      delays = how === 'deal' ? dealDelays(nextRow(puzzle.stock, base.stock)) : new Map();
      ctx.haptic('tap');
      if (how === 'deal') for (let c = 0; c < COLS; c++) sfx('deal', c * 45);
      else {
        sfx('place');
        if (info?.flips.length) sfx('flip', 130);
      }
    } else if (how === 'undo') {
      delays = undoDelays(base, next);
      ctx.haptic('tap');
      if (base.undo.at(-1)?.[0] === 1) for (let c = 0; c < COLS; c++) sfx('deal', c * 30);
      else sfx('place');
    } else {
      delays = restartDelays(next);
      ctx.haptic('tap');
      for (let i = 0; i < 6; i++) sfx('deal', i * 45);
    }
    update(next);
    return next;
  }

  /** A move or a deal that finishes a run: land the cards, then fly the run off, then turn the card under it. */
  function stepped(base: SpiderState, next: SpiderState, action: Action): void {
    const win = isWon(next);
    const mid = interimBoard(base, action, puzzle.stock);
    if (win) winPlanned = true;
    stage = mid;
    busy = true;
    delays = action.kind === 'deal' ? dealDelays(nextRow(puzzle.stock, base.stock), win) : new Map();
    ctx.haptic('tap');
    if (action.kind === 'deal') for (let c = 0; c < COLS; c++) sfx('deal', c * (win ? 20 : 45));
    else {
      sfx('place');
      if (mid.down.some((d, c) => d !== base.down[c])) sfx('flip', 130);
    }
    update(next);
    later(landMs(action, win), () => {
      const { delays: out, end } = runDelays(next.found.slice(base.found.length), win);
      const flipAt = end - 160;
      for (const code of uncovered(mid, next)) out.set(code, flipAt);
      delays = out;
      stage = null;
      busy = false;
      runFly = true;
      later(end + 60, () => (runFly = false));
      ctx.haptic('ok');
      sfx('run');
      if (uncovered(mid, next).length) sfx('flip', flipAt + 80);
      if (win) {
        later(end, () => {
          sfx('win');
          table?.celebrate();
        });
      }
    });
  }

  function undoDelays(base: SpiderState, next: SpiderState): Map<number, number> {
    const m = new Map<number, number>();
    if (base.undo.at(-1)?.[0] === 1) nextRow(puzzle.stock, next.stock).forEach((code, c) => m.set(code, c * 30));
    // a run that had left comes back King first, so the column fans out in order
    base.found.slice(next.found.length).forEach((run, r) => run.forEach((code, k) => m.set(code, r * 200 + k * 18)));
    return m;
  }
  function restartDelays(next: SpiderState): Map<number, number> {
    const m = new Map<number, number>();
    next.cols.forEach((col, c) => col.forEach((code) => m.set(code, c * 28)));
    return m;
  }

  function reject(ids: number[]): void {
    ctx.haptic('err');
    sfx('bad');
    table?.shake(ids);
  }

  // ---- moves --------------------------------------------------------------------------------------------
  /** The last tap's move, kept so that tapping the same run again sends it to the next destination. */
  let cycle: { base: SpiderState; from: number; idx: number; n: number; dests: number[]; pos: number; result: SpiderState } | null = null;
  let tipShown = false;

  function doMove(from: number, idx: number, to: number, base: SpiderState = gs): SpiderState | null {
    const action: Action = { kind: 'move', from, idx, to };
    const next = play(puzzle.stock, base, action);
    return next ? commit(base, next, 'move', action) : null;
  }
  /** Where the run that just moved now starts, for the keyboard cursor to follow. */
  const landed = (s: SpiderState | null, to: number, n: number): { col: number; idx: number } | null => (s ? { col: to, idx: Math.max(0, s.cols[to]!.length - n) } : null);

  function tapCard(col: number, idx: number): { col: number; idx: number } | null {
    const cards = gs.cols[col]!;
    const cy = cycle;
    if (cy && gs === cy.result && cy.dests.length > 1) {
      const to = cy.dests[cy.pos]!;
      if (col === to && idx >= gs.cols[to]!.length - cy.n) {
        const pos = (cy.pos + 1) % cy.dests.length;
        const dest = cy.dests[pos]!;
        const r = doMove(cy.from, cy.idx, dest, cy.base);
        if (r) cycle = { ...cy, pos, result: r };
        return landed(r, dest, cy.n);
      }
    }
    cycle = null;
    if (idx < gs.down[col]!) return null; // a face-down card is not for touching
    if (!isMovable(cards, gs.down[col]!, idx)) {
      reject([cards[idx]!]);
      return null;
    }
    const dests = rankTargets(gs, col, idx);
    if (dests.length === 0) {
      reject(cards.slice(idx));
      return null;
    }
    const base = gs;
    const n = cards.length - idx;
    const r = doMove(col, idx, dests[0]!);
    if (r) {
      cycle = { base, from: col, idx, n, dests, pos: 0, result: r };
      if (dests.length > 1 && !isWon(r) && !tipShown && r.found.length === base.found.length) {
        tipShown = true;
        toast('Tap again for the other column');
      }
    }
    return landed(r, dests[0]!, n);
  }

  function selectRun(col: number, idx: number): void {
    cycle = null;
    if (idx < gs.down[col]!) return;
    if (!isMovable(gs.cols[col]!, gs.down[col]!, idx)) {
      reject([gs.cols[col]![idx]!]);
      return;
    }
    if (selOn && selOn.col === col && selOn.idx === idx) {
      sel = null;
      return;
    }
    hint = null; // acting on the hint: its outline would hide the selection
    sel = { col, idx, at: gs.moves };
    ctx.haptic('tap');
  }

  /** With a run selected, a click in a column tries to drop it there. */
  function dropSelected(col: number): { col: number; idx: number } | null {
    const s = selOn;
    if (!s) return null;
    sel = null;
    cycle = null;
    if (col === s.col) return null;
    if (!canMove(gs, s.col, s.idx, col)) {
      reject(gs.cols[s.col]!.slice(s.idx));
      return null;
    }
    const n = gs.cols[s.col]!.length - s.idx;
    return landed(doMove(s.col, s.idx, col), col, n);
  }

  function doDeal(): void {
    if (locked || gs.stock === 0) return;
    cycle = null;
    if (!canDeal(gs)) {
      ctx.haptic('err');
      sfx('bad');
      const ids: number[] = [];
      for (let chunk = DEALS - gs.stock; chunk < DEALS; chunk++) for (let i = 0; i < COLS; i++) ids.push(puzzle.stock[chunk * COLS + i]!);
      table?.shake(ids);
      warn = true;
      clearTimeout(warnTimer);
      warnTimer = setTimeout(() => (warn = false), 900);
      say('Fill every empty column before dealing');
      return;
    }
    const action: Action = { kind: 'deal' };
    const next = play(puzzle.stock, gs, action);
    if (next) commit(gs, next, 'deal', action);
  }

  function doUndo(): void {
    if (locked) return;
    const next = undoLast(gs);
    cycle = null;
    if (next) commit(gs, next, 'undo');
  }

  function doHint(): void {
    if (locked) return;
    if (hintOn) {
      ctx.haptic('tap');
      return;
    }
    const a = hinter.next(gs);
    if (!a) {
      say('No new move to suggest. Try Undo.');
      ctx.haptic('err');
      return;
    }
    const next: SpiderState = { ...gs, hints: gs.hints + 1 };
    lastOwn = next;
    sel = null;
    hint = { action: a, at: gs.moves };
    ctx.hint();
    update(next);
  }

  function confirmRestart(): void {
    restartOpen = false;
    cycle = null;
    sel = null;
    hinter.reset();
    commit(gs, restartState(puzzle.cols, gs), 'restart');
  }

  // ---- the table's callbacks ----------------------------------------------------------------------------
  function grab(id: number): number[] | null {
    const w = where.get(id);
    if (!w || !isMovable(gs.cols[w.col]!, gs.down[w.col]!, w.idx)) return null;
    return gs.cols[w.col]!.slice(w.idx);
  }
  function drops(ids: number[]): DropZone[] {
    const w = where.get(ids[0]!);
    return w && geo ? dropZones(gs, w.col, w.idx, geo) : [];
  }
  function ondrop(ids: number[], key: string): void {
    const w = where.get(ids[0]!);
    if (!w || locked) return;
    cycle = null;
    doMove(w.col, w.idx, Number(key.slice(1)));
  }
  /** Shift-click selects a run (the pointer's modifier is not part of the table's tap callback). */
  let shiftDown = false;
  function ontap(id: number): void {
    if (locked) return;
    const w = where.get(id);
    if (w) {
      cursor = null;
      if (shiftDown) selectRun(w.col, w.idx);
      else tapCard(w.col, w.idx);
      return;
    }
    const v = byId.get(id);
    if (v && v.pile[0] === 's') doDeal();
  }
  function onslot(key: string): void {
    if (locked) return;
    if (key === 'stock') doDeal();
  }

  /** Pointer events are seen first here: shift is remembered for the tap, and a right click selects (the table ignores it). */
  function capture(e: PointerEvent): void {
    shiftDown = e.shiftKey && e.button === 0;
    if (e.button !== 2 || locked || !felt) return;
    const r = felt.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    let hit: CardView | null = null;
    for (const c of views) {
      if (!geo || px < c.x || px >= c.x + geo.cw || py < c.y || py >= c.y + geo.ch) continue;
      if (!hit || c.z > hit.z || (c.z === hit.z && c.idx > hit.idx)) hit = c;
    }
    const w = hit ? where.get(hit.id) : undefined;
    if (w) {
      cursor = null;
      selectRun(w.col, w.idx);
    }
  }

  // ---- keyboard -----------------------------------------------------------------------------------------
  function moveCursor(dc: number, dr: number): void {
    const c0 = cur?.col ?? 0;
    const col = Math.max(0, Math.min(COLS - 1, c0 + dc));
    const cards = gs.cols[col]!;
    let idx = cur && dc === 0 ? cur.idx + dr : cards.length - 1;
    idx = Math.max(gs.down[col]!, Math.min(cards.length - 1, idx));
    cursor = { col, idx: Math.max(0, idx) };
  }

  function key(e: KeyboardEvent): void {
    if (ui.modalCount > 0) return; // a sheet is open: Ctrl+Z must not undo behind it either
    unlockSound();
    if (e.altKey) return;
    if (e.ctrlKey || e.metaKey) {
      if (e.key === 'z' || e.key === 'Z') {
        e.preventDefault();
        doUndo();
      }
      return;
    }
    const el = e.target as HTMLElement | null;
    if (el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA')) return;
    const k = e.key.toLowerCase();
    const onButton = el?.tagName === 'BUTTON';
    if (k === 'u') doUndo();
    else if (k === 'h') doHint();
    else if (k === 'd') doDeal();
    else if (k === 'arrowleft') moveCursor(-1, 0);
    else if (k === 'arrowright') moveCursor(1, 0);
    else if (k === 'arrowup') moveCursor(0, -1);
    else if (k === 'arrowdown') moveCursor(0, 1);
    else if (k === 'escape') {
      sel = null;
      cursor = null;
      cycle = null;
    } else if ((k === 'enter' || k === ' ' || k === 's') && !onButton && cur && !locked) {
      const at = cur;
      if (k === 's') selectRun(at.col, at.idx);
      else {
        // the cursor travels with the run, so Enter again tries its next column
        const moved = selOn ? dropSelected(at.col) : tapCard(at.col, at.idx);
        if (moved) cursor = moved;
      }
    } else return;
    e.preventDefault();
  }

  const moveWord = $derived(gs.moves === 1 ? 'move' : 'moves');
</script>

<svelte:window onkeydown={key} />

<div class="sp" data-testid="spider" data-variant={puzzle.variant} data-deal={puzzle.deal}>
  <div class="felt" bind:this={felt} onpointerdowncapture={capture}>
    <CardTable
      bind:this={table}
      bind:width={tw}
      bind:height={th}
      cards={views}
      slots={slotList}
      cw={geo?.cw ?? 0}
      ch={geo?.ch ?? 0}
      {geoKey}
      {locked}
      {grab}
      {drops}
      {ondrop}
      {ontap}
      {onslot}
      onlift={() => ctx.haptic('tap')}
      testid="sp-board"
      label="Spider table"
    >
      {#if selOn && geo}
        <!-- with a run selected, a click anywhere in a column drops it there (the table ignores these: data-noinput) -->
        {#each Array.from({ length: COLS }, (_, c) => c) as c (c)}
          <button
            type="button"
            class="strip"
            class:own={c === selOn.col}
            tabindex="-1"
            data-noinput
            data-testid="sel-col-{c}"
            aria-label="Put the selected run on column {c + 1}"
            style:left="{geo.col[c]! - geo.gap / 2}px"
            style:top="{geo.tabY}px"
            style:width="{geo.cw + geo.gap}px"
            style:height="{th - geo.tabY}px"
            onclick={() => dropSelected(c)}
          ></button>
        {/each}
      {/if}
    </CardTable>
    {#if msg}<div class="note" role="status" data-testid="sp-note">{msg}</div>{/if}
    {#if showStuck}
      <div class="stuck" role="alert" data-testid="sp-stuck">
        <strong>No moves left</strong>
        <div class="row">
          <button type="button" class="btn" onclick={doUndo} disabled={gs.undo.length === 0} data-testid="sp-stuck-undo">↶ Undo</button>
          <button type="button" class="btn primary" onclick={() => (restartOpen = true)} data-testid="sp-stuck-restart">⟲ Restart</button>
        </div>
      </div>
    {/if}
  </div>

  <div class="panel">
    <div class="status" aria-live="polite">
      <span class="score" data-testid="sp-status">Score <b data-testid="sp-score">{scoreOf(gs)}</b></span>
      {#if msg}
        <span class="msg" data-testid="sp-msg">{msg}</span>
      {:else}
        <span class="count-moves">
          <span class="part"><span data-testid="sp-moves">{gs.moves}</span> {moveWord}</span><span class="dot">&nbsp;·&nbsp;</span><span class="part" data-testid="sp-deals">{gs.stock} {gs.stock === 1 ? 'deal' : 'deals'} left</span>
        </span>
      {/if}
    </div>
    <div class="bar">
      <button type="button" class="act" onclick={doUndo} disabled={locked || gs.undo.length === 0} data-testid="sp-undo" title="Undo (U)"><span class="ic">↶</span><span class="lb">Undo</span></button>
      <button type="button" class="act" onclick={doHint} disabled={locked} data-testid="sp-hint" title="Hint (H)"><span class="ic">💡</span><span class="lb">Hint</span></button>
      <button type="button" class="act" onclick={() => (restartOpen = true)} disabled={locked || gs.undo.length === 0} data-testid="sp-restart" title="Restart this deal"><span class="ic">⟲</span><span class="lb">Restart</span></button>
    </div>
  </div>
</div>

<Sheet open={restartOpen} title="Restart this deal?" onclose={() => (restartOpen = false)} testid="sp-restart-sheet">
  <p class="blurb">The cards go back as they were dealt. Your moves and hints so far still count, and the clock keeps running.</p>
  <div class="actions">
    <button type="button" class="btn primary block" onclick={confirmRestart} data-testid="sp-restart-yes">Restart the deal</button>
    <button type="button" class="btn block" onclick={() => (restartOpen = false)} data-testid="sp-restart-no">Keep playing</button>
  </div>
</Sheet>

<style>
  .sp {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .felt {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .panel {
    flex: none;
    width: 100%;
    max-width: 640px;
    margin: 0 auto;
  }
  .status {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 12px 2px;
    font-size: 0.78rem;
    color: var(--muted);
    white-space: nowrap;
    min-height: 1.5em;
  }
  .status b {
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }
  .msg {
    color: var(--text);
    font-weight: 600;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bar {
    display: flex;
    gap: 8px;
    padding: 4px 10px calc(8px + var(--sab));
  }
  .act {
    flex: 1;
    min-height: 48px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border-radius: var(--radius);
    border: 1px solid var(--border);
    background: var(--surface);
    font-weight: 650;
    font-size: 0.95rem;
    padding: 0 4px;
    white-space: nowrap;
  }
  .act:active:not(:disabled) {
    background: var(--surface-2);
    transform: translateY(1px);
  }
  .act:disabled {
    opacity: 0.45;
  }
  /* the message over the table is for the rail layout only (the status line has no room there) */
  .note {
    display: none;
  }
  .strip {
    position: absolute;
    z-index: 800;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    cursor: pointer;
  }
  .strip:hover:not(.own) {
    background: rgb(255 255 255 / 0.1);
  }
  .strip.own {
    cursor: default;
  }
  .stuck {
    position: absolute;
    left: 50%;
    bottom: 4%;
    transform: translateX(-50%);
    z-index: 4000;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 14px 18px;
    max-width: calc(100% - 24px);
    border-radius: 16px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    box-shadow:
      0 10px 30px rgb(0 0 0 / 0.45),
      0 0 0 5px rgb(255 255 255 / 0.1);
    animation: rise 0.25s ease-out;
  }
  .stuck strong {
    font-size: 1.1rem;
  }
  .stuck .row {
    display: flex;
    gap: 8px;
  }
  .blurb {
    margin: 0 0 12px;
    color: var(--muted);
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  @keyframes rise {
    from {
      opacity: 0;
      transform: translateX(-50%) translateY(12px);
    }
  }

  /* a phone on its side (the shell's own media query): the table takes the width, the buttons stand in a rail */
  @media (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2) {
    .sp {
      flex-direction: row;
    }
    .panel {
      flex: none;
      width: 68px;
      max-width: none;
      margin: 0;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 4px 4px calc(4px + var(--sab)) 4px;
    }
    .status {
      order: 2;
      display: block;
      padding: 0;
      text-align: center;
      font-size: 0.7rem;
      line-height: 1.25;
      white-space: normal;
      min-height: 0;
    }
    .status .part,
    .status .score {
      display: block;
    }
    .status .dot,
    .status .msg {
      display: none;
    }
    .note {
      display: block;
      position: absolute;
      left: 50%;
      bottom: 8px;
      transform: translateX(-50%);
      z-index: 3900;
      max-width: calc(100% - 16px);
      padding: 6px 12px;
      border-radius: 999px;
      background: rgb(0 0 0 / 0.72);
      color: #fff;
      font-size: 0.85rem;
      font-weight: 600;
      pointer-events: none;
      white-space: nowrap;
    }
    .bar {
      order: 1;
      flex-direction: column;
      gap: 6px;
      padding: 0;
    }
    .act {
      flex: none;
      flex-direction: column;
      gap: 0;
      min-height: 52px;
      font-size: 0.7rem;
      line-height: 1.15;
    }
    .act .ic {
      font-size: 1.15rem;
    }
    .stuck {
      bottom: 8px;
      padding: 8px 14px;
      gap: 6px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .stuck {
      animation: none;
    }
  }
</style>
