<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import type { HintTarget } from '../../../../games/klondike/hint';
  import { restartState } from '../../../../games/klondike/restart';
  import { K, allFaceUp, cardOf, isWon, mv, mvA, mvB, mvFlip, mvKind, mvN, options, play, suitOf, undoLast } from '../../../../games/klondike/rules';
  import type { KPuzzle, KState, Option, Source } from '../../../../games/klondike/rules';
  import Sheet from '../../components/Sheet.svelte';
  import Icon from '../../components/Icon.svelte';
  import CardTable from '../../lib/cards/CardTable.svelte';
  import { shortWindow } from '../../lib/cards/geometry';
  import type { CardView, DropZone, SlotView } from '../../lib/cards/types';
  import { play as sfx, unlockSound } from '../../lib/sound';
  import { toast } from '../../lib/toast.svelte';
  import { ui } from '../../lib/ui.svelte';
  import { cardViews, colOf, dropZones, geometry, slotViews, steps } from './layout';
  import { createSolver } from './solverClient';
  import { DRAW_STEP_MS, flippedCards, preferHint, stockTapRefused, tooFresh, wasteNextUnseen, wasteShown } from './taps';
  import { tapGuarded, tapSpot } from '../../lib/cards/tapGuard';
  import type { TapAt, TapSpot } from '../../lib/cards/tapGuard';

  let { puzzle, state: gs, update, ctx }: GameProps<KPuzzle, KState> = $props();

  const draw = $derived(puzzle.draw);

  // ---- geometry -----------------------------------------------------------------------------------------
  let tw = $state(0);
  let th = $state(0);
  /** The bottom safe-area inset in px, measured by the table: the table of a phone on its side reaches the home indicator. */
  let inset = $state(0);
  const geo = $derived(tw > 0 && th > 0 ? geometry(tw, th, inset, shortWindow()) : null);
  /** A new table size (a resize, a turn of the phone) moves everything at once instead of gliding. */
  const geoKey = $derived(`${tw}x${th}x${inset}`);
  let table = $state<ReturnType<typeof CardTable>>();

  // ---- feedback state -----------------------------------------------------------------------------------
  /** A fresh deal waits at the stock for one frame, then flies out to the columns. */
  let intro = $state(untrack(() => gs.moves === 0 && !ctx.done));
  let busy = $state(false);
  /** The solver is working on a Hint. */
  let hintBusy = $state(false);
  let restartOpen = $state(false);
  let hint = $state.raw<(HintTarget & { at: number }) | null>(null);
  /** Per-card start delays of the move just made (a stock draw, a deal). The table applies them to that render's moves only. */
  let delays = $state.raw<Map<number, number>>(new Map());
  const hintOn = $derived(hint !== null && hint.at === gs.moves);
  const locked = $derived(ctx.done || busy || intro);

  /** The card (or empty place) the hint wants the move to land on. */
  const hintDest = $derived.by(() => {
    if (!hint || !hintOn || !hint.dest) return { card: -1, slot: '' };
    if (hint.dest.k === 'f') {
      const su = suitOf(hint.card);
      return gs.found[su]! > 0 ? { card: cardOf(su, gs.found[su]!), slot: '' } : { card: -1, slot: `f${su}` };
    }
    const col = gs.tab[hint.dest.col]!;
    return col.length ? { card: col[col.length - 1]!, slot: '' } : { card: -1, slot: `t${hint.dest.col}` };
  });

  // ---- what the table shows -----------------------------------------------------------------------------
  const base = $derived(geo ? cardViews(gs, draw, geo) : []);
  const views = $derived.by<CardView[]>(() => {
    const g = geo;
    if (!g) return [];
    const topStock = gs.stock.length - 1;
    return base.map((c) => {
      let v = c;
      if (intro) v = { ...c, x: g.stock.x, y: g.stock.y, up: false };
      const d = delays.get(c.id);
      if (d !== undefined) v = { ...v, delay: d };
      if (hintOn && hint) {
        if (c.id === hint.card) v = { ...v, hl: 'src' };
        else if (c.id === hintDest.card) v = { ...v, hl: 'dst' };
        else if (hint.stock && c.pile === 'stock' && c.idx === topStock) v = { ...v, hl: 'src' };
      }
      return v;
    });
  });
  const slotList = $derived.by<SlotView[]>(() => {
    if (!geo) return [];
    return slotViews(gs, geo).map((s) => {
      if (hintOn && hintDest.slot === s.key) return { ...s, hl: 'dst' as const };
      if (hintOn && hint?.stock && s.key === 'stock' && gs.stock.length === 0) return { ...s, hl: 'src' as const };
      return s;
    });
  });

  // ---- the deal-in, the warm-up -------------------------------------------------------------------------
  let destroyed = false;
  /** The solver lives in a Web Worker (or, where one cannot start, on the main thread after a busy state). */
  const solver = createSolver();
  const snap = (): KState => $state.snapshot(gs) as KState;
  let dealScheduled = false;
  let frames: number[] = [];

  /** Dealing order: row by row across the columns, 20 ms apart (28 cards: well under a second with the flight). */
  function dealDelays(s: KState): Map<number, number> {
    const m = new Map<number, number>();
    let n = 0;
    for (let r = 0; r < 7; r++) for (let c = r; c < 7; c++) m.set(s.tab[c]![r]!, n++ * 20);
    return m;
  }
  function startDeal(): void {
    if (destroyed) return;
    delays = dealDelays(gs);
    intro = false;
    for (let i = 0; i < 28; i += 1) sfx('deal', i * 20);
  }
  $effect(() => {
    if (!intro || !geo || dealScheduled) return;
    dealScheduled = true;
    // the cards must exist at the stock for a frame before they move: two animation frames
    frames.push(requestAnimationFrame(() => frames.push(requestAnimationFrame(startDeal))));
  });

  onMount(() => {
    // solve once while the player is looking at the deal, so the first Hint answers at once (only off the main thread:
    // without a worker the same solve would freeze the first drag)
    const warm = setTimeout(() => {
      if (!ctx.done && !destroyed && !puzzle.strict && solver.mode === 'worker') solver.warm(snap(), draw);
    }, 800);
    return () => {
      destroyed = true;
      solver.dispose();
      clearTimeout(warm);
      for (const f of frames) cancelAnimationFrame(f);
    };
  });

  // ---- sounds and staggers of a move --------------------------------------------------------------------
  /** A draw lands its cards one after another; a recycle sweeps the waste back from the top. */
  function staggerFor(prev: KState, next: KState): Map<number, number> {
    const m = new Map<number, number>();
    if (next.waste.length > prev.waste.length && next.stock.length < prev.stock.length) {
      next.waste.slice(prev.waste.length).forEach((c, i) => m.set(c, i * DRAW_STEP_MS));
    } else if (prev.stock.length === 0 && next.stock.length > 0 && next.waste.length === 0) {
      const n = prev.waste.length;
      const step = Math.min(14, 420 / Math.max(1, n));
      prev.waste.forEach((c, i) => m.set(c, (n - 1 - i) * step));
    }
    return m;
  }

  function cue(next: KState, how: 'play' | 'undo' | 'restart'): void {
    if (how === 'restart') {
      for (let i = 0; i < 6; i++) sfx('deal', i * 45);
      return;
    }
    if (how === 'undo') {
      sfx('place');
      return;
    }
    const rec = next.undo[next.undo.length - 1]!;
    const kind = mvKind(rec);
    if (kind === K.DRAW) {
      for (let i = 0; i < mvN(rec); i++) sfx('flip', i * DRAW_STEP_MS);
      return;
    }
    if (kind === K.RECYCLE) {
      for (let i = 0; i < 5; i++) sfx('deal', i * 45);
      return;
    }
    const suitDone = (kind === K.W2F && next.found[mvA(rec)] === 13) || (kind === K.T2F && next.found[mvB(rec)] === 13);
    if (suitDone && !isWon(next)) sfx('run');
    else if (!suitDone) sfx('place');
    if (mvFlip(rec)) sfx('flip', 130);
  }

  /** Every state change goes through here: the table animates whatever changed, we add the sound and the feel. */
  function commit(prev: KState, next: KState, how: 'play' | 'undo' | 'restart' = 'play', h: 'tap' | 'ok' = 'tap'): void {
    const now = performance.now();
    for (const c of flippedCards(prev.down, next.down, next.tab)) upAt.set(c, now);
    delays = how === 'play' ? staggerFor(prev, next) : how === 'restart' ? restartDelays(next) : new Map();
    ctx.haptic(h);
    cue(next, how);
    update(next);
  }
  function restartDelays(next: KState): Map<number, number> {
    const m = new Map<number, number>();
    next.tab.forEach((col, c) => col.forEach((card) => m.set(card, c * 28)));
    return m;
  }

  function reject(ids: number[]): void {
    ctx.haptic('err');
    sfx('bad');
    table?.shake(ids);
  }

  // ---- the win ------------------------------------------------------------------------------------------
  let wasDone = untrack(() => ctx.done);
  $effect(() => {
    const d = ctx.done;
    // a finished game that was merely opened shows its finished table; one that finishes now (here, or on another device) celebrates
    if (d && !wasDone) {
      hint = null;
      sfx('win');
      table?.celebrate(180);
    }
    wasDone = d;
  });

  // ---- moves --------------------------------------------------------------------------------------------
  /** The last tap's move, kept so that tapping the same card again swaps it for the next destination. */
  let lastTap: { card: number; prev: KState; opts: Option[]; i: number; expect: number } | null = null;
  let tipShown = false;
  /** When each card of a column last turned face up: a tap on it right then is the tail of a double tap. */
  const upAt = new Map<number, number>();
  /** When the stock last drew a card: a tap right after the LAST draw must not turn the waste over unseen (see stockTapRefused). */
  let lastDrawAt = -Infinity;
  /** Where the last pointer tap that played a move landed, and when: a second tap in that place is the tail of a double tap. */
  let taken: TapSpot | null = null;
  const reducedMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  function srcOf(id: number): Source | null {
    const v = base[id];
    if (!v) return null;
    if (v.pile[0] === 't') return v.up ? { k: 't', col: colOf(v.pile), idx: v.idx } : null;
    if (v.pile === 'waste') return v.idx === gs.waste.length - 1 ? { k: 'w' } : null;
    if (v.pile[0] === 'f') return v.idx === gs.found[colOf(v.pile)]! - 1 ? { k: 'f', suit: colOf(v.pile) } : null;
    return null;
  }
  const runOf = (src: Source): number[] => (src.k === 't' ? gs.tab[src.col]!.slice(src.idx) : [src.k === 'w' ? gs.waste[gs.waste.length - 1]! : cardOf(src.suit, gs.found[src.suit]!)]);

  /** The face-up fan step (px) of the pile a tap took from, as the table shows it now: what the guard's radius is measured against. */
  function fanStep(src: Source): number | undefined {
    if (!geo) return undefined;
    if (src.k === 't') return steps(geo, gs.down[src.col]!, gs.tab[src.col]!.length - gs.down[src.col]!).fu;
    if (src.k === 'w' && wasteShown(draw, gs.waste.length) > 1) return Math.hypot(geo.wasteStep.x, geo.wasteStep.y);
    return undefined;
  }

  /** `at`: where a click or touch landed (a double click has a second one); a key press has no place and is always deliberate. */
  function tapSource(src: Source, at?: TapAt): void {
    if (locked) return;
    const ids = runOf(src);
    const card = ids[0]!;
    const lt = lastTap;
    if (lt && lt.card === card && lt.expect === gs.moves && lt.opts.length > 1) {
      const i = (lt.i + 1) % lt.opts.length;
      const next = play(lt.prev, lt.opts[i]!.move, draw);
      if (next) {
        lastTap = { ...lt, i };
        commit(gs, { ...next, hints: gs.hints }, 'play', lt.opts[i]!.dest.k === 'f' ? 'ok' : 'tap');
        return;
      }
    }
    if (src.k === 'f') return; // taking a card back off a foundation is a drag, never an accident
    // the card Hint points at plays the hinted move, whatever the solver's other favourite would be
    const opts = preferHint(options(gs, src), hintOn && hint && !hint.stock && hint.card === card ? hint.move : null);
    const next = opts.length ? play(gs, opts[0]!.move, draw) : null;
    // a card with no move is refused first (shake, sound), so the guard below never swallows that tap in silence
    if (!next) {
      reject(ids);
      return;
    }
    // the second click of a double click lands in the same place, on the card the first one uncovered: it is not a request to play that one too
    if (tapGuarded(taken, at, performance.now())) {
      ctx.haptic('tap');
      return;
    }
    lastTap = { card, prev: gs, opts, i: 0, expect: next.moves };
    // the card under the finger afterwards was unseen when a column card turned up, or when the waste had not shown its next card
    const unseen = src.k === 'w' ? wasteNextUnseen(draw, gs.waste.length) : !!mvFlip(next.undo[next.undo.length - 1]!);
    taken = at ? tapSpot(at, performance.now(), unseen, fanStep(src)) : null;
    commit(gs, next, 'play', opts[0]!.dest.k === 'f' ? 'ok' : 'tap');
    if (opts.length > 1 && !tipShown && !isWon(next)) {
      tipShown = true;
      toast('Tap again for the other spot');
    }
  }

  function doDraw(): void {
    const now = performance.now();
    if (locked || stockTapRefused(gs.stock.length, lastDrawAt, now, reducedMotion())) return;
    const drawing = gs.stock.length > 0;
    const m = drawing ? mv(K.DRAW) : mv(K.RECYCLE);
    const next = play(gs, m, draw);
    lastTap = null;
    taken = null;
    if (!next) {
      ctx.haptic('err');
      return;
    }
    // every tap is applied at once: the cards of the draw before simply carry on to their places
    if (drawing) lastDrawAt = now;
    commit(gs, next);
  }

  function doUndo(): void {
    if (locked || puzzle.strict) return;
    const next = undoLast(gs);
    lastTap = null;
    taken = null;
    if (next) commit(gs, next, 'undo');
  }

  async function doHint(): Promise<void> {
    if (locked || hintBusy || puzzle.strict) return;
    if (hintOn) {
      ctx.haptic('tap');
      return;
    }
    const at = gs.moves;
    const asked = gs;
    hintBusy = true;
    let h: HintTarget | null = null;
    try {
      h = await solver.hint(snap(), draw);
    } finally {
      hintBusy = false;
    }
    // the player moved (or left) while the solver was thinking: its answer is about another table
    // (the move count cannot tell a Restart from no move at all: the table itself is what the answer was about; a hint-only update shares these arrays)
    if (destroyed || ctx.done || gs.moves !== at || gs.tab !== asked.tab || gs.stock !== asked.stock || gs.waste !== asked.waste) return;
    if (!h) {
      toast('No useful move. Try Undo.');
      ctx.haptic('err');
      return;
    }
    ctx.hint();
    hint = { ...h, at };
    update({ ...gs, hints: gs.hints + 1 });
  }

  function confirmRestart(): void {
    restartOpen = false;
    lastTap = null;
    taken = null;
    hint = null;
    commit(gs, restartState(puzzle, gs), 'restart');
  }

  // ---- auto-finish --------------------------------------------------------------------------------------
  /** Once every column is face up the solver says whether the rest is a formality; then the button appears. */
  let finishPlan = $state.raw<{ moves: number; plan: number[] } | null>(null);
  $effect(() => {
    void gs.moves; // a hint changes the state but not the position: the plan stays good
    if (busy) return;
    const s = untrack(() => gs);
    if (ctx.done || !allFaceUp(s)) {
      finishPlan = null;
      return;
    }
    let live = true;
    const t = setTimeout(async () => {
      const r = await solver.plan($state.snapshot(s) as KState, draw);
      if (live && !destroyed) finishPlan = r.won ? { moves: s.moves, plan: r.plan } : null;
    }, 60);
    return () => {
      live = false;
      clearTimeout(t);
    };
  });
  const canFinish = $derived(!!finishPlan && finishPlan.moves === gs.moves && !locked);
  /**
   * The big Auto-finish button floats over the foot of the table, and only where it covers no card: a table whose columns
   * run down to the bottom (a phone on its side) keeps just the button in the bar.
   */
  const FLOAT_ROOM = 52 + 8 + 6;
  const showFloat = $derived.by(() => {
    if (!canFinish || !geo) return false;
    let lowest = 0;
    for (const c of base) if (c) lowest = Math.max(lowest, c.y + geo.ch);
    return th - lowest >= FLOAT_ROOM;
  });

  async function doFinish(): Promise<void> {
    if (!canFinish || !finishPlan) return;
    const plan = finishPlan.plan;
    busy = true;
    lastTap = null;
    hint = null;
    let cur = gs;
    for (const m of plan) {
      if (destroyed) break;
      const next = play(cur, m, draw);
      if (!next) break;
      commit(cur, next, 'play', 'tap');
      cur = next;
      await new Promise((res) => setTimeout(res, 90));
    }
    busy = false;
  }

  // ---- the table's callbacks ----------------------------------------------------------------------------
  function grab(id: number): number[] | null {
    const src = srcOf(id);
    return src ? runOf(src) : null;
  }
  function drops(ids: number[]): DropZone[] {
    const src = srcOf(ids[0]!);
    return src && geo ? dropZones(gs, src, geo) : [];
  }
  function ondrop(ids: number[], key: string): void {
    const src = srcOf(ids[0]!);
    if (!src || locked) return;
    const opts = options(gs, src);
    const pick = key === 'f' ? opts.find((o) => o.dest.k === 'f') : opts.find((o) => o.dest.k === 't' && `t${o.dest.col}` === key);
    const next = pick ? play(gs, pick.move, draw) : null;
    lastTap = null;
    if (!next || !pick) return;
    commit(gs, next, 'play', pick.dest.k === 'f' ? 'ok' : 'tap');
  }
  function ontap(id: number, at?: TapAt): void {
    const v = base[id];
    if (!v || locked) return;
    if (v.pile === 'stock') return doDraw();
    if (tooFresh(upAt.get(id), performance.now())) return; // the second tap of a double tap: the card has not been seen yet
    const src = srcOf(id);
    if (src) tapSource(src, at);
    else if (v.pile === 'waste') reject([id]); // a card under the top of a fanned waste
  }
  function onslot(key: string): void {
    if (key === 'stock') doDraw();
  }

  // ---- keyboard -----------------------------------------------------------------------------------------
  function key(e: KeyboardEvent): void {
    if (ui.modalCount > 0) return; // a sheet is open: Ctrl+Z must not undo behind it either
    unlockSound();
    if (e.ctrlKey || e.metaKey || e.altKey) {
      if ((e.key === 'z' || e.key === 'Z') && !e.altKey) {
        e.preventDefault();
        doUndo();
      }
      return;
    }
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'SELECT' || tag === 'INPUT') return;
    const k = e.key.toLowerCase();
    const digit = /^(?:Digit|Numpad)([1-7])$/.exec(e.code);
    if (digit) {
      // 1..7: the card on top of that column; Shift+1..7: the whole face-up run (physical keys, any layout)
      const col = Number(digit[1]) - 1;
      const cards = gs.tab[col];
      if (!cards || cards.length === 0) return;
      tapSource({ k: 't', col, idx: e.shiftKey ? gs.down[col]! : cards.length - 1 });
    } else if (k === 'u') doUndo();
    else if (k === 'h') doHint();
    else if (k === 'f') void doFinish();
    else if (k === 'd' || (k === ' ' && tag !== 'BUTTON')) {
      e.preventDefault();
      if (!e.repeat) doDraw();
    } else if (k === 'w') tapSource({ k: 'w' });
  }

  // ---- view helpers -------------------------------------------------------------------------------------
  const nStock = $derived(gs.stock.length);
  const nWaste = $derived(gs.waste.length);
  const drawLabel = $derived(nStock > 0 ? `Draw from the stock, ${nStock} left` : nWaste > 0 ? 'Turn the waste over' : 'The stock is empty');
