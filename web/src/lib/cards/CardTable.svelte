<!--
  CardTable: the shared card table of the solitaire games.

  The game says WHERE every card is (a declarative list); the table makes everything move. Each card is ONE persistent
  DOM element keyed by its id, placed with transform: translate3d, and a CSS transition glides it whenever its position
  changes: a move, an undo, a deal, an auto-move, a state adopted from another device. Dragging moves the real cards.

  PROPS
    cards      CardView[]   { id, rank 0..12, suit 0 spades 1 hearts 2 clubs 3 diamonds, up, x, y, z (0..999), pile, idx,
                              delay? (ms before this card's next move starts: a staggered deal), hl? 'src'|'dst'|'cursor',
                              covered? (hidden under another card of a stacked pile: no shadow) }
                            ids are stable integers; the table orders its DOM by id and never re-orders it.
    slots      SlotView[]   { key, x, y, kind 'empty'|'foundation'|'stock', suit?, label?, hl?, warn? }: outlined places,
                            tappable (onslot). stock: draws a recycle arrow, and `label` floats over the pile as a count.
    cw, ch     card size in px (ch = cw * 1.4: see CARD_RATIO in geometry.ts)
    geoKey     any value that changes when the geometry changes (resize, rotate): that update does NOT animate. A changed
               cw or ch counts too. The first render never animates either.
    locked     ignore all input (finished game, a scripted sequence running)
    grab(id)   ids that lift together when this card is pressed, bottom to top, or null when it cannot be picked up
    drops(ids) DropZone[] { key, x, y, w, h, lx, ly }: the legal destinations for those ids. The rect is the generous hit
               area; lx/ly is where the first lifted card would land (a soft outline shows there while it is the pick).
    ondrop(ids, key)  released over a legal zone (chosen by pickZone: the largest overlap of the first lifted card). Update
               your state in this call: the cards glide from where they were let go to their resting place. Anywhere else
               they glide home, silently.
    ontap(id) / onslot(key)  a press and release without a drag, called on release.
    onlift(ids) a drag began (haptics).
    bind:width / bind:height  the table's pixel size (the game lays out from it). testid, label.
  METHODS (bind:this)
    shake(ids)         a short horizontal shake of those cards
    celebrate(delay?)  the win: cards leave their piles one by one, fall, bounce and leave sideways; CELEBRATE_MS in all
                       (about 2.4 s) whatever the number of cards. Returns the milliseconds it will take (0 when skipped for
                       prefers-reduced-motion). Input is ignored meanwhile; the cards are back on their piles afterwards.
  A DEAL-IN: render the cards at the stock first, and in a later frame (two rAFs or a short timeout) render them in their
  places with `delay` staggered: the elements exist, then they move.

  TEST HOOKS: card-<id> with data-id data-pile data-idx data-up ("1"/"0") and data-card="<rank>-<suit>" only when face up;
  slot-<key>; the table has data-testid={testid} (default "card-table").
-->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import { settings } from '../settings.svelte';
  import { unlockSound } from '../sound';
  import CardFace from './CardFace.svelte';
  import CardSprite from './CardSprite.svelte';
  import { CELEBRATE_MS, FALL_MS, LAUNCH_MS, fallFrames } from './celebrate';
  import { FLIGHT_MS, cardName, dragThreshold, pickZone } from './geometry';
  import type { CardView, DropZone, SlotView } from './types';

  interface Props {
    cards: CardView[];
    slots?: SlotView[];
    cw: number;
    ch: number;
    geoKey?: unknown;
    locked?: boolean;
    grab?: (id: number) => number[] | null;
    drops?: (ids: number[]) => DropZone[];
    ondrop?: (ids: number[], key: string) => void;
    ontap?: (id: number) => void;
    onslot?: (key: string) => void;
    onlift?: (ids: number[]) => void;
    testid?: string;
    label?: string;
    width?: number;
    height?: number;
    /** Anything the game wants drawn inside the table, above the cards (rarely needed). */
    children?: Snippet;
  }
  let {
    cards,
    slots = [],
    cw,
    ch,
    geoKey = 0,
    locked = false,
    grab = () => null,
    drops = () => [],
    ondrop,
    ontap,
    onslot,
    onlift,
    testid = 'card-table',
    label = 'Card table',
    width = $bindable(0),
    height = $bindable(0),
    children,
  }: Props = $props();

  const LIFT_Z = 5000;
  const FLY_Z = 1000;

  let root = $state<HTMLDivElement>();
  const els = new Map<number, HTMLElement>();
  function reg(node: HTMLElement, id: number) {
    els.set(id, node);
    return {
      update(next: number) {
        els.delete(id);
        id = next;
        els.set(id, node);
      },
      destroy() {
        if (els.get(id) === node) els.delete(id);
      },
    };
  }

  /** The DOM is ordered by id and never re-ordered: moving a node in the DOM would cancel its running transition. */
  const ordered = $derived([...cards].sort((a, b) => a.id - b.id));
  const byId = $derived(new Map(cards.map((c) => [c.id, c])));

  // ---- flights ------------------------------------------------------------------------------------------------
  /** A card that is changing position sits above the resting ones until it arrives (time-based, not transitionend). */
  let flying = $state.raw<Set<number>>(new Set());
  let instant = $state(false);
  const flightEnd = new Map<number, number>();
  const lastPos = new Map<number, { x: number; y: number }>();
  let lastGeo = '';
  let sweepTimer: ReturnType<typeof setTimeout> | undefined;
  let instantFrame = 0;

  function publish(): void {
    flying = new Set(flightEnd.keys());
  }
  function scheduleSweep(): void {
    clearTimeout(sweepTimer);
    if (flightEnd.size === 0) return;
    let min = Infinity;
    for (const e of flightEnd.values()) min = Math.min(min, e);
    sweepTimer = setTimeout(sweep, Math.max(16, min - performance.now()));
  }
  function sweep(): void {
    const now = performance.now();
    let changed = false;
    for (const [id, e] of flightEnd) {
      if (e <= now) {
        flightEnd.delete(id);
        changed = true;
      }
    }
    if (changed) publish();
    scheduleSweep();
  }
  function markFlying(ids: Iterable<number>, delay = 0): void {
    const end = performance.now() + delay + FLIGHT_MS + 60;
    for (const id of ids) flightEnd.set(id, end);
    publish();
    scheduleSweep();
  }

  $effect.pre(() => {
    const list = cards;
    const g = `${String(geoKey)}|${cw}|${ch}`;
    untrack(() => {
      const geoChanged = lastGeo !== '' && g !== lastGeo;
      lastGeo = g;
      if (geoChanged) {
        // a resize or a turn of the phone: everything jumps to its new place, nothing glides
        instant = true;
        cancelAnimationFrame(instantFrame);
        instantFrame = requestAnimationFrame(() => {
          instantFrame = requestAnimationFrame(() => (instant = false));
        });
        flightEnd.clear();
        publish();
      }
      const now = performance.now();
      let moved = false;
      for (const c of list) {
        const p = lastPos.get(c.id);
        if (p && !geoChanged && (p.x !== c.x || p.y !== c.y)) {
          flightEnd.set(c.id, now + (c.delay ?? 0) + FLIGHT_MS + 60);
          moved = true;
        }
        if (p) {
          p.x = c.x;
          p.y = c.y;
        } else lastPos.set(c.id, { x: c.x, y: c.y });
      }
      if (lastPos.size > list.length) {
        const live = new Set(list.map((c) => c.id));
        for (const id of lastPos.keys()) if (!live.has(id)) lastPos.delete(id);
      }
      if (moved) {
        publish();
        scheduleSweep();
      }
    });
  });

  // ---- pointer: tap and drag ----------------------------------------------------------------------------------
  interface Press {
    pid: number;
    x0: number;
    y0: number;
    type: string;
    id: number | null;
    slot: string | null;
    ids: number[] | null;
    moved: boolean;
    dragging: boolean;
    baseX: number;
    baseY: number;
    zones: DropZone[];
  }
  let press: Press | null = null;
  let dragIds = $state.raw<Set<number> | null>(null);
  let dragDx = $state(0);
  let dragDy = $state(0);
  let hover = $state.raw<DropZone | null>(null);
  let celebrating = $state(false);

  function inputOff(): boolean {
    return locked || celebrating;
  }

  function down(e: PointerEvent): void {
    if (inputOff() || press || !e.isPrimary || !root) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as Element).closest('button, [data-noinput]')) return; // the game's own controls over the table
    // What was pressed is decided from where the cards ARE (the declared positions), not from the DOM under the finger:
    // a card still flying away from a pile must not swallow the next tap on that pile (drawing from the stock fast).
    const tr = root.getBoundingClientRect();
    const px = e.clientX - tr.left;
    const py = e.clientY - tr.top;
    let hit: CardView | null = null;
    for (const c of cards) {
      if (px < c.x || px >= c.x + cw || py < c.y || py >= c.y + ch) continue;
      if (!hit || c.z > hit.z || (c.z === hit.z && c.idx > hit.idx)) hit = c;
    }
    const slot = hit ? undefined : slots.find((s) => px >= s.x && px < s.x + cw && py >= s.y && py < s.y + ch);
    if (!hit && !slot) return;
    unlockSound(); // the first gesture is what lets the browser start audio
    const id = hit ? hit.id : null;
    const got = id !== null ? grab(id) : null;
    press = {
      pid: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      type: e.pointerType,
      id,
      slot: slot ? slot.key : null,
      ids: got && got.length ? got : null,
      moved: false,
      dragging: false,
      baseX: 0,
      baseY: 0,
      zones: [],
    };
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      /* the pointer is already gone */
    }
  }

  function startDrag(p: Press, e: PointerEvent): void {
    const ids = p.ids!;
    const first = byId.get(ids[0]!);
    const el = els.get(ids[0]!);
    if (!first || !el || !root) {
      p.moved = true;
      return;
    }
    // Keep the exact grab offset even when the card is mid-flight: measure where it IS, not where it is going.
    const tr = root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    p.baseX = r.left - tr.left - first.x;
    p.baseY = r.top - tr.top - first.y;
    p.zones = drops(ids);
    p.dragging = true;
    for (const id of ids) flightEnd.delete(id);
    publish();
    dragIds = new Set(ids);
    dragDx = p.baseX + (e.clientX - p.x0);
    dragDy = p.baseY + (e.clientY - p.y0);
    hover = null;
    onlift?.(ids);
    updateHover(p);
  }

  function updateHover(p: Press): void {
    const first = byId.get(p.ids![0]!);
    if (!first) return;
    const z = pickZone(p.zones, { x: first.x + dragDx, y: first.y + dragDy, w: cw, h: ch });
    if (z?.key !== hover?.key) hover = z;
  }

  function move(e: PointerEvent): void {
    const p = press;
    if (!p || p.pid !== e.pointerId) return;
    if (p.dragging) {
      dragDx = p.baseX + (e.clientX - p.x0);
      dragDy = p.baseY + (e.clientY - p.y0);
      updateHover(p);
      return;
    }
    if (p.moved) return;
    // No long-press step and no dead time: past the threshold it is a drag, however long the finger rested first.
    if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < dragThreshold(p.type)) return;
    if (p.ids) startDrag(p, e);
    else p.moved = true;
  }

  function release(e: PointerEvent): void {
    try {
      root?.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  }

  function up(e: PointerEvent): void {
    const p = press;
    if (!p || p.pid !== e.pointerId) return;
    press = null;
    release(e);
    if (p.dragging) {
      const ids = p.ids!;
      const z = hover;
      markFlying(ids); // whether it lands or goes home, it flies above the resting cards
      dragIds = null;
      hover = null;
      dragDx = dragDy = 0;
      if (z && !inputOff()) ondrop?.(ids, z.key);
      return;
    }
    if (p.moved || inputOff()) return;
    if (p.id !== null) ontap?.(p.id);
    else if (p.slot !== null) onslot?.(p.slot);
  }

  function cancelDrag(): void {
    if (!dragIds) return;
    markFlying(dragIds);
    dragIds = null;
    hover = null;
    dragDx = dragDy = 0;
  }

  function cancel(e: PointerEvent): void {
    const p = press;
    if (!p || p.pid !== e.pointerId) return;
    press = null;
    release(e);
    cancelDrag();
  }

  // a scripted sequence began, or a card vanished from under the finger: let go
  $effect(() => {
    if (locked && dragIds) {
      press = null;
      cancelDrag();
    }
  });
  $effect(() => {
    const ids = dragIds;
    if (ids && !untrack(() => [...ids].every((id) => byId.has(id)))) {
      press = null;
      cancelDrag();
    }
  });

  // ---- effects: shake, celebrate ------------------------------------------------------------------------------
  const reduced = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  export function shake(ids: number[]): void {
    if (reduced()) return;
    const amp = Math.max(3, cw * 0.08);
    for (const id of ids) {
      const el = els.get(id)?.querySelector<HTMLElement>('.shk');
      el?.animate(
        [
          { transform: 'translateX(0)' },
          { transform: `translateX(${-amp}px)`, offset: 0.18 },
          { transform: `translateX(${amp}px)`, offset: 0.4 },
          { transform: `translateX(${-amp * 0.6}px)`, offset: 0.62 },
          { transform: `translateX(${amp * 0.35}px)`, offset: 0.82 },
          { transform: 'translateX(0)' },
        ],
        { duration: 320, easing: 'ease-out' },
      );
    }
  }

  let celebOrder = $state.raw<Map<number, number> | null>(null);
  let celebAnims: Animation[] = [];
  let celebTimer: ReturnType<typeof setTimeout> | undefined;

  function endCelebration(): void {
    clearTimeout(celebTimer);
    for (const a of celebAnims) a.cancel();
    celebAnims = [];
    if (celebOrder) {
      // the cards are back on their piles: fade them in rather than popping
      for (const id of celebOrder.keys()) els.get(id)?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    }
    celebOrder = null;
    celebrating = false;
  }

  export function celebrate(startDelay = 0): number {
    if (celebrating || reduced() || !root) return 0;
    const list = untrack(() => ordered);
    // kings first, then queens ...; within a rank by pile then id: the same order every time
    const seq = [...list].sort((a, b) => b.rank - a.rank || (a.pile < b.pile ? -1 : a.pile > b.pile ? 1 : 0) || a.id - b.id);
    const W = root.clientWidth;
    const H = root.clientHeight;
    celebrating = true;
    cancelDrag();
    press = null;
    const order = new Map<number, number>();
    seq.forEach((c, i) => order.set(c.id, i));
    celebOrder = order;
    const n = seq.length;
    seq.forEach((c, i) => {
      const el = els.get(c.id);
      if (!el) return;
      const frames = fallFrames({ x0: c.x, y0: c.y, cw, ch, W, H, seed: c.id });
      const a = el.animate(
        frames.map((f) => ({ offset: f.offset, transform: `translate3d(${f.x.toFixed(1)}px, ${f.y.toFixed(1)}px, 0) rotate(${f.rot.toFixed(1)}deg)` })),
        { duration: FALL_MS, delay: startDelay + (n > 1 ? (i * LAUNCH_MS) / (n - 1) : 0), easing: 'linear', fill: 'forwards' },
      );
      celebAnims.push(a);
    });
    celebTimer = setTimeout(endCelebration, startDelay + CELEBRATE_MS + 120);
    return startDelay + CELEBRATE_MS;
  }

  onDestroy(() => {
    clearTimeout(sweepTimer);
    clearTimeout(celebTimer);
    cancelAnimationFrame(instantFrame);
    for (const a of celebAnims) a.cancel();
    celebAnims = [];
  });

  // ---- view helpers -------------------------------------------------------------------------------------------
  const zOf = (c: CardView, lifted: boolean, fly: boolean): number => {
    const co = celebOrder;
    if (co) return 2000 + (co.get(c.id) ?? 0);
    return lifted ? LIFT_Z + c.z : fly ? FLY_Z + c.z : c.z;
  };
</script>

<!-- keyboard play stays the game's job (a window listener there); the table itself is a pointer surface -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={root}
  bind:clientWidth={width}
  bind:clientHeight={height}
  class="table play-surface"
  class:instant
  class:dragging={!!dragIds}
  class:celebrating
  data-deck={settings.deck}
  data-testid={testid}
  role="application"
  aria-label={label}
  style:--cw="{cw}px"
  style:--ch="{ch}px"
  style:--r="{(cw * 0.08).toFixed(2)}px"
  style:--edge="{Math.max(1.5, cw * 0.03).toFixed(2)}px"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={cancel}
  oncontextmenu={(e) => e.preventDefault()}
  ondragstart={(e) => e.preventDefault()}
>
  <CardSprite />

  {#each slots as s (s.key)}
    <div
      class="slot {s.kind}"
      class:warn={s.warn}
      class:hl-src={s.hl === 'src'}
      class:hl-dst={s.hl === 'dst'}
      class:hl-cursor={s.hl === 'cursor'}
      style:transform="translate3d({s.x}px, {s.y}px, 0)"
      data-slot={s.key}
      data-testid="slot-{s.key}"
    >
      {#if s.kind === 'stock'}
        <svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><use href="#arc-recycle" /></svg>
      {:else if s.kind === 'foundation' && s.suit !== undefined && !s.label}
        <svg class="mark suit" viewBox="0 0 24 24" aria-hidden="true"><use href="#arc-su-{s.suit}" /></svg>
      {/if}
      {#if s.label && s.kind !== 'stock'}<span class="text">{s.label}</span>{/if}
    </div>
    {#if s.kind === 'stock' && s.label}
      <div class="badge" data-testid="badge-{s.key}" style:transform="translate3d({s.x}px, {s.y}px, 0)" aria-hidden="true"><span>{s.label}</span></div>
    {/if}
  {/each}

  {#if hover && dragIds}
    <div class="landing" style:transform="translate3d({hover.lx}px, {hover.ly}px, 0)"></div>
  {/if}

  {#each ordered as c (c.id)}
    {@const lifted = !!dragIds && dragIds.has(c.id)}
    {@const fly = flying.has(c.id)}
    {@const d = lifted ? 0 : (c.delay ?? 0)}
    <div
      class="card"
      class:up={c.up}
      class:lifted
      class:covered={c.covered}
      class:moving={lifted || fly}
      use:reg={c.id}
      style:transform="translate3d({c.x + (lifted ? dragDx : 0)}px, {c.y + (lifted ? dragDy : 0)}px, 0)"
      style:z-index={zOf(c, lifted, fly)}
      style:transition-delay="{d}ms"
      data-testid="card-{c.id}"
      data-id={c.id}
      data-pile={c.pile}
      data-idx={c.idx}
      data-up={c.up ? '1' : '0'}
      data-card={c.up ? `${c.rank}-${c.suit}` : undefined}
      role="img"
      aria-label={c.up ? cardName(c.rank, c.suit) : 'Face-down card'}
    >
      <div class="lift">
        <div class="sh"></div>
        <div class="shk">
          <div class="flip" style:transition-delay="{d}ms">
            <div class="face front"><CardFace rank={c.rank} suit={c.suit} {cw} /></div>
            <div class="face back"><div class="weave"></div></div>
          </div>
        </div>
        {#if c.hl}<span class="hl hl-{c.hl}"></span>{/if}
      </div>
    </div>
  {/each}

  {@render children?.()}
</div>

<style>
  /* ---- the felt ---- */
  .table {
    --felt-a: #2b8c82;
    --felt-b: #1c6b64;
    --felt-c: #0f4743;
    --rim: rgb(255 255 255 / 0.3);
    --fly: 200ms;
    --flip: 180ms;
    --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
    --paper: #fcfbf6;
    --arc-suit-0: #1a1e22;
    --arc-suit-1: #c4262c;
    --arc-suit-2: #1a1e22;
    --arc-suit-3: #c4262c;
    /* fills its positioned parent; the game measures it with bind:width / bind:height */
    position: absolute;
    inset: 0;
    overflow: hidden;
    isolation: isolate;
    background: radial-gradient(ellipse 85% 75% at 50% 32%, var(--felt-a) 0%, var(--felt-b) 52%, var(--felt-c) 100%);
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: none;
    -webkit-tap-highlight-color: transparent;
    cursor: default;
    /* the vignette is the table's own inset shadow: it paints under the cards, never over them */
    box-shadow: inset 0 0 90px rgb(0 0 0 / 0.28);
  }
  .table[data-deck='four'] {
    --arc-suit-2: #187a40;
    --arc-suit-3: #1d5ec2;
  }
  :global(:root[data-theme='dark']) .table {
    --felt-a: #1d5d57;
    --felt-b: #134642;
    --felt-c: #0a2a28;
    --paper: #f0eee6;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .table {
      --felt-a: #1d5d57;
      --felt-b: #134642;
      --felt-c: #0a2a28;
      --paper: #f0eee6;
    }
  }
  .table.dragging {
    cursor: grabbing;
  }

  /* ---- places ---- */
  .slot {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    border: var(--edge) solid var(--rim);
    border-radius: var(--r);
    background: rgb(255 255 255 / 0.04);
    display: grid;
    place-items: center;
    color: rgb(255 255 255 / 0.4);
    z-index: 0;
  }
  .slot.stock {
    cursor: pointer;
  }
  .slot .mark {
    width: 44%;
    height: 44%;
    opacity: 0.8;
  }
  .slot .mark.suit {
    opacity: 0.45;
  }
  .slot .text {
    font-family: Georgia, 'Times New Roman', serif;
    font-weight: 700;
    font-size: calc(var(--cw) * 0.5);
    line-height: 1;
  }
  .slot.warn {
    border-color: #ff9d8f;
    background: rgb(255 120 100 / 0.14);
  }
  .badge {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    z-index: 905;
    pointer-events: none;
    display: flex;
    align-items: flex-end;
    justify-content: flex-end;
    padding: calc(var(--cw) * 0.06);
  }
  .badge span {
    min-width: 1.7em;
    padding: 0 0.45em;
    border-radius: 999px;
    background: rgb(0 0 0 / 0.58);
    color: #fff;
    font-size: calc(var(--cw) * 0.26);
    font-weight: 700;
    line-height: 1.65;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  .landing {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    z-index: 900;
    pointer-events: none;
    border-radius: var(--r);
    border: var(--edge) solid rgb(255 255 255 / 0.8);
    background: rgb(255 255 255 / 0.16);
  }

  /* ---- cards ---- */
  .card {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    cursor: pointer;
    /* only transform ever animates: the position */
    transition: transform var(--fly) var(--ease);
  }
  .card.moving {
    will-change: transform;
  }
  .card.lifted {
    transition: none;
  }
  .table.instant .card,
  .table.instant .flip {
    transition: none;
  }
  .lift {
    position: absolute;
    inset: 0;
    transform-origin: 50% 55%;
    transition: transform 130ms ease-out;
  }
  .card.lifted .lift {
    transform: scale(1.05);
  }
  .sh {
    position: absolute;
    inset: 0;
    border-radius: var(--r);
    box-shadow:
      0 12px 20px rgb(0 0 0 / 0.38),
      0 3px 6px rgb(0 0 0 / 0.3);
    opacity: 0;
    transition: opacity 130ms ease-out;
  }
  .card.lifted .sh {
    opacity: 1;
  }
  .shk {
    position: absolute;
    inset: 0;
  }
  .flip {
    position: absolute;
    inset: 0;
    transform-style: preserve-3d;
    transform: perspective(800px) rotateY(0deg);
    transition: transform var(--flip) ease-in-out;
  }
  .card:not(.up) .flip {
    transform: perspective(800px) rotateY(180deg);
  }
  .face {
    position: absolute;
    inset: 0;
    border-radius: var(--r);
    overflow: hidden;
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
    /* a thin edge and a soft shadow; box-shadow, never filter */
    box-shadow:
      0 0 0 0.6px rgb(0 0 0 / 0.38),
      0 1px 2px rgb(0 0 0 / 0.32);
  }
  .card.covered .face {
    box-shadow: none;
  }
  .front {
    background: var(--paper);
  }
  .back {
    transform: rotateY(180deg);
    background: #1d5f8f;
    border: calc(var(--cw) * 0.045) solid var(--paper);
  }
  .weave {
    position: absolute;
    inset: 0;
    border-radius: calc(var(--r) * 0.6);
    border: 1px solid rgb(255 255 255 / 0.55);
    background:
      repeating-linear-gradient(45deg, rgb(255 255 255 / 0.17) 0 1px, transparent 1px calc(var(--cw) * 0.1)),
      repeating-linear-gradient(-45deg, rgb(255 255 255 / 0.17) 0 1px, transparent 1px calc(var(--cw) * 0.1)),
      radial-gradient(circle at 50% 50%, rgb(255 255 255 / 0.22) 0 14%, transparent 15%), #2a74ad;
  }
  .hl {
    position: absolute;
    inset: -3px;
    border-radius: calc(var(--r) + 2px);
    pointer-events: none;
    animation: pulse 1s ease-in-out infinite;
  }
  .hl-src {
    box-shadow:
      0 0 0 3px #ffd75e,
      0 0 14px 3px rgb(255 215 94 / 0.7);
  }
  .hl-dst {
    box-shadow:
      0 0 0 3px #8fe6ff,
      0 0 14px 3px rgb(143 230 255 / 0.7);
  }
  .hl-cursor {
    box-shadow: 0 0 0 3px #fff;
    animation: none;
  }
  .slot.hl-src {
    box-shadow:
      0 0 0 3px #ffd75e,
      0 0 14px 3px rgb(255 215 94 / 0.7);
    animation: pulse 1s ease-in-out infinite;
  }
  .slot.hl-dst {
    box-shadow:
      0 0 0 3px #8fe6ff,
      0 0 14px 3px rgb(143 230 255 / 0.7);
    animation: pulse 1s ease-in-out infinite;
  }
  .slot.hl-cursor {
    box-shadow: 0 0 0 3px #fff;
  }
  @keyframes pulse {
    50% {
      opacity: 0.5;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .card,
    .flip,
    .lift,
    .sh {
      transition-duration: 0.01ms !important;
      transition-delay: 0s !important;
    }
    .hl,
    .slot.hl-src,
    .slot.hl-dst {
      animation: none;
    }
  }
</style>
