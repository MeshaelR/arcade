<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import { HintPlanner } from '../../../../games/klondike/hint';
  import type { HintTarget } from '../../../../games/klondike/hint';
  import { K, allFaceUp, isRed, isWon, mv, options, play, rankOf, sourceCard, suitOf, undoLast } from '../../../../games/klondike/rules';
  import type { Dest, KPuzzle, KState, Option, Source } from '../../../../games/klondike/rules';
  import { solve } from '../../../../games/klondike/solver';
  import { toast } from '../../lib/toast.svelte';
  import { RANK_LABEL, SUIT_GLYPH, cardName, colX, geometry, layoutCards } from './layout';
  import type { Pos } from './layout';
  import { ui } from '../../lib/ui.svelte';

  let { puzzle, state: gs, update, ctx }: GameProps<KPuzzle, KState> = $props();

  const CODES = Array.from({ length: 52 }, (_, i) => i);
  const draw = $derived(puzzle.draw);

  // ---- geometry -----------------------------------------------------------------------------------------
  let boardW = $state(0);
  let boardH = $state(0);
  const geo = $derived(boardW > 0 && boardH > 0 ? geometry(boardW, boardH) : null);
  const pos = $derived<Pos[]>(geo ? layoutCards(gs, draw, geo) : []);

  // ---- feedback gs -----------------------------------------------------------------------------------
  let shake = $state(-1);
  let flipped = $state.raw<Set<number>>(new Set());
  let hint = $state.raw<(HintTarget & { at: number }) | null>(null);
  let busy = $state(false);
  let celebrate = $state(false);
  let intro = $state(untrack(() => gs.moves === 0 && !ctx.done));
  const hintOn = $derived(hint !== null && hint.at === gs.moves);

  /** The card on a column's top (or its empty slot) that the hint wants the move to land on. */
  const hintDest = $derived.by(() => {
    if (!hint || !hintOn || !hint.dest) return { card: -1, slot: '' };
    if (hint.dest.k === 'f') return { card: -1, slot: `f${suitOf(hint.card)}` };
    const col = gs.tab[hint.dest.col]!;
    return col.length ? { card: col[col.length - 1]!, slot: '' } : { card: -1, slot: `t${hint.dest.col}` };
  });

  // Newly face-up cards (turned over in a column, or drawn onto the waste) flip in.
  let prevUp: boolean[] = untrack(() => pos.map((p) => !!p?.up));
  $effect(() => {
    const now = pos;
    if (!now.length) return;
    const fresh = new Set<number>();
    now.forEach((p, c) => {
      if (p?.up && prevUp[c] === false) fresh.add(c);
    });
    prevUp = now.map((p) => !!p?.up);
    if (fresh.size === 0) return;
    flipped = fresh;
    const t = setTimeout(() => (flipped = new Set()), 350);
    return () => clearTimeout(t);
  });

  let wasDone = untrack(() => ctx.done);
  $effect(() => {
    const d = ctx.done;
    if (d && !wasDone) {
      celebrate = true;
      setTimeout(() => (celebrate = false), 3000);
    }
    wasDone = d;
  });

  onMount(() => {
    const t = intro ? setTimeout(() => (intro = false), 1400) : undefined;
    // solve once while the player is looking at the deal, so the first Hint answers at once
    const warm = setTimeout(() => {
      if (!ctx.done && !destroyed) planner.hint(gs, draw);
    }, 1800);
    const stop = () => {
      destroyed = true;
      clearTimeout(t);
      clearTimeout(warm);
    };
    return stop;
  });
  let destroyed = false;
  const planner = new HintPlanner();
  let tipShown = false;

  // ---- moves --------------------------------------------------------------------------------------------
  /** The last tap's move, kept so that tapping the same card again swaps it for the next destination. */
  let lastTap: { card: number; prev: KState; opts: Option[]; i: number; expect: number } | null = null;

  function commit(next: KState, h: 'tap' | 'ok' = 'tap'): void {
    ctx.haptic(h);
    update(next);
  }

  function reject(card: number): void {
    ctx.haptic('err');
    shake = card;
    setTimeout(() => {
      if (shake === card) shake = -1;
    }, 320);
  }

  function tapSource(src: Source): void {
    if (ctx.done || busy) return;
    const card = sourceCard(gs, src);
    if (card < 0) return;
    const lt = lastTap;
    if (lt && lt.card === card && lt.expect === gs.moves && lt.opts.length > 1) {
      const i = (lt.i + 1) % lt.opts.length;
      const next = play(lt.prev, lt.opts[i]!.move, draw);
      if (next) {
        lastTap = { ...lt, i };
        commit({ ...next, hints: gs.hints }, lt.opts[i]!.dest.k === 'f' ? 'ok' : 'tap');
        return;
      }
    }
    if (src.k === 'f') return; // taking a card back off a foundation is a drag, never an accident
    const opts = options(gs, src);
    const next = opts.length ? play(gs, opts[0]!.move, draw) : null;
    if (!next) {
      reject(card);
      return;
    }
    lastTap = { card, prev: gs, opts, i: 0, expect: next.moves };
    commit(next, opts[0]!.dest.k === 'f' ? 'ok' : 'tap');
    if (opts.length > 1 && !tipShown && !isWon(next)) {
      tipShown = true;
      toast('Tap again for the other spot');
    }
  }

  function doDraw(): void {
    if (ctx.done || busy) return;
    const m = gs.stock.length > 0 ? mv(K.DRAW) : mv(K.RECYCLE);
    const next = play(gs, m, draw);
    lastTap = null;
    if (!next) {
      ctx.haptic('err');
      return;
    }
    commit(next);
  }

  function doUndo(): void {
    if (ctx.done || busy) return;
    const next = undoLast(gs);
    lastTap = null;
    if (next) commit(next);
  }

  function doHint(): void {
    if (ctx.done || busy) return;
    if (hintOn) {
      ctx.haptic('tap');
      return;
    }
    const h = planner.hint(gs, draw);
    if (!h) {
      toast('No useful move. Try Undo.');
      ctx.haptic('err');
      return;
    }
    ctx.hint();
    hint = { ...h, at: gs.moves };
    update({ ...gs, hints: gs.hints + 1 });
  }

  async function doFinish(): Promise<void> {
    if (ctx.done || busy || !allFaceUp(gs)) return;
    busy = true;
    const r = solve(gs, draw, 30000);
    if (!r.won) {
      busy = false;
      toast("Can't finish this one automatically.");
      ctx.haptic('err');
      return;
    }
    let cur = gs;
    for (const m of r.plan) {
      if (destroyed) break;
      const next = play(cur, m, draw);
      if (!next) break;
      cur = next;
      update(cur);
      ctx.haptic('tap');
      await new Promise((res) => setTimeout(res, 70));
    }
    busy = false;
  }

  // ---- pointer: tap and drag ----------------------------------------------------------------------------
  let board = $state<HTMLDivElement>();
  let press: { id: number; sx: number; sy: number; src: Source | null; act: 'stock' | null; card: number; touch: boolean } | null = null;
  /**
   * A tap is committed by the click that follows it, not by pointerup: on a touch screen that click would
   * otherwise land on the completion sheet the move has just opened (its backdrop) and close it again.
   */
  let tapped: { src: Source | null; act: 'stock' | null; at: number } | null = null;
  let drag = $state.raw<{ codes: number[]; src: Source; dx: number; dy: number } | null>(null);
  const dragSet = $derived(new Set(drag?.codes ?? []));

  function sourceOf(code: number): Source | null {
    const p = pos[code];
    if (!p || !p.up) return null;
    if (p.zone === 'tab') return { k: 't', col: p.col, idx: p.idx };
    if (p.zone === 'waste') return p.idx === gs.waste.length - 1 ? { k: 'w' } : null;
    if (p.zone === 'found') return p.idx === gs.found[p.col]! - 1 ? { k: 'f', suit: p.col } : null;
    return null;
  }

  function down(e: PointerEvent): void {
    if (ctx.done || busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = (e.target as Element).closest<HTMLElement>('[data-code],[data-act]');
    if (!el) return;
    const act = el.dataset.act === 'stock' ? 'stock' : null;
    const code = el.dataset.code === undefined ? -1 : Number(el.dataset.code);
    const src = act ? null : sourceOf(code);
    if (!act && !src) return;
    tapped = null;
    press = { id: e.pointerId, sx: e.clientX, sy: e.clientY, src, act, card: code, touch: e.pointerType !== 'mouse' };
    board?.setPointerCapture(e.pointerId);
  }

  function move(e: PointerEvent): void {
    if (!press || press.id !== e.pointerId) return;
    const dx = e.clientX - press.sx;
    const dy = e.clientY - press.sy;
    if (!drag) {
      if (!press.src || Math.hypot(dx, dy) < (press.touch ? 16 : 8)) return;
      const src = press.src;
      const codes = src.k === 't' ? gs.tab[src.col]!.slice(src.idx) : [press.card];
      drag = { codes, src, dx, dy };
      ctx.haptic('tap');
      return;
    }
    drag = { ...drag, dx, dy };
  }

  function up(e: PointerEvent): void {
    const pr = press;
    if (!pr || pr.id !== e.pointerId) return;
    press = null;
    try {
      board?.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
    const d = drag;
    drag = null;
    // a drag that never got far from where it started is a tap with a slipping finger
    if (d && Math.hypot(d.dx, d.dy) >= (geo?.cw ?? 40) * 0.5) {
      drop(d);
      return;
    }
    tapped = { src: pr.src, act: pr.act, at: performance.now() };
  }

  function click(): void {
    const t = tapped;
    tapped = null;
    if (!t || performance.now() - t.at > 700) return;
    if (t.act === 'stock') doDraw();
    else if (t.src) tapSource(t.src);
  }

  function cancel(e: PointerEvent): void {
    if (press && press.id === e.pointerId) {
      press = null;
      drag = null;
    }
  }

  /** Land a dragged run where its centre is, if that is a legal destination. */
  function drop(d: { codes: number[]; src: Source; dx: number; dy: number }): void {
    const g = geo;
    const p0 = pos[d.codes[0]!];
    if (!g || !p0 || ctx.done) return;
    const cx = p0.x + g.cw / 2 + d.dx;
    const cy = p0.y + g.ch / 2 + d.dy;
    const opts = options(gs, d.src);
    let pick: Option | undefined;
    if (cy < g.tabY - 4) {
      if (cx > colX(g, 3) - g.cw / 2 && cx < colX(g, 6) + g.cw * 1.5) pick = opts.find((o) => o.dest.k === 'f');
    } else {
      let bestDist = (g.cw + g.gap) * 0.75;
      for (const o of opts) {
        if (o.dest.k !== 't') continue;
        const dist = Math.abs(cx - (colX(g, o.dest.col) + g.cw / 2));
        if (dist <= bestDist) {
          bestDist = dist;
          pick = o;
        }
      }
    }
    const next = pick ? play(gs, pick.move, draw) : null;
    lastTap = null;
    if (!next || !pick) {
      // put back where it came from: nothing was tried, so nothing to refuse
      const home = d.src.k === 't' ? colX(g, d.src.col) : d.src.k === 'w' ? colX(g, 1) : colX(g, 3 + d.src.suit);
      if (Math.abs(cx - (home + g.cw / 2)) <= g.cw * 0.75) return;
      reject(d.codes[0]!);
      return;
    }
    if (isWon(next)) {
      // (the shell's sheet ignores a stray click from this gesture for its first 400 ms)
      commit(next, 'ok');
      return;
    }
    commit(next, pick.dest.k === 'f' ? 'ok' : 'tap');
  }

  // ---- keyboard -----------------------------------------------------------------------------------------
  function key(e: KeyboardEvent): void {
    if (ui.modalCount > 0) return; // a sheet is open: Ctrl+Z must not undo behind it either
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
      doDraw();
    } else if (k === 'w') tapSource({ k: 'w' });
    else return;
    if (k !== 'tab') (e.target as HTMLElement | null)?.blur?.();
  }

  // ---- view helpers -------------------------------------------------------------------------------------
  const faceCard = (c: number): boolean => rankOf(c) >= 11;
  const status = $derived(
    gs.waste.length + gs.stock.length === 0 ? 'Stock empty' : `Stock ${gs.stock.length} · Waste ${gs.waste.length}`,
  );
  const drawLabel = $derived(gs.stock.length === 0 && gs.waste.length > 0 ? '↻ Recycle' : '▸ Draw');
  const canFinish = $derived(allFaceUp(gs) && !ctx.done && !busy);
  const slotOf = (s: string) => (hintDest.slot === s ? 'hl-dest' : '');
</script>

<svelte:window onkeydown={key} />

<div class="kl">
  <!-- keyboard play is handled by the window keydown above; the board itself is a pointer surface -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div
    class="board play-surface"
    class:celebrate
    bind:this={board}
    bind:clientWidth={boardW}
    bind:clientHeight={boardH}
    style:--cw="{geo?.cw ?? 0}px"
    style:--ch="{geo?.ch ?? 0}px"
    role="application"
    aria-label="Klondike table"
    data-testid="kl-board"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={cancel}
    onclick={click}
  >
    {#if geo}
      <!-- empty places -->
      {#each [0, 1, 2, 3, 4, 5, 6] as c (c)}
        <div class="slot {slotOf(`t${c}`)}" style:transform="translate3d({colX(geo, c)}px, {geo.tabY}px, 0)" data-slot="t{c}"></div>
      {/each}
      {#each [0, 1, 2, 3] as s (s)}
        <div class="slot found-slot {slotOf(`f${s}`)}" class:red={s & 1} style:transform="translate3d({colX(geo, 3 + s)}px, {geo.topY}px, 0)" data-slot="f{s}">{SUIT_GLYPH[s]}</div>
      {/each}
      <div class="slot stock-slot" style:transform="translate3d({colX(geo, 0)}px, {geo.topY}px, 0)" data-slot="stock">{gs.waste.length > 0 ? '↻' : ''}</div>
      <div class="slot waste-slot" style:transform="translate3d({colX(geo, 1)}px, {geo.topY}px, 0)"></div>

      {#each CODES as code (code)}
        {@const p = pos[code]}
        {#if p}
          {@const dragging = dragSet.has(code)}
          {@const sx = dragging && drag ? drag.dx : 0}
          {@const sy = dragging && drag ? drag.dy : 0}
          <div
            class="card {p.zone}"
            class:up={p.up}
            class:red={isRed(code)}
            class:dragging
            class:shake={shake === code}
            class:flip={flipped.has(code)}
            class:covered={p.zone === 'tab' ? false : p.zone === 'waste' && draw === 3 ? p.idx < gs.waste.length - 3 : p.zone === 'stock' ? p.idx < gs.stock.length - 1 : p.zone === 'found' ? p.idx < gs.found[p.col]! - 1 : p.idx < gs.waste.length - 1}
            class:hl={hintOn && hint?.card === code}
            class:hl-dest={hintDest.card === code}
            class:intro={intro && p.zone === 'tab'}
            style:transform="translate3d({p.x + sx}px, {p.y + sy}px, 0)"
            style:z-index={dragging ? 500 + p.idx : p.z}
            style:--d="{(Math.min(p.idx, 6) * 7 + p.col) * 11}ms"
            style:--sx="{colX(geo, 0)}px"
            style:--sy="{geo.topY}px"
            style:--r={rankOf(code)}
            style:--su={suitOf(code)}
            data-code={code}
            data-testid="card-{code}"
            role={p.up ? 'button' : undefined}
            aria-label={p.up ? cardName(code) : undefined}
          >
            <div class="in" class:back={!p.up}>
              {#if p.up}
                <span class="corner"><b>{RANK_LABEL[rankOf(code)]}</b><i>{SUIT_GLYPH[suitOf(code)]}</i></span>
                <span class="mid" class:court={faceCard(code)}>
                  {#if faceCard(code)}<em>{RANK_LABEL[rankOf(code)]}</em><i>{SUIT_GLYPH[suitOf(code)]}</i>{:else}{SUIT_GLYPH[suitOf(code)]}{/if}
                </span>
              {/if}
            </div>
          </div>
        {/if}
      {/each}

      <!-- the stock takes every tap on its pile, empty or not -->
      <div class="stock-hit" style:transform="translate3d({colX(geo, 0)}px, {geo.topY}px, 0)" data-act="stock" data-testid="stock" role="button" aria-label={gs.stock.length ? 'Draw from the stock' : 'Turn the waste over'}>
        {#if gs.stock.length > 0}<span class="count" class:lit={hintOn && hint?.stock}>{gs.stock.length}</span>{/if}
        {#if hintOn && hint?.stock}<span class="ring"></span>{/if}
      </div>
    {/if}
  </div>

  <div class="status" aria-live="polite">
    <span class="win">✓ Every deal is winnable</span>
    <span class="count-moves" data-testid="kl-status">{status} · <span data-testid="kl-moves">{gs.moves}</span> {gs.moves === 1 ? 'move' : 'moves'}</span>
  </div>

  <div class="bar">
    <button type="button" class="act" onclick={doUndo} disabled={ctx.done || busy || gs.undo.length === 0} data-testid="kl-undo" title="Undo (U)">↶ Undo</button>
    <button type="button" class="act" onclick={doHint} disabled={ctx.done || busy} data-testid="kl-hint" title="Hint (H)">💡 Hint</button>
    <button type="button" class="act" onclick={doDraw} disabled={ctx.done || busy || gs.stock.length + gs.waste.length === 0} data-testid="kl-draw" title="Draw (D or Space)">{drawLabel}</button>
    <button type="button" class="act fin" onclick={doFinish} disabled={!canFinish} data-testid="kl-finish" title="Finish (F)">✓ Finish</button>
  </div>
</div>

<style>
  .kl {
    --card: #fffdf7;
    --card-edge: #b9b3a3;
    --ink: #1f2527;
    --red: #c2312b;
    --back-a: #1f6f6b;
    --back-b: #17564f;
    --slot: #8a958f;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  :global(:root[data-theme='dark']) .kl {
    --card: #ebe7da;
    --card-edge: #0a0f0e;
    --red: #b42b27;
    --back-a: #2f8f89;
    --back-b: #226b66;
    --slot: #5f7774;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .kl {
      --card: #ebe7da;
      --card-edge: #0a0f0e;
      --red: #b42b27;
      --back-a: #2f8f89;
      --back-b: #226b66;
      --slot: #5f7774;
    }
  }

  .board {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .slot {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    border: 2px dashed var(--slot);
    border-radius: calc(var(--cw) * 0.12);
    opacity: 0.55;
    display: grid;
    place-items: center;
    color: var(--slot);
    font-size: calc(var(--cw) * 0.5);
    line-height: 1;
    pointer-events: none;
  }
  .slot.waste-slot {
    border: 0;
  }
  .slot.found-slot.red {
    color: var(--red);
  }
  .slot.stock-slot {
    font-size: calc(var(--cw) * 0.55);
  }

  .card {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    border-radius: calc(var(--cw) * 0.12);
    transition: transform 0.2s cubic-bezier(0.2, 0.8, 0.25, 1);
    will-change: transform;
    color: var(--ink);
    font-size: calc(var(--cw) * 0.3);
  }
  .card.red {
    color: var(--red);
  }
  .card.stock {
    pointer-events: none;
  }
  .card.dragging {
    transition: none;
    filter: drop-shadow(0 6px 8px rgb(0 0 0 / 0.35));
  }
  .in {
    position: relative;
    width: 100%;
    height: 100%;
    border-radius: inherit;
    background: var(--card);
    border: 1px solid var(--card-edge);
    box-shadow: 0 1px 2px rgb(0 0 0 / 0.28);
    overflow: hidden;
    cursor: pointer;
  }
  .in.back {
    border-color: var(--card);
    background:
      repeating-linear-gradient(45deg, transparent 0 5px, rgb(255 255 255 / 0.1) 5px 6px),
      repeating-linear-gradient(-45deg, var(--back-a) 0 5px, var(--back-b) 5px 10px);
    box-shadow:
      inset 0 0 0 calc(var(--cw) * 0.06) var(--card),
      0 1px 2px rgb(0 0 0 / 0.28);
    cursor: default;
  }
  .card.covered .in {
    box-shadow: none;
  }
  .card.flip .in {
    animation: reveal 0.24s ease-out;
  }
  .corner {
    position: absolute;
    left: 0.25em;
    top: 0.08em;
    display: flex;
    align-items: baseline;
    gap: 0.04em;
    line-height: 1.05;
    white-space: nowrap;
    font-size: 0.92em;
  }
  .corner b {
    font-weight: 800;
    letter-spacing: -0.04em;
  }
  .corner i {
    font-style: normal;
    font-size: 0.95em;
  }
  .mid {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding-top: 1.1em;
    font-size: 1.85em;
    line-height: 1;
  }
  .mid.court {
    padding-top: 0.9em;
    grid-auto-flow: row;
    align-content: center;
    gap: 0;
  }
  .mid.court em {
    font-style: normal;
    font-family: Georgia, 'Times New Roman', serif;
    font-weight: 700;
    font-size: 1.15em;
    line-height: 0.95;
  }
  .mid.court i {
    font-style: normal;
    font-size: 0.7em;
  }

  .card.hl .in {
    box-shadow:
      0 0 0 3px var(--accent),
      0 0 14px 2px var(--accent);
    animation: pulse 1s ease-in-out infinite;
  }
  .card.hl-dest .in,
  .slot.hl-dest {
    box-shadow:
      0 0 0 3px var(--near),
      0 0 14px 2px var(--near);
    animation: pulse 1s ease-in-out infinite;
  }
  .slot.hl-dest {
    opacity: 1;
  }
  .card.shake {
    animation: shake 0.3s linear;
  }
  .card.intro {
    animation: deal 0.38s cubic-bezier(0.2, 0.8, 0.25, 1) backwards;
    animation-delay: var(--d);
  }

  .stock-hit {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    z-index: 100;
    cursor: pointer;
    border-radius: calc(var(--cw) * 0.12);
  }
  .count {
    position: absolute;
    right: 3px;
    bottom: 3px;
    min-width: 1.6em;
    padding: 0 0.35em;
    border-radius: 999px;
    background: rgb(0 0 0 / 0.55);
    color: #fff;
    font-size: calc(var(--cw) * 0.24);
    font-weight: 700;
    line-height: 1.6;
    text-align: center;
    pointer-events: none;
  }
  .ring {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    box-shadow:
      0 0 0 3px var(--accent),
      0 0 14px 2px var(--accent);
    animation: pulse 1s ease-in-out infinite;
    pointer-events: none;
  }

  .celebrate .card.found {
    animation: hop 0.7s ease-in-out both;
    animation-delay: calc(var(--r) * 45ms + var(--su) * 110ms);
  }

  .status {
    flex: none;
    display: flex;
    justify-content: space-between;
    gap: 8px;
    padding: 2px 12px 4px;
    font-size: 0.78rem;
    color: var(--muted);
  }
  .win {
    color: var(--ok-text);
    font-weight: 600;
  }
  .bar {
    flex: none;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    padding: 4px 10px calc(8px + var(--sab));
  }
  .act {
    min-height: 48px;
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
  .act.fin:not(:disabled) {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-ink);
  }

  @keyframes pulse {
    50% {
      filter: brightness(1.12);
    }
  }
  @keyframes reveal {
    from {
      transform: scaleX(0.05);
    }
  }
  @keyframes shake {
    20% {
      translate: -4px 0;
    }
    50% {
      translate: 4px 0;
    }
    80% {
      translate: -2px 0;
    }
  }
  @keyframes deal {
    from {
      transform: translate3d(var(--sx), var(--sy), 0);
      opacity: 0;
    }
  }
  @keyframes hop {
    40% {
      translate: 0 -16px;
    }
  }
</style>