</script>

<svelte:window onkeydown={key} />

<div class="kl">
  <div class="felt">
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
      testid="kl-board"
      label="Klondike table"
    >
      {#if geo}
        <!-- the stock as a control for keyboard and screen-reader users: it sits over the pile, takes no pointer (the table
             handles those) and answers Enter, Space and a screen reader's activate -->
        <button
          type="button"
          class="stock-btn"
          style:left="{geo.stock.x}px"
          style:top="{geo.stock.y}px"
          style:width="{geo.cw}px"
          style:height="{geo.ch}px"
          aria-label={drawLabel}
          aria-disabled={locked || nStock + nWaste === 0}
          onclick={doDraw}
          data-testid="kl-draw"
        ></button>
      {/if}
    </CardTable>
    {#if showFloat}
      <button type="button" class="float-finish" onclick={doFinish} data-testid="kl-autofinish">Auto-finish</button>
    {/if}
  </div>

  <div class="panel">
    <div class="status" aria-live="polite">
      <span class="count-moves" data-testid="kl-status">
        {#if nStock + nWaste === 0}<span class="part">Stock empty</span>{:else}<span class="part">Stock {nStock}</span><span class="dot">&nbsp;·&nbsp;</span><span class="part">Waste {nWaste}</span>{/if}<span class="dot">&nbsp;·&nbsp;</span><span class="part"><span class="n" data-testid="kl-moves">{gs.moves}</span> {gs.moves === 1 ? 'move' : 'moves'}</span>
      </span>
    </div>
    <div class="bar">
      {#if !puzzle.strict}
      <button type="button" class="act" onclick={doUndo} disabled={locked || gs.undo.length === 0} data-testid="kl-undo" title="Undo (U)"><span class="ic" aria-hidden="true"><Icon name="undo" /></span><span class="lb">Undo</span></button>
      <button type="button" class="act" class:busy={hintBusy} onclick={doHint} disabled={locked} aria-busy={hintBusy} data-testid="kl-hint" title="Hint (H)"><span class="ic" aria-hidden="true"><Icon name="bulb" /></span><span class="lb">Hint</span></button>
      {/if}
      <button type="button" class="act" onclick={() => (restartOpen = true)} disabled={locked || gs.undo.length === 0} data-testid="kl-restart" title="Restart this deal"><span class="ic" aria-hidden="true"><Icon name="restart" /></span><span class="lb">Restart</span></button>
      {#if canFinish}
        <button type="button" class="act fin" onclick={doFinish} data-testid="kl-finish" title="Auto-finish (F)"><span class="ic" aria-hidden="true"><Icon name="check" weight={2.8} /></span><span class="lb"><span class="long">Auto-finish</span><span class="short" aria-hidden="true">Finish</span></span></button>
      {/if}
    </div>
  </div>
</div>

<Sheet open={restartOpen} title="Restart this deal?" onclose={() => (restartOpen = false)} testid="kl-restart-sheet">
  <p class="blurb">The cards go back as they were dealt. Your moves and hints so far still count, and the clock keeps running.</p>
  <div class="actions">
    <button type="button" class="btn primary block" onclick={confirmRestart} data-testid="kl-restart-yes">Restart the deal</button>
    <button type="button" class="btn block" onclick={() => (restartOpen = false)} data-testid="kl-restart-no">Keep playing</button>
  </div>
</Sheet>

<style>
  .kl {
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
    padding: 4px calc(12px + var(--sar)) 2px calc(12px + var(--sal));
    font-size: 0.86rem;
    font-weight: 600;
    color: var(--muted);
    white-space: nowrap;
  }
  .bar {
    display: flex;
    gap: 8px;
    padding: 4px calc(10px + var(--sar)) calc(8px + var(--sab)) calc(10px + var(--sal));
  }
  .act {
    flex: 1;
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
  /* equal shares while the words fit; a word that needs more keeps its own width and padding (the others give way), so no label
     ever leaves its button, whatever font the phone brings. min-content is the label with its padding (nothing wraps). */
  .act {
    min-width: min-content;
  }
  .act .short {
    display: none;
  }
  /* four buttons on a phone: the long word does not fit its share of the bar with a margin (it touched the edges on a 430 px iPhone) */
  @media (max-width: 480px) {
    .bar {
      gap: 6px;
    }
    .act .long {
      display: none;
    }
    .act .short {
      display: inline;
    }
  }
  /* a narrow phone (up to 379 px): four buttons share about 340 px, and a font wider than Segoe UI (every Android and Linux one) needs
     more than its share, so the icon and the word sit a little closer, the type is a step smaller, and the bar gives two px of its
     gap and four of its side padding to the buttons */
  @media (max-width: 379px) {
    .bar {
      gap: 4px;
      padding-left: calc(6px + var(--sal));
      padding-right: calc(6px + var(--sar));
    }
    .act {
      gap: 4px;
      font-size: 0.88rem;
    }
  }
  /* the smallest phones (up to 359 px): a wide font leaves no room for icon and word both. The icons are decoration (aria-hidden),
     so they go first */
  @media (max-width: 359px) {
    .act .ic {
      display: none;
    }
  }
  .act.fin:not(:disabled) {
    box-shadow: 0 3px 0 var(--accent-edge);
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }
  .stock-btn {
    position: absolute;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    pointer-events: none;
    z-index: 3000;
  }
  .stock-btn:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 2px;
  }
  .act.busy {
    animation: think 0.9s ease-in-out infinite;
  }
  @keyframes think {
    50% {
      opacity: 0.55;
    }
  }
  .float-finish {
    position: absolute;
    left: 50%;
    bottom: 8px;
    transform: translateX(-50%);
    z-index: 4000;
    min-height: 52px;
    padding: 0 28px;
    white-space: nowrap; /* a wide font wrapped "Auto-finish" at its hyphen on a 320 px phone */
    border-radius: 999px;
    border: 2px solid rgb(255 255 255 / 0.85);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 1.1rem;
    font-weight: 800;
    letter-spacing: 0.01em;
    box-shadow:
      0 8px 24px rgb(0 0 0 / 0.45),
      0 0 0 6px rgb(255 255 255 / 0.12);
    animation: rise 0.25s ease-out;
  }
  .float-finish:active {
    filter: brightness(0.92);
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
    .kl {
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
    }
    .status .part {
      display: block;
    }
    .status .dot {
      display: none;
    }
    /* the rail is 60 px of text: "1234 moves" is wider than that in most fonts, so the count stands on its own line above its word */
    .status .n {
      display: block;
      font-weight: 650;
      color: var(--text);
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
    /* the rail is 60 px wide: the short word keeps its margin inside the green button */
    .act .long {
      display: none;
    }
    .act .short {
      display: inline;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .float-finish,
    .act.busy {
      animation: none;
    }
  }
</style>
