<!--
  Spider on the shared card table (lib/cards/CardTable.svelte). The table makes everything move; this file says where
  every card is (layout.ts), what the rules allow (games/spider/rules.ts) and in what order things happen (motion.ts).

  Every one of the 104 cards is a persistent table card (its code is its id): 54 in the tableau, 50 in the stock (five
  piles of ten, face down), and finished runs stacked on a foundation place, King on top.

  A move that finishes a run is shown in two steps although the state changes in one: the cards LAND (the table shows
  `stage`, the move applied and nothing removed), then thirteen cards fly to the next foundation place Ace first, then the
  card under them turns over. Input is blocked only for the first step. Under reduced motion there is one step.

  Hint runs in a Web Worker (hintClient.ts); "No useful moves left" is decided by a bounded search (canProgress) that runs
  after the move has been painted, never inside the tap handler.
-->
<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import type { SpiderPuzzle } from '../../../../games/spider/index';
  import { COLS, DEALS, canDeal, canMove, describeMove, isMovable, isWon, nextRow, play, rankTargets, restartState, scoreOf, topRunLen, undoLast } from '../../../../games/spider/rules';
  import type { Action, Board, SpiderState } from '../../../../games/spider/rules';
  import Sheet from '../../components/Sheet.svelte';
  import Icon from '../../components/Icon.svelte';
  import CardTable from '../../lib/cards/CardTable.svelte';
  import { shortWindow } from '../../lib/cards/geometry';
  import type { CardView, DropZone, SlotView } from '../../lib/cards/types';
  import { settings } from '../../lib/settings.svelte';
  import { play as sfx, unlockSound } from '../../lib/sound';
  import { toast } from '../../lib/toast.svelte';
  import { ui } from '../../lib/ui.svelte';
  import { createHintClient } from './hintClient';
  import { cardViews, columnYs, dropZones, geometry, slotOfChunk, slotViews, stockPlace } from './layout';
  import { ARRIVE_MS, DEAL_STEP, dealDelays, interimBoard, introDelays, landMs, runDelays, uncovered } from './motion';
  import { tapGuarded, tapSpot } from '../../lib/cards/tapGuard';
  import type { TapAt, TapSpot } from '../../lib/cards/tapGuard';

  let { puzzle, state: gs, update, ctx }: GameProps<SpiderPuzzle, SpiderState> = $props();

  // Hint searches in a worker, and remembers the winning line it found there, so pressing Hint again follows it
  const hints = createHintClient(untrack(() => puzzle.stock));
  const mountedAt = Date.now();

  // ---- geometry -----------------------------------------------------------------------------------------
  let tw = $state(0);
  let th = $state(0);
  /** Bumped when the table must jump to its places instead of gliding (a state adopted while the deal-in was starting). */
  let epoch = $state(0);
  /** The bottom safe-area inset in px, measured by the table: a phone on its side runs the table down to the home indicator. */
  let inset = $state(0);
  const geo = $derived(tw > 0 && th > 0 ? geometry(tw, th, inset, shortWindow()) : null);
  /** A new table size (a resize, a turn of the phone) moves everything at once instead of gliding. */
  const geoKey = $derived(`${tw}x${th}x${inset}:${epoch}`);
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
  /** A row of ten cards is still flying out of the stock: another deal waits for it. */
  let dealingRow = $state(false);
  /**
   * A row being dealt: per column, where the movable run started BEFORE the deal (-1 once that column's dealt card has landed)
   * and how many cards the column had. The cards under a dealt card keep their old dimming until it arrives.
   */
  let dimHold = $state.raw<{ from: number[]; len: number[] } | null>(null);
  let dimToken = 0;
  /** The Hint search is running (in a worker). */
  let hinting = $state(false);
  /** Cards whose move was refused: outlined red for a moment, so the refusal shows even where nothing may shake. */
  let bad = $state.raw<ReadonlySet<number>>(new Set());
  /** Per-card start delays of the action just made (one-shot inside the table; replaced by every action, cleared when a state arrives from elsewhere). */
  let delays = $state.raw<Map<number, number>>(new Map());
  let hint = $state.raw<{ action: Action; at: number } | null>(null);
  let sel = $state.raw<{ col: number; idx: number; at: number } | null>(null);
  let cursor = $state.raw<{ col: number; idx: number } | null>(null);
  const hintOn = $derived(hint !== null && hint.at === gs.moves ? hint : null);
  const selOn = $derived(sel !== null && sel.at === gs.moves ? sel : null);
  const locked = $derived(ctx.done || busy || intro);
  const shown = $derived<Board>(stage ?? gs);
  /** The table is exactly as dealt: there is nothing to restart. */
  const atStart = $derived(gs.stock === DEALS && gs.found.length === 0 && gs.cols.every((c, i) => c.length === puzzle.cols[i]!.length && c.every((x, k) => x === puzzle.cols[i]![k])));

  let destroyed = false;
  /**
   * (see tapCard) The last tap's move, kept so that tapping that very card again sends its run to the next destination. `head` is the first
   * card of the run that moved: a tap on any other card (a lower one of the run, a card that a finished run uncovered) is an
   * ordinary tap. It lives only while the state is the one the move produced, and not past a finished run.
   */
  let cycle: { head: number; base: SpiderState; from: number; idx: number; n: number; dests: number[]; pos: number; result: SpiderState } | null = null;

  /** The player has done something in this visit (a state that arrives later is then news, not a save being opened). */
  let touched = false;
  let tipShown = false;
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
  let badTimer: ReturnType<typeof setTimeout> | undefined;
  function say(text: string, ms = 2600): void {
    msg = text;
    clearTimeout(msgTimer);
    msgTimer = setTimeout(() => (msg = ''), ms);
  }
  function hush(): void {
    msg = '';
    clearTimeout(msgTimer);
  }
  const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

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
    // the keyboard cursor stays drawn while a run is selected, so the arrows never move blind
    const cc = cur ? gs.cols[cur.col]![cur.idx] : undefined;
    const held = dimHold;
    return cardViews(shown, puzzle.stock, g).map((c) => {
      let v = c;
      if (intro && c.pile[0] === 't') v = { ...c, x: front.x, y: front.y, up: false, covered: true };
      else if (dealing && c.pile[0] === 't') v = { ...c, covered: true };
      const d = delays.get(c.id);
      if (d !== undefined) v = { ...v, delay: d, ...(runFly && c.pile[0] === 'f' ? { covered: false } : {}) };
      if (held && c.pile[0] === 't') {
        // a column keeps the dimming it had until its own dealt card has landed on it: no grey cards with nothing on top
        const col = Number(c.pile.slice(1));
        if (held.from[col]! >= 0) v = { ...v, dim: c.idx < held.len[col]! && c.idx < held.from[col]! };
      }
      if (shown === gs) {
        if (sr?.has(c.id)) v = { ...v, hl: 'src' };
        else if (bad.has(c.id)) v = { ...v, hl: 'bad' };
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
      if (cur && cur.col === c) return { ...s, hl: 'cursor' as const };
      return s;
    });
  });
  /** Where the stock is, for the labelled button over it. */
  const stockAt = $derived(geo ? stockPlace(gs, geo) : null);
  const dealLabel = $derived(gs.stock > 0 ? `Deal ten cards, ${gs.stock} ${gs.stock === 1 ? 'deal' : 'deals'} left` : 'No deals left');

  // ---- the deal-in --------------------------------------------------------------------------------------
  let dealScheduled = false;
  const frames: number[] = [];
  /** The opening deal is under way: the cards still waiting on the stock have no shadow, or fifty-four would pile into one black edge. */
  let dealing = $state(false);
  function startDeal(): void {
    if (destroyed || !intro) return;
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
      hints.dispose();
      for (const t of timers) clearTimeout(t);
      clearTimeout(msgTimer);
      clearTimeout(warnTimer);
      clearTimeout(badTimer);
      for (const f of frames) cancelAnimationFrame(f);
    };
  });

  // a state that did not come from here (another device, a reload mid-game) just animates into place
  let lastOwn: SpiderState | null = null;
  let firstState = true;
  $effect.pre(() => {
    const s = gs;
    untrack(() => {
      if (s !== lastOwn) {
        delays = new Map();
        stage = null;
        busy = false;
        cycle = null;
        hint = null;
        sel = null;
        // a save adopted while the opening deal is starting: no deal-in of a table that was never played here, the saved one at rest
        if (!firstState && (intro || dealing)) {
          intro = false;
          dealing = false;
          epoch++;
        }
      }
      firstState = false;
    });
  });

  // ---- the notice when nothing useful can be done -------------------------------------------------------
  /** Whether the table is lost unless the player undoes: nothing can deal, turn a card or finish a run by moves alone. */
  let dead = $state(false);
  /** The notice was closed for this arrangement of the cards. */
  let dismissedFor = $state.raw<number[][] | null>(null);
  const verdicts = new WeakMap<number[][], boolean>();
  $effect(() => {
    const s = gs;
    const can = geo !== null && !ctx.done && !busy && !intro && !isWon(s);
    if (!can) {
      dead = false;
      return;
    }
    const known = verdicts.get(s.cols);
    if (known !== undefined) {
      dead = known;
      return;
    }
    dead = false;
    // after the last move's cards have landed, and never on the main thread: the search (a few thousand positions at most) runs
    // in the hint worker, where a long one cannot stutter a drag that is under way
    const t = setTimeout(async () => {
      const live = await hints.progress(s);
      if (live === undefined) return; // overtaken (a restart, a leave): the position it was about is gone
      verdicts.set(s.cols, live === false);
      if (!destroyed && s === gs) dead = live === false;
    }, 700);
    return () => clearTimeout(t);
  });
  const showNotice = $derived(dead && !restartOpen && dismissedFor !== gs.cols);

  // ---- the win ------------------------------------------------------------------------------------------
  let wasDone = untrack(() => ctx.done);
  /** Set by the move that wins: it plays its own closing sequence (last run, then the celebration). */
  let winPlanned = false;
  $effect(() => {
    const d = ctx.done;
    // a finished game that was merely opened shows its finished table at rest, silently; one that finishes elsewhere while
    // this table is being played (or has been open a few seconds) celebrates at once
    if (d && !wasDone && !winPlanned) {
      hint = null;
      if (touched || Date.now() - mountedAt > 4000) {
        sfx('win');
        table?.celebrate(180);
      }
    }
    wasDone = d;
  });

  // ---- one action, with its sounds and its two steps ----------------------------------------------------
  type How = 'move' | 'deal' | 'undo' | 'restart';

  /** Where the last pointer tap that played a move landed, when, and for how long a second tap in that place is the tail of a double tap on what it uncovered. */
  let taken: TapSpot | null = null;
  /** Where the pointer tap being handled right now landed (undefined for a key press): commit() files it as `taken` once the move is made. */
  let tapAt: TapAt | undefined;

  /** The face-up fan step (px) between the tapped card and the card above it in `s`: what the guard's radius is measured against. */
  function fanStep(s: SpiderState, col: number, idx: number): number | undefined {
    if (!geo) return undefined;
    const down = s.down[col]!;
    if (idx <= down) return undefined; // the card above is face down (it turns up with the move): the plain radius
    const ys = columnYs(geo, s.cols[col]!, down);
    return ys[idx]! - ys[idx - 1]!;
  }

  /** Every state change goes through here: the table animates whatever changed, we add the sound, the feel and the steps. */
  function commit(base: SpiderState, made: SpiderState, how: How, action?: Action): SpiderState {
    const next = made.hints === gs.hints ? made : { ...made, hints: gs.hints };
    lastOwn = next;
    touched = true;
    hush();
    hint = null;
    sel = null;
    cycle = null; // a move that is not a repeat tap on its own card ends the cycle; tapCard arms it again after this returns
    if ((how === 'move' || how === 'deal') && action) {
      const info = describeMove(puzzle.stock, base, action);
      if (action.kind === 'move' && tapAt) taken = tapSpot(tapAt, performance.now(), !!info?.flips.includes(action.from), fanStep(base, action.from, action.idx));
      else taken = null;
      if (info?.completes) {
        if (reduced()) instant(base, next, action);
        else stepped(base, next, action);
        return next;
      }
      delays = how === 'deal' ? dealDelays(nextRow(puzzle.stock, base.stock)) : new Map();
      ctx.haptic('tap');
      if (how === 'deal') {
        for (let c = 0; c < COLS; c++) sfx('deal', c * 45);
        holdDeal(base);
      } else {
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

  let freeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The next deal waits until this row has landed (a second tap on the stock would deal ten more cards). */
  function holdDeal(base: SpiderState): void {
    dealingRow = true;
    const mine = ++dimToken;
    const free = (): void => {
      if (mine !== dimToken) return; // a newer deal holds the lock now
      dealingRow = false;
      dimHold = null;
    };
    // the table says when nothing is gliding any more; the timer is the backstop (a row takes about 0.65 s). Only the NEWEST
    // deal's backstop may free the lock: an older one firing while a second row flies would let a third be dealt.
    clearTimeout(freeTimer);
    freeTimer = setTimeout(free, 1500);
    void table?.settled().then(() => {
      if (!destroyed) later(0, free);
    });
    if (reduced()) return;
    // columns keep their old dimming until the card dealt on them has landed
    dimHold = { from: base.cols.map((col, c) => col.length - topRunLen(col, base.down[c]!)), len: base.cols.map((col) => col.length) };
    for (let c = 0; c < COLS; c++) {
      later(c * DEAL_STEP + ARRIVE_MS, () => {
        if (mine === dimToken && dimHold) dimHold = { from: dimHold.from.map((f, i) => (i === c ? -1 : f)), len: dimHold.len };
      });
    }
  }

  /** A move or a deal that finishes a run, with reduced motion: the state at once, no intermediate picture. */
  function instant(base: SpiderState, next: SpiderState, action: Action): void {
    const win = isWon(next);
    if (win) winPlanned = true;
    delays = new Map();
    ctx.haptic('ok');
    if (action.kind === 'deal') for (let c = 0; c < COLS; c++) sfx('deal', c * 20);
    else sfx('place');
    sfx('run');
    if (win) {
      sfx('win');
      table?.celebrate();
    }
    update(next);
    if (action.kind === 'deal') holdDeal(base);
  }

  /** A move or a deal that finishes a run: land the cards, then fly the run off, then turn the card under it. */
  function stepped(base: SpiderState, next: SpiderState, action: Action): void {
    const win = isWon(next);
    const mid = interimBoard(base, action, puzzle.stock);
    if (win) winPlanned = true;
    stage = mid;
    busy = true;
    delays = action.kind === 'deal' ? dealDelays(nextRow(puzzle.stock, base.stock)) : new Map();
    ctx.haptic('tap');
    if (action.kind === 'deal') for (let c = 0; c < COLS; c++) sfx('deal', c * 45);
    else {
      sfx('place');
      if (mid.down.some((d, c) => d !== base.down[c])) sfx('flip', 130);
    }
    update(next);
    if (action.kind === 'deal') holdDeal(base);
    later(landMs(action), () => {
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

  /** A refused move: haptic, sound, a shake (which reduced motion skips) and a red outline (which it does not). */
  function reject(ids: number[]): void {
    ctx.haptic('err');
    sfx('bad');
    table?.shake(ids);
    bad = new Set(ids);
    clearTimeout(badTimer);
    badTimer = setTimeout(() => (bad = new Set()), 650);
  }

  // ---- moves --------------------------------------------------------------------------------------------
  function doMove(from: number, idx: number, to: number, base: SpiderState = gs): SpiderState | null {
    const action: Action = { kind: 'move', from, idx, to };
    const next = play(puzzle.stock, base, action);
    return next ? commit(base, next, 'move', action) : null;
  }
  /** Where the run that just moved now starts, for the keyboard cursor to follow. */
  const landed = (s: SpiderState | null, to: number, n: number): { col: number; idx: number } | null => (s ? { col: to, idx: Math.max(0, s.cols[to]!.length - n) } : null);

  function tapCard(col: number, idx: number): { col: number; idx: number } | null {
    const cards = gs.cols[col]!;
    if (idx < 0 || idx >= cards.length) {
      cycle = null; // an empty place: nothing to play, nothing to complain about
      return null;
    }
    const cy = cycle;
    if (cy && gs === cy.result && cy.dests.length > 1 && cards[idx] === cy.head && col === cy.dests[cy.pos] && gs.found.length === cy.base.found.length) {
      const pos = (cy.pos + 1) % cy.dests.length;
      const dest = cy.dests[pos]!;
      const r = doMove(cy.from, cy.idx, dest, cy.base);
      cycle = r && r.found.length === cy.base.found.length ? { ...cy, pos, result: r } : null;
      return landed(r, dest, cy.n);
    }
    cycle = null;
    if (idx < gs.down[col]!) return null; // a face-down card is not for touching
    // a dimmed card is refused first (shake, sound), so the guard below never swallows that tap in silence
    if (!isMovable(cards, gs.down[col]!, idx)) {
      reject([cards[idx]!]);
      return null;
    }
    // a second tap of a double tap lands in the same place, on the card the first one uncovered: it is not a request to play that card
    if (tapGuarded(taken, tapAt, performance.now())) {
      ctx.haptic('tap');
      return null;
    }
    let dests = rankTargets(gs, col, idx);
    if (dests.length === 0) {
      reject(cards.slice(idx));
      return null;
    }
    // the card Hint points at goes where Hint says
    const h = hintOn?.action;
    if (h && h.kind === 'move' && h.from === col && h.idx === idx && dests.includes(h.to)) dests = [h.to, ...dests.filter((t) => t !== h.to)];
    const base = gs;
    const n = cards.length - idx;
    const r = doMove(col, idx, dests[0]!);
    if (r && dests.length > 1 && r.found.length === base.found.length) {
      cycle = { head: cards[idx]!, base, from: col, idx, n, dests, pos: 0, result: r };
      if (!isWon(r) && !tipShown) {
        tipShown = true;
        toast('Tap again for another column');
      }
    }
    return landed(r, dests[0]!, n);
  }
  function selectRun(col: number, idx: number): void {
    cycle = null;
    const cards = gs.cols[col]!;
    if (idx < 0 || idx >= cards.length || idx < gs.down[col]!) return;
    if (!isMovable(cards, gs.down[col]!, idx)) {
      reject([cards[idx]!]);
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
    if (locked || gs.stock === 0 || dealingRow) return;
    cycle = null;
    if (!canDeal(gs)) {
      ctx.haptic('err');
      sfx('bad');
      const ids: number[] = [];
      for (let chunk = DEALS - gs.stock; chunk < DEALS; chunk++) for (let i = 0; i < COLS; i++) ids.push(puzzle.stock[chunk * COLS + i]!);
      table?.shake(ids);
      warn = true;
      clearTimeout(warnTimer);
      warnTimer = setTimeout(() => (warn = false), 1000);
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

  async function doHint(): Promise<void> {
    if (locked || hinting) return;
    if (hintOn) {
      ctx.haptic('tap');
      return;
    }
    cycle = null;
    const asked = gs;
    hinting = true;
    let a: Action | null | undefined;
    try {
      a = await hints.next(asked);
    } finally {
      hinting = false;
    }
    // overtaken: the player moved on while the search ran
    if (destroyed || a === undefined || gs.cols !== asked.cols || gs.stock !== asked.stock || locked) return;
    if (!a) {
      say('No new move to suggest. Try Undo.');
      ctx.haptic('err');
      return;
    }
    const next: SpiderState = { ...gs, hints: gs.hints + 1 };
    lastOwn = next;
    touched = true;
    sel = null;
    cycle = null;
    hint = { action: a, at: gs.moves };
    ctx.hint();
    update(next);
  }

  function confirmRestart(): void {
    restartOpen = false;
    cycle = null;
    sel = null;
    hints.reset();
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
  function ontap(id: number, at?: TapAt): void {
    if (locked) return;
    const w = where.get(id);
    if (w) {
      cursor = null;
      if (shiftDown) selectRun(w.col, w.idx);
      else {
        tapAt = at;
        try {
          tapCard(w.col, w.idx);
        } finally {
          tapAt = undefined;
        }
      }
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
    const r = (felt.querySelector('.frame') ?? felt).getBoundingClientRect();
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
    if (ctx.done) return; // a finished game is read-only: no cursor to draw
    // the first arrow press lands on column 0, whichever arrow it is
    const c0 = cur?.col ?? null;
    const col = c0 === null ? 0 : Math.max(0, Math.min(COLS - 1, c0 + dc));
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
    // a key held down is one press: it must not deal row after row, cycle columns or ask for hint after hint
    if (e.repeat && (k === 'd' || k === 'h' || k === 's' || k === 'enter' || k === ' ')) {
      if (!onButton) e.preventDefault();
      return;
    }
    if (k === 'u') doUndo();
    else if (k === 'h') void doHint();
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

  // a 2- or 4-suit game on the classic deck: say once, on this device, where the four-colour deck is
  onMount(() => {
    if (puzzle.suits < 2 || settings.deck === 'four' || ctx.done) return;
    try {
      if (localStorage.getItem('arcade.spider.deckTip')) return;
      localStorage.setItem('arcade.spider.deckTip', '1');
    } catch {
      return;
    }
    const t = setTimeout(() => toast('Hard to tell the suits apart? The four-colour deck is in Settings.', 5000), 1800);
    return () => clearTimeout(t);
  });
</script>

<svelte:window onkeydown={key} />

<div class="sp" data-testid="spider" data-variant={puzzle.variant} data-deal={puzzle.deal}>
  <div class="felt" bind:this={felt} onpointerdowncapture={capture}>
    <CardTable
      bind:this={table}
      bind:width={tw}
      bind:height={th}
      bind:inset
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
      {#if geo && stockAt}
        <!-- the stock as a real control for keyboards and screen readers; the table's own taps do the work for everyone else -->
        <button
          type="button"
          class="deal"
          data-testid="sp-deal"
          aria-label={dealLabel}
          aria-disabled={locked || gs.stock === 0}
          style:left="{stockAt.x}px"
          style:top="{stockAt.y}px"
          style:width="{geo.cw}px"
          style:height="{geo.ch}px"
          onclick={doDeal}
        ></button>
      {/if}
    </CardTable>
    {#if msg}<div class="note" role="status" data-testid="sp-note">{msg}</div>{/if}
    {#if showNotice}
      <div class="stuck" role="alert" data-testid="sp-stuck">
        <span class="what">No useful moves left</span>
        <button type="button" class="btn" onclick={doUndo} disabled={gs.undo.length === 0} data-testid="sp-stuck-undo"><span aria-hidden="true"><Icon name="undo" /></span> Undo</button>
        <button type="button" class="btn primary" onclick={() => (restartOpen = true)} disabled={atStart} data-testid="sp-stuck-restart"><span aria-hidden="true"><Icon name="restart" /></span> Restart</button>
        {#if ctx.newRandom}<button type="button" class="btn" onclick={() => ctx.newRandom?.()} data-testid="sp-stuck-new"><span aria-hidden="true"><Icon name="dice" /></span> New deal</button>{/if}
        <button type="button" class="btn close" aria-label="Dismiss" onclick={() => (dismissedFor = gs.cols)} data-testid="sp-stuck-close"><span aria-hidden="true"><Icon name="close" /></span></button>
      </div>
    {/if}
  </div>

  <div class="panel">
    <div class="status" aria-live="polite">
      <span class="score" data-testid="sp-status">Score <b class="n" data-testid="sp-score">{scoreOf(gs)}</b></span>
      <span class="sr">{gs.found.length} of 8 runs complete.</span>
      {#if msg}
        <span class="msg" data-testid="sp-msg">{msg}</span>
      {:else if dead && !showNotice && !restartOpen}
        <span class="msg" data-testid="sp-dead">No useful moves left</span>
      {:else}
        <span class="count-moves">
          <span class="part"><span class="n" data-testid="sp-moves">{gs.moves}</span> {moveWord}</span><span class="dot">&nbsp;·&nbsp;</span><span class="part" data-testid="sp-deals"><span class="n">{gs.stock}</span> {gs.stock === 1 ? 'deal' : 'deals'}{' '}<span class="rest">left</span></span>
        </span>
      {/if}
    </div>
    <div class="bar">
      <button type="button" class="act" onclick={doUndo} disabled={locked || gs.undo.length === 0} data-testid="sp-undo" title="Undo (U)"><span class="ic" aria-hidden="true"><Icon name="undo" /></span><span class="lb">Undo</span></button>
      <button type="button" class="act" class:busy={hinting} aria-busy={hinting} onclick={doHint} disabled={locked} data-testid="sp-hint" title="Hint (H)"><span class="ic" aria-hidden="true"><Icon name="bulb" /></span><span class="lb">Hint</span></button>
      <button type="button" class="act" onclick={() => (restartOpen = true)} disabled={locked || atStart} data-testid="sp-restart" title="Restart this deal"><span class="ic" aria-hidden="true"><Icon name="restart" /></span><span class="lb">Restart</span></button>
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
    /* nothing inside the felt may rise above the shell's sheets and toasts */
    isolation: isolate;
  }
  .panel {
    flex: none;
    width: 100%;
    max-width: 640px;
    margin: 0 auto;
  }
  .status {
    position: relative;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 4px calc(12px + var(--sar)) 2px calc(12px + var(--sal));
    font-size: 0.86rem;
    font-weight: 600;
    color: var(--muted);
    white-space: nowrap;
    min-height: 1.5em;
  }
  .status b {
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }
  .sr {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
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
    padding: 4px calc(10px + var(--sar)) calc(8px + var(--sab)) calc(10px + var(--sal));
  }
  .act {
    flex: 1;
    min-width: min-content; /* equal shares while the words fit; a longer word keeps its own width, whatever the font */
    min-height: 48px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border-radius: var(--radius);
    border: 2px solid var(--border);
    background: var(--surface);
    box-shadow: 0 3px 0 var(--edge);
    font-weight: 700;
    font-size: 0.95rem;
    padding: 0 6px;
    white-space: nowrap;
  }
  .act:active:not(:disabled) {
    transform: translateY(2px);
    box-shadow: 0 1px 0 var(--edge);
  }
  .act:disabled {
    opacity: 0.45;
    box-shadow: none;
  }
  .act.busy .ic {
    animation: think 0.7s ease-in-out infinite;
  }
  @keyframes think {
    50% {
      opacity: 0.25;
      transform: scale(0.85);
    }
  }
  /* the stock as a button: invisible, over the pile; it only shows when the keyboard is on it */
  .deal {
    position: absolute;
    padding: 0;
    border: 0;
    background: transparent;
    opacity: 0;
    pointer-events: none;
    border-radius: 6px;
  }
  .deal:focus-visible {
    opacity: 1;
    outline: 3px solid #fff;
    outline-offset: 2px;
  }
  /* a message over the table, in every layout: the status line is far from the stock, and absent in the rail */
  .note {
    position: absolute;
    left: 50%;
    bottom: 8px;
    transform: translateX(-50%);
    z-index: 5;
    max-width: calc(100% - 16px);
    padding: 6px 12px;
    border-radius: 999px;
    background: rgb(48 28 34 / 0.85);
    color: #fff;
    font-size: 0.85rem;
    font-weight: 600;
    pointer-events: none;
    white-space: nowrap;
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
  /* one line along the bottom of the felt: it covers the foot of the last cards, never the index at their top */
  .stuck {
    position: absolute;
    left: 50%;
    bottom: 6px;
    transform: translateX(-50%);
    z-index: 6;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 6px 4px 14px;
    /* max-content: with left 50% and translateX(-50%) the shrink-to-fit width stops at half the felt, which wrapped it needlessly */
    width: max-content;
    max-width: calc(100% - 12px);
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    box-shadow:
      0 6px 18px rgb(0 0 0 / 0.4),
      0 0 0 3px rgb(255 255 255 / 0.1);
    animation: rise 0.25s ease-out;
    flex-wrap: wrap;
    justify-content: center;
    white-space: nowrap;
  }
  .stuck .what {
    font-weight: 700;
    font-size: 0.92rem;
  }
  /* a narrow phone: the label and the close button share the first row, the three actions the second (nothing leaves the pill) */
  /* (one row needs a felt of about 525 px: a phone on its side loses its rail's width, a 568 px one is down to 500) */
  @media (max-width: 540px), (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2) and (max-width: 600px) {
    .stuck {
      width: calc(100% - 12px);
      padding: 6px 6px 6px 14px;
      border-radius: 22px;
    }
    .stuck .what {
      order: 1;
      flex: 1 1 calc(100% - 52px);
      white-space: normal;
    }
    .stuck .btn.close {
      order: 2;
    }
    .stuck .btn:not(.close) {
      order: 3;
      flex: 1 1 0;
      min-width: min-content; /* equal shares while the words fit; a longer one keeps its own width and padding */
      padding: 0 8px;
    }
  }
  .stuck .btn {
    min-height: 40px;
    padding: 0 12px;
    font-size: 0.85rem;
  }
  .stuck .btn.close {
    padding: 0;
    min-width: 40px;
    border-radius: 999px;
  }
  /* a narrow phone: three labels share one row, and in a font wider than Segoe UI they cannot keep their margins with an icon each.
     The icons are decoration (aria-hidden), so they go first; the word is a step smaller. */
  @media (max-width: 390px) {
    .stuck .btn:not(.close) > [aria-hidden] {
      display: none;
    }
  }
  @media (max-width: 340px) {
    .stuck .btn:not(.close) {
      font-size: 0.8rem;
    }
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
      width: calc(68px + var(--sar));
      max-width: none;
      margin: 0;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 4px calc(4px + var(--sar)) calc(4px + var(--sab)) 4px;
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
    .status .msg,
    .status .rest {
      display: none;
    }
    /* the rail is 60 px of text: each count stands on its own line above its word ("left" stays off: "deals left" is wider than the rail) */
    .status .n {
      display: block;
      font-weight: 650;
      color: var(--text);
    }
    /* the score too: its number above the word */
    .status .score {
      display: flex;
      flex-direction: column;
    }
    .status .score .n {
      order: -1;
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
      padding: 3px 5px 3px 12px;
    }
    .stuck .btn {
      min-height: 36px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .stuck {
      animation: none;
    }
    .act.busy .ic {
      animation: none;
      opacity: 0.45;
    }
  }
</style>
