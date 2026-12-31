<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import Icon from '../../components/Icon.svelte';
  import type { GameProps } from '../../../../games/core/types';
  import { lineBetween, snapPath } from '../../../../games/wordsearch/geometry';
  import { cellsOf, wordAt } from '../../../../games/wordsearch/index';
  import type { WsPuzzle, WsState } from '../../../../games/wordsearch/index';

  let { puzzle, state: ws, update, ctx }: GameProps<WsPuzzle, WsState> = $props();

  /** One hue per word (by its list position), so a found word's capsule and its list dot match. */
  const HUES = [350, 28, 140, 190, 220, 270, 310, 52, 168, 10, 245, 95, 330, 205, 120, 290, 40, 155, 255, 75, 180, 20, 232, 300, 108];

  const size = $derived(puzzle.size);
  const cellIds = $derived(Array.from({ length: puzzle.size * puzzle.size }, (_, i) => i));
  const total = $derived(puzzle.words.length);
  const foundSet = $derived(new Set(ws.found));
  const letter = (i: number) => puzzle.grid[i] ?? '';
  const rowOf = (i: number) => Math.floor(i / puzzle.size);
  const colOf = (i: number) => i % puzzle.size;

  let svgEl = $state<SVGSVGElement>();
  let listEl = $state<HTMLUListElement>();
  /** A drag in progress. */
  let drag = $state<{ id: number; start: number; cells: number[] } | null>(null);
  /** First letter chosen by a tap (or Enter), waiting for the last letter. */
  let anchor = $state<number | null>(null);
  /** Keyboard cursor; only drawn after a key was pressed. */
  let cursor = $state(0);
  let kbd = $state(false);
  let feedback = $state<{ text: string; kind: 'ok' | 'miss' | 'dupe' } | null>(null);
  let hintCell = $state<number | null>(null);
  let hintWord = $state<number | null>(null);
  let hintSeq = 0;
  let fresh = $state<number | null>(null);
  let live = $state('');

  // ---- zoom (the big grids only) --------------------------------------------------------------------------
  /** From 15 by 15 up the letters get small on a phone: pinch or the + and - buttons zoom, two fingers move the grid. */
  const zoomable = $derived(puzzle.size >= 15);
  /** Word chips flow in rows there; about how many rows they take, for sizing the grid (a phone's width, chips of len * 8 + 22 px). */
  const flowRows = $derived(Math.ceil((puzzle.words.reduce((n, w) => n + w.word.length * 8.4 + 24, 0) * 1.12) / 340));
  const MAX_ZOOM = 3;
  let zoom = $state({ x: 0, y: 0, z: 1 });
  const span = $derived(puzzle.size / zoom.z);
  /** Zoom level `z` with the grid point (u, v) at the fraction (fx, fy) of the window, kept inside the grid. */
  function setZoom(z: number, u: number, v: number, fx: number, fy: number) {
    const k = Math.min(MAX_ZOOM, Math.max(1, z));
    const w = puzzle.size / k;
    const at = (n: number) => Math.min(puzzle.size - w, Math.max(0, n));
    zoom = { x: at(u - fx * w), y: at(v - fy * w), z: k };
  }
  const zoomBy = (f: number) => setZoom(Math.abs(zoom.z * f - 1) < 0.05 ? 1 : zoom.z * f, zoom.x + span / 2, zoom.y + span / 2, 0.5, 0.5);
  /** Move the window just enough to show a cell with one cell to spare around it. */
  function showCell(i: number) {
    if (zoom.z === 1) return;
    const near = (from: number, c: number) => Math.min(Math.max(from, c + 2 - span), c - 1);
    setZoom(zoom.z, near(zoom.x, colOf(i)), near(zoom.y, rowOf(i)), 0, 0);
  }
  /** Fingers on the grid (big grids), and the two-finger gesture once there is one. */
  const fingers = new Map<number, { x: number; y: number }>();
  let pinch: { d: number; z: number; u: number; v: number } | null = null;
  let dragSince = 0;
  let last: PointerEvent | null = null;
  function two(): { d: number; fx: number; fy: number } | null {
    const [a, b] = [...fingers.values()];
    const r = svgEl?.getBoundingClientRect();
    if (!a || !b || !r || r.width === 0) return null;
    return { d: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), fx: ((a.x + b.x) / 2 - r.left) / r.width, fy: ((a.y + b.y) / 2 - r.top) / r.height };
  }
  /** Dragging a word past the edge of a zoomed window slides the window along. */
  function edgePan() {
    if (!drag || !last || zoom.z === 1) return;
    const r = svgEl?.getBoundingClientRect();
    if (r && r.width > 0) {
      const push = (f: number) => (f < 0.07 ? -1 : f > 0.93 ? 1 : 0) * 0.09;
      const dx = push((last.clientX - r.left) / r.width);
      const dy = push((last.clientY - r.top) / r.height);
      if (dx || dy) {
        setZoom(zoom.z, zoom.x + dx, zoom.y + dy, 0, 0);
        move(last);
      }
    }
    requestAnimationFrame(edgePan);
  }
  // a finished grid is shown whole
  $effect(() => {
    if (ctx.done) zoom = { x: 0, y: 0, z: 1 };
  });

  const timers: ReturnType<typeof setTimeout>[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms));
  };
  onDestroy(() => timers.forEach(clearTimeout));

  const selection = $derived.by((): number[] => {
    if (drag) return drag.cells;
    if (anchor === null) return [];
    if (kbd) return lineBetween(puzzle.size, anchor, cursor) ?? [anchor];
    return [anchor];
  });
  const bubbleText = $derived(feedback ? feedback.text : selection.map(letter).join(''));
  const bubbleKind = $derived(feedback ? feedback.kind : 'sel');
  const showBubble = $derived(feedback !== null || selection.length > 0);

  const centre = (i: number) => ({ x: colOf(i) + 0.5, y: rowOf(i) + 0.5 });

  function flash(text: string, kind: 'ok' | 'miss' | 'dupe') {
    feedback = { text, kind };
    const mine = feedback;
    later(() => {
      if (feedback === mine) feedback = null;
    }, kind === 'ok' ? 900 : 650);
  }

  function submit(cells: number[]) {
    if (ctx.done) return;
    const text = cells.map(letter).join('');
    const w = wordAt(puzzle, cells);
    if (w >= 0 && foundSet.has(w)) {
      ctx.haptic('tap');
      flash(text, 'dupe');
      return;
    }
    if (w >= 0) {
      fresh = w;
      later(() => {
        if (fresh === w) fresh = null;
      }, 700);
      if (hintWord === w) {
        hintWord = null;
        hintCell = null;
      }
      ctx.haptic('ok');
      flash(text, 'ok');
      live = `Found ${puzzle.words[w]!.word}`;
      update({ ...ws, found: [...ws.found, w], tries: ws.tries + 1 });
    } else {
      ctx.haptic('err');
      flash(text, 'miss');
      update({ ...ws, tries: ws.tries + 1 });
    }
  }

  /** The tap-first-letter, tap-last-letter way of choosing a word (also Enter on the keyboard). */
  function tap(i: number) {
    if (ctx.done) return;
    feedback = null;
    if (anchor === null) {
      anchor = i;
      ctx.haptic('tap');
      return;
    }
    if (anchor === i) {
      anchor = null;
      return;
    }
    const line = lineBetween(puzzle.size, anchor, i);
    if (line) {
      anchor = null;
      submit(line);
    } else {
      anchor = i;
      ctx.haptic('tap');
    }
  }

  function hint() {
    if (ctx.done) return;
    const left = puzzle.words.map((_, i) => i).filter((i) => !foundSet.has(i));
    if (left.length === 0) return;
    const w = left[ws.hints % left.length]!;
    ctx.hint();
    hintWord = w;
    hintCell = puzzle.words[w]!.start;
    showCell(hintCell);
    listEl?.children[w]?.scrollIntoView({ block: 'nearest' });
    const token = ++hintSeq;
    later(() => {
      if (hintSeq === token) {
        hintCell = null;
        hintWord = null;
      }
    }, 2600);
    update({ ...ws, hints: ws.hints + 1 });
  }

  // ---- pointer input -------------------------------------------------------------------------------------
  /** Pointer position in cell units (0..size), or null when the grid is not measurable. */
  function toCells(e: PointerEvent): { u: number; v: number } | null {
    const r = svgEl?.getBoundingClientRect();
    if (!r || r.width === 0) return null;
    return { u: zoom.x + ((e.clientX - r.left) / r.width) * span, v: zoom.y + ((e.clientY - r.top) / r.height) * span };
  }
  const clampCell = (n: number) => Math.min(puzzle.size - 1, Math.max(0, Math.floor(n)));

  function down(e: PointerEvent) {
    if (zoomable && !ctx.done && e.pointerType === 'touch') {
      if (e.isPrimary) {
        fingers.clear();
        pinch = null;
      }
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      // the second finger of a pinch lands at once, before the first has picked up a line of letters; a palm comes later
      if (fingers.size === 2 && !pinch && (!drag || (drag.cells.length < 3 && e.timeStamp - dragSince < 400))) {
        const g = two();
        if (g) {
          drag = null;
          svgEl?.setPointerCapture(e.pointerId);
          pinch = { d: g.d, z: zoom.z, u: zoom.x + g.fx * span, v: zoom.y + g.fy * span };
        }
      }
      if (pinch) return;
    }
    // one finger at a time: a second touch (a palm, the other thumb) must not hijack a drag in progress
    if (ctx.done || drag || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const p = toCells(e);
    if (!p) return;
    kbd = false;
    svgEl?.setPointerCapture(e.pointerId);
    const start = clampCell(p.v) * puzzle.size + clampCell(p.u);
    drag = { id: e.pointerId, start, cells: [start] };
    dragSince = e.timeStamp;
    last = e;
    if (zoom.z > 1) requestAnimationFrame(edgePan);
    feedback = null;
  }
  function move(e: PointerEvent) {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) {
      const g = fingers.size === 2 ? two() : null;
      if (g) setZoom((pinch.z * g.d) / pinch.d, pinch.u, pinch.v, g.fx, g.fy);
      return;
    }
    if (!drag || e.pointerId !== drag.id) return;
    last = e;
    const p = toCells(e);
    if (!p) return;
    const s = drag.start;
    const cells = snapPath(puzzle.size, s, p.u - (colOf(s) + 0.5), p.v - (rowOf(s) + 0.5));
    if (cells.length !== drag.cells.length) {
      ctx.haptic('tap');
      drag = { id: drag.id, start: s, cells };
    }
  }
  /** A finger left the grid. The pinch ends with its last finger, so the slower one never picks a letter. */
  function lift(e: PointerEvent) {
    fingers.delete(e.pointerId);
    if (fingers.size === 0) pinch = null;
  }
  function up(e: PointerEvent) {
    lift(e);
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.cells.length >= 2) {
      anchor = null;
      submit(d.cells);
    } else {
      tap(d.start);
    }
  }
  function cancel(e: PointerEvent) {
    lift(e);
    if (drag && e.pointerId === drag.id) drag = null;
  }

  // Desktop: put the keyboard to work straight away (a phone would pop nothing up, but skip it there anyway).
  onMount(() => {
    if (!ctx.done && matchMedia('(pointer: fine)').matches) svgEl?.focus({ preventScroll: true });
  });

  // ---- keyboard input ------------------------------------------------------------------------------------
  function key(e: KeyboardEvent) {
    const n = puzzle.size;
    const step: Record<string, [number, number]> = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
    const d = step[e.key];
    if (d) {
      e.preventDefault();
      kbd = true;
      cursor = clampCell(rowOf(cursor) + d[0]) * n + clampCell(colOf(cursor) + d[1]);
      showCell(cursor);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      kbd = true;
      tap(cursor);
    } else if (e.key === 'Escape') {
      if (anchor !== null) {
        e.stopPropagation();
        anchor = null;
      }
    } else if (e.key === 'h' || e.key === 'H') {
      hint();
    } else if (zoomable && (e.key === '+' || e.key === '=')) zoomBy(1.5);
    else if (zoomable && e.key === '-') zoomBy(1 / 1.5);
  }
</script>

<div class="ws" class:big={zoomable} data-testid="ws" data-size={puzzle.size} style="--rows:{zoomable ? flowRows : Math.ceil(total / 3)};--maxlen:{Math.max(...puzzle.words.map((w) => w.word.length))}">
  <div class="banner">
    {#if showBubble}
      {#key bubbleKind + bubbleText}
        <div class="bubble {bubbleKind}" data-testid="ws-bubble" aria-hidden="true">{bubbleText}</div>
      {/key}
    {:else}
      <h2 class="theme" data-testid="ws-title">{puzzle.theme}</h2>
    {/if}
  </div>

  <div class="gridbox">
    <div class="board">
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <svg
        bind:this={svgEl}
        class="play-surface grid"
        class:zoomed={zoom.z > 1}
        viewBox="{zoom.x} {zoom.y} {span} {span}"
        data-zoom={zoom.z.toFixed(2)}
        role="application"
        aria-label="Word search grid. Arrow keys move, Enter marks the first and last letter, H gives a hint."
        tabindex="0"
        data-testid="ws-grid"
        onpointerdown={down}
        onpointermove={move}
        onpointerup={up}
        onpointercancel={cancel}
        onlostpointercapture={cancel}
        oncontextmenu={(e) => e.preventDefault()}
        onkeydown={key}
        onblur={() => (kbd = false)}
      >
        {#each ws.found as w (w)}
          {@const a = centre(puzzle.words[w]!.start)}
          {@const b = centre(puzzle.words[w]!.end)}
          <line class="cap found" class:fresh={fresh === w} style="--h:{HUES[w % HUES.length]}" x1={a.x} y1={a.y} x2={b.x} y2={b.y} data-testid="ws-found-{w}" />
        {/each}

        {#if selection.length > 0}
          {@const a = centre(selection[0]!)}
          {@const b = centre(selection[selection.length - 1]!)}
          {#if selection.length === 1}
            <circle class="sel" cx={a.x} cy={a.y} r="0.4" />
          {:else}
            <line class="cap sel" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          {/if}
        {/if}

        {#if hintCell !== null}
          {#key hintCell + ':' + ws.hints}
            <circle class="hintring" cx={centre(hintCell).x} cy={centre(hintCell).y} r="0.46" data-testid="ws-hint-ring" />
          {/key}
        {/if}

        {#each cellIds as i (i)}
          <text class="ch" x={colOf(i) + 0.5} y={rowOf(i) + 0.5} dy="0.35em" text-anchor="middle">{letter(i)}</text>
        {/each}

        {#if kbd}
          <rect class="cursor" x={colOf(cursor) + 0.06} y={rowOf(cursor) + 0.06} width="0.88" height="0.88" rx="0.2" />
        {/if}
      </svg>
    </div>
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex (it scrolls on a short screen, so the keyboard must reach it) -->
  <ul class="words" bind:this={listEl} tabindex={zoomable ? 0 : undefined} aria-label="Words to find" data-testid="ws-words">
    {#each puzzle.words as w, i (w.word)}
      <li class="word" class:found={foundSet.has(i)} class:hinted={hintWord === i} data-testid="ws-word-{w.word}" data-found={foundSet.has(i)}>
        <span class="dot" style="--h:{HUES[i % HUES.length]}"></span><span class="txt">{w.word}</span>
      </li>
    {/each}
  </ul>

  <div class="foot">
    <span class="count" data-testid="ws-count"><b>{ws.found.length}</b> / {total} found</span>
    <span class="keys" aria-hidden="true">Arrows move · Enter marks first and last letter · H hint</span>
    {#if zoomable}
      <span class="zooms">
        <button type="button" class="zbtn" aria-label="Zoom out" disabled={zoom.z === 1} onclick={() => zoomBy(1 / 1.5)} data-testid="ws-zoom-out"><Icon name="minus" size="22px" /></button>
        <button type="button" class="zbtn" aria-label="Zoom in" disabled={ctx.done || zoom.z >= MAX_ZOOM} onclick={() => zoomBy(1.5)} data-testid="ws-zoom-in"><Icon name="plus" size="22px" /></button>
      </span>
    {/if}
    <button type="button" class="btn hintbtn" onclick={hint} disabled={ctx.done || ws.found.length >= total} data-testid="ws-hint">
      <Icon name="bulb" size="21px" /> Hint{#if ws.hints > 0}<span class="hn" data-testid="ws-hint-count">{ws.hints}</span>{/if}
    </button>
  </div>
  <p class="sr-only" aria-live="polite">{live}</p>
</div>

<style>
  .ws {
    flex: 1;
    min-height: 0;
    container-type: size;
    display: flex;
    flex-direction: column;
    padding: 0 12px calc(8px + var(--sab));
    gap: 6px;
  }
  .banner {
    flex: none;
    height: 34px;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
  }
  .theme {
    margin: 0;
    font-size: 1.35rem;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 100%;
    animation: fadein 0.25s ease-out;
  }
  .bubble {
    min-width: 64px;
    max-width: 100%;
    height: 32px;
    padding: 0 18px;
    border-radius: 999px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.25rem;
    letter-spacing: 0.14em;
    text-indent: 0.14em;
    white-space: nowrap;
    overflow: hidden;
    background: var(--accent);
    color: var(--accent-ink);
    box-shadow: var(--shadow);
    animation: pop 0.12s ease-out;
  }
  .bubble.ok {
    background: var(--ok);
    color: var(--ok-ink);
    animation: pop 0.18s ease-out;
  }
  .bubble.miss {
    background: var(--danger);
    color: var(--bg);
    animation: shake 0.32s ease-in-out;
  }
  .bubble.dupe {
    background: var(--surface-2);
    color: var(--muted);
    box-shadow: none;
  }

  /* The grid is a square as wide as the screen allows, or as tall as what is left once the banner, the word
     list (rows of at least 28 px) and the footer have their share. The word list takes whatever is spare. */
  .gridbox {
    flex: none;
    display: flex;
    justify-content: center;
  }
  .board {
    --side: max(180px, min(100cqw, calc(100cqh - 95px - var(--rows) * 26px - var(--sab))));
    width: var(--side);
    height: var(--side);
    padding: 4px;
    background: var(--surface);
    border: 2px solid var(--border);
    border-radius: 24px;
  }
  .grid {
    display: block;
    width: 100%;
    height: 100%;
    cursor: pointer;
    outline: none;
    border-radius: 10px;
    overflow: visible; /* the hint ring pulses past the outer edge of a border cell */
  }
  /* zoomed in, the grid is a window onto the letters */
  .grid.zoomed {
    overflow: hidden;
    border-radius: 16px;
  }
  .grid:focus-visible {
    outline: 3px solid var(--accent);
    outline-offset: 3px;
  }
  .ch {
    font-family: var(--font-display);
    font-size: 0.64px;
    font-weight: 500;
    fill: var(--text);
    pointer-events: none;
  }
  .cap {
    stroke-linecap: round;
    stroke-width: 0.78px;
    pointer-events: none;
  }
  .cap.found {
    stroke: hsl(var(--h) 72% 56% / 0.5);
  }
  :global(:root[data-theme='dark']) .cap.found {
    stroke: hsl(var(--h) 65% 55% / 0.6);
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .cap.found {
      stroke: hsl(var(--h) 65% 55% / 0.6);
    }
  }
  .cap.found.fresh {
    animation: capIn 0.4s ease-out;
  }
  .cap.sel {
    stroke: var(--accent);
    stroke-opacity: 0.5;
  }
  circle.sel {
    fill: var(--accent);
    fill-opacity: 0.5;
    pointer-events: none;
  }
  .hintring {
    fill: none;
    stroke: var(--near);
    stroke-width: 0.12px;
    pointer-events: none;
    transform-box: fill-box;
    transform-origin: center;
    animation: ring 0.85s ease-in-out 3;
  }
  .cursor {
    fill: none;
    stroke: var(--text);
    stroke-width: 0.07px;
    stroke-dasharray: 0.18 0.1;
    pointer-events: none;
  }

  .words {
    flex: 1 1 auto;
    min-height: 0;
    list-style: none;
    margin: 0;
    padding: 0 2px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-auto-rows: minmax(24px, 42px);
    align-content: center;
    gap: 2px 6px;
  }
  .word {
    display: flex;
    align-items: center;
    gap: 5px;
    min-height: 24px;
    /* shrinks with the longest word so it fits its column: a column is (width - padding - gaps) / 3, less the dot */
    font-size: clamp(0.7rem, calc(((100cqw - 16px) / 3 - 22px) / (0.74 * var(--maxlen))), 0.88rem);
    font-weight: 700;
    letter-spacing: 0.01em;
    color: var(--text);
    border-radius: 8px;
    padding: 0 2px;
    transition: color 0.25s, opacity 0.25s;
  }
  .txt {
    min-width: 0;
    white-space: nowrap;
    background: linear-gradient(currentColor, currentColor) no-repeat 0 55% / 0 2px;
    transition: background-size 0.3s ease-out;
  }
  .dot {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--muted) 60%, transparent);
    transition: background 0.25s, border-color 0.25s, transform 0.25s;
  }
  .word.found {
    color: var(--muted);
  }
  .word.found .txt {
    background-size: 100% 2px;
  }
  .word.found .dot {
    background: hsl(var(--h) 72% 52%);
    border-color: hsl(var(--h) 72% 52%);
    transform: scale(1.1);
  }
  .word.hinted {
    animation: hintchip 0.85s ease-in-out 3;
  }

  /* big grids: words flow in rows instead of columns, and scroll on a short screen so the grid keeps its size */
  .big .board {
    --side: max(180px, min(100cqw, max(62cqh, calc(100cqh - 95px - var(--rows) * 25px - var(--sab)))));
  }
  .big .words {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-content: safe center;
    gap: 1px 10px;
    overflow-y: auto;
    overscroll-behavior: contain;
    outline: none;
    /* the last visible row fades, so a list that goes on looks as if it does; the padding lets its true end clear the fade */
    padding-bottom: 14px;
    -webkit-mask-image: linear-gradient(#000 calc(100% - 20px), transparent);
    mask-image: linear-gradient(#000 calc(100% - 20px), transparent);
  }
  .big .words:focus-visible {
    box-shadow: 0 0 0 3px var(--accent);
    border-radius: 10px;
  }
  .big .word {
    font-size: 0.82rem;
  }
  .zooms {
    display: flex;
    gap: 6px;
  }
  .zbtn {
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    padding: 0;
    border: 2px solid var(--border);
    border-radius: 50%;
    background: var(--surface);
    color: var(--text);
  }
  .zbtn:active:not(:disabled) {
    background: var(--surface-2);
  }
  .zbtn:disabled {
    opacity: 0.45;
  }

  .foot {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 0 2px;
  }
  .keys {
    display: none;
    flex: 1;
    text-align: center;
    font-size: 0.8rem;
    color: var(--muted);
  }
  @media (pointer: fine) and (min-width: 700px) {
    .keys {
      display: block;
    }
  }
  .count {
    font-weight: 700;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .count b {
    color: var(--text);
  }
  .hintbtn {
    min-width: 112px;
  }
  .big .hintbtn {
    min-width: 0;
    padding: 0 16px;
  }
  .big .keys {
    display: none;
  }
  .hn {
    min-width: 20px;
    height: 20px;
    padding: 0 6px;
    border-radius: 10px;
    background: var(--surface-2);
    font-size: 0.8rem;
    line-height: 20px;
    text-align: center;
  }

  @keyframes pop {
    from {
      transform: scale(0.88);
      opacity: 0.4;
    }
  }
  @keyframes fadein {
    from {
      opacity: 0;
    }
  }
  @keyframes shake {
    20% {
      transform: translateX(-7px);
    }
    40% {
      transform: translateX(6px);
    }
    60% {
      transform: translateX(-4px);
    }
    80% {
      transform: translateX(3px);
    }
  }
  @keyframes capIn {
    from {
      stroke-width: 0.2px;
      opacity: 0;
    }
    55% {
      stroke-width: 0.9px;
    }
  }
  @keyframes ring {
    0%,
    100% {
      transform: scale(0.8);
      opacity: 0.35;
    }
    50% {
      transform: scale(1.2);
      opacity: 1;
    }
  }
  @keyframes hintchip {
    0%,
    100% {
      background: transparent;
    }
    50% {
      background: color-mix(in srgb, var(--near) 45%, transparent);
    }
  }
</style>
