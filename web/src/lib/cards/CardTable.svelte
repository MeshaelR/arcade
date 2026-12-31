<!--
  CardTable: the shared card table of the solitaire games.

  The game says WHERE every card is (a declarative list); the table makes everything move. Each card is ONE persistent
  DOM element keyed by its id, placed with transform: translate, and a CSS transition glides it whenever its position
  changes: a move, an undo, a deal, an auto-move, a state adopted from another device. Dragging moves the real cards.

  PROPS
    cards      CardView[]   { id, rank 0..12, suit 0 spades 1 hearts 2 clubs 3 diamonds, up, x, y, z (0..999), pile, idx,
                              delay? (ms before this card's next move starts: a staggered deal; ONE-SHOT, see types.ts),
                              dur? (ms this card's next glide takes), hl? 'src'|'dst'|'cursor'|'bad',
                              dim? (a veil on the face and the default cursor: cannot be picked up),
                              covered? (under another card of a stacked pile: no shadow, and hidden from screen readers, so a
                              pile reads as its top card), still? (does nothing when pressed: the default cursor) }
                            ids are stable integers; the table orders its DOM by id and never re-orders it.
    slots      SlotView[]   { key, x, y, kind 'empty'|'foundation'|'stock', suit?, label?, badge?, recycle?, hl?, warn? }:
                            outlined places, tappable (onslot). stock draws a recycle arrow unless recycle === false; any
                            slot floats `badge` over itself (a stock's `label` is a badge too).
    cw, ch     card size in px (ch = cw * 1.4: see CARD_RATIO in geometry.ts)
    geoKey     any value that changes when the geometry changes (resize, rotate): that update does NOT animate. A changed
               cw or ch counts too. The first render never animates either.
    locked     ignore all input (finished game, a scripted sequence running)
    grab(id)   ids that lift together when this card is pressed, bottom to top, or null when it cannot be picked up
    drops(ids) DropZone[] { key, x, y, w, h, lx, ly }: the legal destinations for those ids. The rect is the generous hit
               area; lx/ly is where the first lifted card would land (an outline shows there while it is the pick).
    ondrop(ids, key)  released over a legal zone (chosen by pickZone: the largest overlap of the first lifted card, which
               must also beat the card's own resting place and cover about 30% of it). Update your state in this call: the
               cards glide from where they were let go to their resting place. Anywhere else they glide home, silently.
    ontap(id) / onslot(key)  a press and release without a drag, called on release. FORGIVING: a press on something that
               cannot be lifted (stock, face-down card, empty place) is a tap however far the finger travels while it is
               released within a few px of the pressed target; a lifted card whose whole gesture stayed within 14 px of its
               start and under 350 ms is a tap too (ontap, not ondrop). The card lifts at 10 px (touch) / 4 px (mouse).
    onlift(ids) a drag began (haptics).
    bind:width / bind:height  the size of the table's SAFE area in px (the game lays out from it): the felt itself runs to every
               edge of the screen, and the cards, places and the game's own children sit inside the frame the left and right
               safe-area insets leave (--sal, --sar), so on a phone on its side no card goes under the notch.
    bind:inset  the bottom safe-area inset in px (--sab), for a game whose table reaches the bottom of the screen. testid, label.
  METHODS (bind:this)
    shake(ids)         a short horizontal shake of those cards
    settled()          Promise<void>: resolves when no glide or flip is pending (immediately under prefers-reduced-motion). It
                       awaits Svelte's tick first, so call it right after update(): it sees the move just made.
    celebrate(delay?)  the win: waits for every flight to settle, then cards (all but those a game marks `stays`: the kings on the
                       foundations, so the result opens over a finished table) leave their piles one by one (top card first),
                       fall, bounce and leave sideways; CELEBRATE_MS in all (about 2.4 s) after `delay`. Returns the
                       milliseconds that will take (not counting the wait for the last flight; 0 when skipped for
                       prefers-reduced-motion). Survives a resize or a turn of the phone meanwhile. Input is ignored; the
                       cards are back on their piles afterwards.
  A DEAL-IN: render the cards at the stock first, and in a later frame (two rAFs or a short timeout) render them in their
  places with `delay` staggered: the elements exist, then they move.

  TEST HOOKS: card-<id> with data-id data-pile data-idx data-up ("1"/"0") and data-card="<rank>-<suit>" only when face up;
  slot-<key>; the table has data-testid={testid} (default "card-table").
-->
<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import { settings } from '../settings.svelte';
  import CardFace from './CardFace.svelte';
  import CardSprite from './CardSprite.svelte';
  import { CELEBRATE_MS, FALL_MS, LAUNCH_MS, fallFrames } from './celebrate';
  import { DROP_MIN_FRAC, FLIGHT_MS, FLIP_MS, cardName, dragThreshold, insideWithSlop, isTapGesture, pickZone } from './geometry';
  import type { CardView, DropZone, Rect, SlotView } from './types';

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
    /** `at`: where the pointer was released (client px), so a game can tell a second tap in the same place from a tap elsewhere. */
    ontap?: (id: number, at?: { x: number; y: number }) => void;
    onslot?: (key: string) => void;
    onlift?: (ids: number[]) => void;
    testid?: string;
    label?: string;
    width?: number;
    height?: number;
    inset?: number;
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
    inset = $bindable(0),
    children,
  }: Props = $props();

  const LIFT_Z = 5000;
  const FLY_Z = 1000;
  const CELEB_Z = 2000;
  /** A flight is "over" this long after its nominal end (a frame or two of slack). */
  const SLACK = 60;

  let root = $state<HTMLDivElement>();
  /** The safe area of the felt: the coordinates of cards, places and drops are measured from its corner. */
  let frame = $state<HTMLDivElement>();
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
  /** Cards whose faces are turning: both faces and the 3D flip exist only while it lasts (a resting card draws one flat face). */
  let flipping = $state.raw<Set<number>>(new Set());
  /** The delay and duration of the move a card is making NOW. One-shot: gone as soon as the move is over. */
  let armed = $state.raw<Map<number, { d: number; dur: number }>>(new Map());
  /** A card waiting for its delay keeps the z it had; it flies above everything only when its own turn comes. */
  let held = $state.raw<Map<number, number>>(new Map());
  let instant = $state(false);
  const flightEnd = new Map<number, number>();
  const flipEnd = new Map<number, number>();
  const armedNow = new Map<number, { d: number; dur: number }>();
  const holdUntil = new Map<number, number>();
  const holdZ = new Map<number, number>();
  const lastCard = new Map<number, { x: number; y: number; up: boolean; z: number }>();
  /** Cards that have ever been face up: only they draw a front face (a face-down card is one flat back). */
  const seenUp = new Set<number>();
  /** Cards just let go of a drag: whatever delay the game still sends, they do not wait. */
  const released = new Set<number>();
  let flipQueue: { id: number; to: boolean; d: number }[] = [];
  let waiters: (() => void)[] = [];
  let lastGeo = '';
  let sweepTimer: ReturnType<typeof setTimeout> | undefined;
  let instantFrame = 0;

  function publish(): void {
    flying = new Set(flightEnd.keys());
    flipping = new Set(flipEnd.keys());
    armed = new Map(armedNow);
    held = new Map(holdZ);
  }
  function wake(): void {
    if (flightEnd.size || flipEnd.size) return;
    const w = waiters;
    waiters = [];
    for (const r of w) r();
  }
  function scheduleSweep(): void {
    clearTimeout(sweepTimer);
    let min = Infinity;
    for (const e of flightEnd.values()) min = Math.min(min, e);
    for (const e of flipEnd.values()) min = Math.min(min, e);
    for (const e of holdUntil.values()) min = Math.min(min, e);
    if (min === Infinity) return;
    sweepTimer = setTimeout(sweep, Math.max(16, min - performance.now()));
  }
  function sweep(): void {
    const now = performance.now();
    let changed = false;
    const done = (m: Map<number, number>): number[] => {
      const out: number[] = [];
      for (const [id, e] of m) if (e <= now) out.push(id);
      for (const id of out) m.delete(id);
      return out;
    };
    const f = done(flightEnd);
    const g = done(flipEnd);
    for (const id of done(holdUntil)) {
      holdZ.delete(id);
      changed = true;
    }
    for (const id of [...f, ...g]) {
      changed = true;
      if (!flightEnd.has(id) && !flipEnd.has(id)) armedNow.delete(id); // the move is over: nothing stays on a resting card
    }
    if (changed) publish();
    wake();
    scheduleSweep();
  }
  /** A card that leaves a drag (or a cancelled one) flies home above the resting cards, never waiting. */
  function markFlying(ids: Iterable<number>): void {
    const end = performance.now() + FLIGHT_MS + SLACK;
    for (const id of ids) {
      flightEnd.set(id, end);
      armedNow.delete(id);
      holdUntil.delete(id);
      holdZ.delete(id);
    }
    publish();
    scheduleSweep();
  }

  $effect.pre(() => {
    const list = cards;
    const g = `${String(geoKey)}|${cw}|${ch}`;
    untrack(() => {
      // the first geometry (cards that did not exist yet) needs no jump, and must not hold the transitions of a deal-in off
      const geoChanged = lastGeo !== '' && g !== lastGeo && lastCard.size > 0;
      lastGeo = g;
      let any = false;
      if (geoChanged) {
        // a resize or a turn of the phone: everything jumps to its new place, nothing glides
        instant = true;
        cancelAnimationFrame(instantFrame);
        instantFrame = requestAnimationFrame(() => {
          instantFrame = requestAnimationFrame(() => (instant = false));
        });
        flightEnd.clear();
        flipEnd.clear();
        armedNow.clear();
        holdUntil.clear();
        holdZ.clear();
        flipQueue = [];
        if (celebAnims.size) rebuildShow(list);
        any = true;
      }
      const now = performance.now();
      for (const c of list) {
        if (c.up) seenUp.add(c.id);
        const p = lastCard.get(c.id);
        if (!p) {
          lastCard.set(c.id, { x: c.x, y: c.y, up: c.up, z: c.z });
          continue;
        }
        if (!geoChanged) {
          const moved = p.x !== c.x || p.y !== c.y;
          const flipped = p.up !== c.up;
          if (moved || flipped) {
            // the delay and duration belong to THIS change only
            const d = released.has(c.id) ? 0 : Math.max(0, c.delay ?? 0);
            const dur = c.dur && c.dur > 0 ? c.dur : FLIGHT_MS;
            armedNow.set(c.id, { d, dur });
            if (moved) {
              flightEnd.set(c.id, now + d + dur + SLACK);
              if (d > 0) {
                holdZ.set(c.id, p.z);
                holdUntil.set(c.id, now + d);
              } else {
                holdZ.delete(c.id);
                holdUntil.delete(c.id);
              }
            }
            if (flipped) {
              flipEnd.set(c.id, now + d + FLIP_MS + SLACK);
              flipQueue.push({ id: c.id, to: c.up, d });
            }
            any = true;
          }
        }
        p.x = c.x;
        p.y = c.y;
        p.up = c.up;
        p.z = c.z;
      }
      if (lastCard.size > list.length) {
        const live = new Set(list.map((c) => c.id));
        for (const id of lastCard.keys()) if (!live.has(id)) lastCard.delete(id);
      }
      if (any) {
        publish();
        scheduleSweep();
        wake();
      }
    });
  });

  // the 3D turn of a card is a Web Animation started right after the DOM shows the new face (the resting card has no 3D at all)
  $effect(() => {
    void cards;
    untrack(() => {
      const todo = flipQueue;
      if (!todo.length) return;
      flipQueue = [];
      if (reduced()) return;
      for (const f of todo) {
        const fe = els.get(f.id)?.querySelector<HTMLElement>('.flip');
        if (!fe) continue;
        for (const a of fe.getAnimations()) a.cancel();
        const turn = (deg: number): string => `perspective(800px) rotateY(${deg}deg)`;
        fe.animate([{ transform: turn(f.to ? 180 : 0) }, { transform: turn(f.to ? 0 : 180) }], { duration: FLIP_MS, delay: f.d, easing: 'ease-in-out', fill: 'backwards' });
      }
    });
  });

  /** Resolves when no glide or flip is pending. Awaits Svelte's tick first, so it sees a move made just before. */
  export async function settled(): Promise<void> {
    await tick();
    if (reduced() || (flightEnd.size === 0 && flipEnd.size === 0)) return;
    await new Promise<void>((res) => waiters.push(res));
  }

  // ---- pointer: tap and drag ----------------------------------------------------------------------------------
  interface Press {
    pid: number;
    x0: number;
    y0: number;
    t0: number;
    type: string;
    id: number | null;
    slot: string | null;
    ids: number[] | null;
    /** What was pressed (table px): a tap on something that cannot be lifted must end on it. */
    target: Rect;
    /** The farthest the pointer got from where it went down. */
    maxDist: number;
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
    if (inputOff() || !root || !frame) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as Element).closest('button, [data-noinput]')) return; // the game's own controls over the table
    if (press) {
      // Every finger counts, not just the first one on the glass (a thumb resting on the felt, the header or the buttons
      // makes the next touch non-primary): one press at a time, and a second finger is ignored while the first is held.
      // A press whose pointer is no longer ours to release lost its pointerup: that one is stale, drop it and carry on.
      let held = false;
      if (press.pid !== e.pointerId) {
        try {
          held = root.hasPointerCapture(press.pid);
        } catch {
          held = false;
        }
      }
      if (held) return;
      press = null;
      cancelDrag();
    }
    // What was pressed is decided from where the cards ARE (the declared positions), not from the DOM under the finger:
    // a card still flying away from a pile must not swallow the next tap on that pile (drawing from the stock fast).
    const tr = frame.getBoundingClientRect();
    const px = e.clientX - tr.left;
    const py = e.clientY - tr.top;
    let hit: CardView | null = null;
    for (const c of cards) {
      if (px < c.x || px >= c.x + cw || py < c.y || py >= c.y + ch) continue;
      if (!hit || c.z > hit.z || (c.z === hit.z && c.idx > hit.idx)) hit = c;
    }
    const slot = hit ? undefined : slots.find((s) => px >= s.x && px < s.x + cw && py >= s.y && py < s.y + ch);
    if (!hit && !slot) return;
    const id = hit ? hit.id : null;
    const got = id !== null ? grab(id) : null;
    press = {
      pid: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      t0: performance.now(),
      type: e.pointerType,
      id,
      slot: slot ? slot.key : null,
      ids: got && got.length ? got : null,
      target: hit ? { x: hit.x, y: hit.y, w: cw, h: ch } : { x: slot!.x, y: slot!.y, w: cw, h: ch },
      maxDist: 0,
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
    if (!first || !el || !frame) {
      p.ids = null; // cannot be lifted after all: it stays a tap
      return;
    }
    // Keep the exact grab offset even when the card is mid-flight: measure where it IS, not where it is going.
    const tr = frame.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    p.baseX = r.left - tr.left - first.x;
    p.baseY = r.top - tr.top - first.y;
    p.zones = drops(ids);
    p.dragging = true;
    for (const id of ids) {
      flightEnd.delete(id);
      armedNow.delete(id);
      holdUntil.delete(id);
      holdZ.delete(id);
    }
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
    const z = pickZone(p.zones, { x: first.x + dragDx, y: first.y + dragDy, w: cw, h: ch }, DROP_MIN_FRAC, { x: first.x, y: first.y, w: cw, h: ch });
    if (z?.key !== hover?.key) hover = z;
  }

  function move(e: PointerEvent): void {
    const p = press;
    if (!p || p.pid !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - p.x0, e.clientY - p.y0);
    if (dist > p.maxDist) p.maxDist = dist;
    if (p.dragging) {
      dragDx = p.baseX + (e.clientX - p.x0);
      dragDy = p.baseY + (e.clientY - p.y0);
      updateHover(p);
      return;
    }
    // Only something that can be lifted ever becomes a drag. No long-press step and no dead time: past the threshold the
    // card follows the finger at once, and the release decides whether the whole gesture was really a tap.
    if (p.ids && dist >= dragThreshold(p.type)) startDrag(p, e);
  }

  function release(e: PointerEvent): void {
    try {
      root?.releasePointerCapture(e.pointerId);
    } catch {
      /* already released */
    }
  }

  /** The lifted cards are let go (dropped, tapped or cancelled): they fly home above the resting cards, never waiting. */
  function endDrag(): number[] {
    const ids = dragIds ? [...dragIds] : [];
    for (const id of ids) released.add(id);
    setTimeout(() => {
      for (const id of ids) released.delete(id);
    }, 0);
    markFlying(ids);
    dragIds = null;
    hover = null;
    dragDx = dragDy = 0;
    return ids;
  }

  function up(e: PointerEvent): void {
    const p = press;
    if (!p || p.pid !== e.pointerId) return;
    press = null;
    release(e);
    if (p.dragging) {
      const z = hover;
      const tap = isTapGesture(p.maxDist, performance.now() - p.t0);
      const ids = endDrag();
      if (inputOff()) return;
      if (tap) {
        // a short, quick gesture is a tap that happened to lift the card: it goes home and the tap is played
        if (p.id !== null) ontap?.(p.id, { x: e.clientX, y: e.clientY });
        return;
      }
      if (z) ondrop?.(ids, z.key);
      return;
    }
    if (inputOff()) return;
    if (!p.ids && frame) {
      // nothing to lift: it is a tap however far the finger travelled, as long as it ends on what was pressed
      const tr = frame.getBoundingClientRect();
      if (!insideWithSlop(e.clientX - tr.left, e.clientY - tr.top, p.target)) return;
    }
    if (p.id !== null) ontap?.(p.id, { x: e.clientX, y: e.clientY });
    else if (p.slot !== null) onslot?.(p.slot);
  }

  function cancelDrag(): void {
    if (!dragIds) return;
    endDrag();
  }

  function cancel(e: PointerEvent): void {
    const p = press;
    if (!p || p.pid !== e.pointerId) return;
    press = null;
    release(e);
    cancelDrag();
  }

  /** The browser took the pointer away without a pointerup (it comes after a normal pointerup too, when press is already null). */
  function lost(e: PointerEvent): void {
    const p = press;
    if (!p || p.pid !== e.pointerId) return;
    press = null;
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
  const celebAnims = new Map<number, Animation>();
  let celebTimer: ReturnType<typeof setTimeout> | undefined;
  let celebToken = 0;
  let celebDelay = 0;

  function endCelebration(): void {
    clearTimeout(celebTimer);
    celebToken++;
    for (const a of celebAnims.values()) a.cancel();
    celebAnims.clear();
    if (celebOrder) {
      // the cards are back on their piles: fade them in rather than popping
      for (const id of celebOrder.keys()) els.get(id)?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease-out' });
    }
    celebOrder = null;
    celebrating = false;
  }

  /** One card's fall from where the table declares it, on the table as it is NOW. */
  function fallOf(c: CardView, i: number, n: number, startDelay: number): Animation | null {
    const el = els.get(c.id);
    if (!el || !frame) return null;
    const frames = fallFrames({ x0: c.x, y0: c.y, cw, ch, W: frame.clientWidth, H: frame.clientHeight, seed: c.id });
    return el.animate(
      frames.map((f) => ({ offset: f.offset, transform: `translate3d(${f.x.toFixed(1)}px, ${f.y.toFixed(1)}px, 0) rotate(${f.rot.toFixed(1)}deg)` })),
      { duration: FALL_MS, delay: startDelay + (n > 1 ? (i * LAUNCH_MS) / (n - 1) : 0), easing: 'linear', fill: 'forwards' },
    );
  }

  /** The table changed size while the cards were falling: rebuild every fall on the new geometry, at the same moment of the show. */
  function rebuildShow(list: CardView[]): void {
    const order = celebOrder;
    if (!order) return;
    const n = order.size;
    const rebuilt = new Map<number, Animation>();
    for (const c of list) {
      const i = order.get(c.id);
      const old = celebAnims.get(c.id);
      if (i === undefined || !old) continue;
      const t = old.currentTime;
      old.cancel();
      const a = fallOf(c, i, n, celebDelay);
      if (!a) continue;
      if (t !== null) a.currentTime = t;
      rebuilt.set(c.id, a);
    }
    celebAnims.clear();
    for (const [id, a] of rebuilt) celebAnims.set(id, a);
  }

  function startShow(startDelay: number): void {
    if (!frame) return;
    // a card the game marks `stays` (the kings on the foundations) never leaves: the finished table is still there behind the result
    const list = untrack(() => ordered).filter((c) => !c.stays);
    // kings first, then queens ...; within a rank by pile then id: the same order every time
    const seq = [...list].sort((a, b) => b.rank - a.rank || (a.pile < b.pile ? -1 : a.pile > b.pile ? 1 : 0) || a.id - b.id);
    const order = new Map<number, number>();
    seq.forEach((c, i) => order.set(c.id, i));
    holdUntil.clear();
    holdZ.clear();
    publish();
    celebOrder = order;
    celebDelay = startDelay;
    const n = seq.length;
    seq.forEach((c, i) => {
      const a = fallOf(c, i, n, startDelay);
      if (a) celebAnims.set(c.id, a);
    });
    celebTimer = setTimeout(endCelebration, startDelay + CELEBRATE_MS + 120);
  }

  export function celebrate(startDelay = 0): number {
    if (celebrating || reduced() || !frame) return 0;
    celebrating = true; // input is off at once
    cancelDrag();
    press = null;
    const token = ++celebToken;
    // the show starts from where the cards REST: after the last flight (the winning card's) has landed
    void settled().then(() => {
      if (token === celebToken && celebrating) startShow(startDelay);
    });
    return startDelay + CELEBRATE_MS;
  }

  onDestroy(() => {
    clearTimeout(sweepTimer);
    clearTimeout(celebTimer);
    cancelAnimationFrame(instantFrame);
    celebToken++;
    for (const a of celebAnims.values()) a.cancel();
    celebAnims.clear();
    wake();
    const w = waiters;
    waiters = [];
    for (const r of w) r();
  });

  // ---- view helpers -------------------------------------------------------------------------------------------
  const zOf = (c: CardView, lifted: boolean, fly: boolean): number => {
    const co = celebOrder;
    // the next card to leave is on top: each pile shows its real top card and loses cards from the top
    if (co) return c.stays ? CELEB_Z + co.size : CELEB_Z + (co.size - 1 - (co.get(c.id) ?? 0));
    if (lifted) return LIFT_Z + c.z;
    const h = held.get(c.id);
    if (h !== undefined) return h; // still waiting for its own delay: it has not left yet
    return fly ? FLY_Z + c.z : c.z;
  };
</script>

<!-- keyboard play stays the game's job (a window listener there); the table itself is a pointer surface -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
  bind:this={root}
  class="table play-surface"
  class:instant
  class:dragging={!!dragIds}
  class:celebrating
  class:locked={locked || celebrating}
  data-deck={settings.deck}
  data-testid={testid}
  role="application"
  aria-label={label}
  style:--cw="{cw}px"
  style:--ch="{ch}px"
  style:--r="{(cw * 0.08).toFixed(2)}px"
  style:--edge="{Math.max(1.5, cw * 0.03).toFixed(2)}px"
  style:--fly="{FLIGHT_MS}ms"
  style:--flip="{FLIP_MS}ms"
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={cancel}
  onlostpointercapture={lost}
  oncontextmenu={(e) => e.preventDefault()}
  ondragstart={(e) => e.preventDefault()}
>
  <div class="inset-probe" aria-hidden="true" bind:clientHeight={inset}></div>
  <div class="frame" bind:this={frame} bind:clientWidth={width} bind:clientHeight={height}>
  <CardSprite />

  {#each slots as s (s.key)}
    {@const badge = s.badge ?? (s.kind === 'stock' ? s.label : undefined)}
    <div
      class="slot {s.kind}"
      class:warn={s.warn}
      class:hl-src={s.hl === 'src'}
      class:hl-dst={s.hl === 'dst'}
      class:hl-cursor={s.hl === 'cursor'}
      class:hl-bad={s.hl === 'bad'}
      style:transform="translate({s.x}px, {s.y}px)"
      data-slot={s.key}
      data-testid="slot-{s.key}"
    >
      {#if s.kind === 'stock'}
        {#if s.recycle !== false}<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><use href="#arc-recycle" /></svg>{/if}
      {:else if s.kind === 'foundation' && s.suit !== undefined && !s.label}
        <svg class="mark suit" viewBox="0 0 24 24" aria-hidden="true"><use href="#arc-su-{s.suit}" /></svg>
      {/if}
      {#if s.label && s.kind !== 'stock'}<span class="text">{s.label}</span>{/if}
    </div>
    {#if badge}
      <div class="badge" data-testid="badge-{s.key}" style:transform="translate({s.x}px, {s.y}px)" aria-hidden="true"><span>{badge}</span></div>
    {/if}
  {/each}

  {#if hover && dragIds}
    <div class="landing" style:transform="translate({hover.lx}px, {hover.ly}px)"></div>
  {/if}

  {#each ordered as c (c.id)}
    {@const lifted = !!dragIds && dragIds.has(c.id)}
    {@const fly = flying.has(c.id)}
    {@const turning = flipping.has(c.id)}
    {@const a = lifted ? undefined : armed.get(c.id)}
    <div
      class="card"
      class:up={c.up}
      class:lifted
      class:covered={c.covered}
      class:dim={c.dim}
      class:still={c.still}
      class:flipping={turning}
      class:moving={lifted || fly}
      use:reg={c.id}
      style:transform="translate({c.x + (lifted ? dragDx : 0)}px, {c.y + (lifted ? dragDy : 0)}px)"
      style:z-index={zOf(c, lifted, fly)}
      style:transition-delay="{a ? a.d : 0}ms"
      style:--fly={a && a.dur !== FLIGHT_MS ? `${a.dur}ms` : undefined}
      data-testid="card-{c.id}"
      data-id={c.id}
      data-pile={c.pile}
      data-idx={c.idx}
      data-up={c.up ? '1' : '0'}
      data-card={c.up ? `${c.rank}-${c.suit}` : undefined}
      role="img"
      aria-hidden={c.covered ? 'true' : undefined}
      aria-label={c.up ? cardName(c.rank, c.suit) : 'Face-down card'}
    >
      <div class="lift">
        <div class="sh"></div>
        <div class="shk">
          <div class="flip">
            {#if c.up || turning || seenUp.has(c.id)}<div class="face front"><CardFace rank={c.rank} suit={c.suit} {cw} {ch} /></div>{/if}
            <div class="face back"><div class="weave"></div></div>
          </div>
        </div>
        {#if c.hl}<span class="hl hl-{c.hl}"></span>{/if}
      </div>
    </div>
  {/each}

  {@render children?.()}
  </div>
</div>

<style>
  /* ---- the felt ---- */
  .table {
    --felt-a: #6b9f7c;
    --felt-b: #55886a;
    --felt-c: #426f56;
    --rim: rgb(255 252 240 / 0.5);
    --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
    --paper: #fffcf5;
    --arc-suit-0: #3a2a2c;
    --arc-suit-1: #cc3340;
    --arc-suit-2: #3a2a2c;
    --arc-suit-3: #cc3340;
    /* fills its positioned parent; the game measures it with bind:width / bind:height */
    position: absolute;
    inset: 0;
    overflow: hidden;
    isolation: isolate;
    /* a soft check over the cloth, like a picnic blanket: paint only, nothing moves */
    background:
      repeating-linear-gradient(0deg, rgb(255 255 255 / 0.035) 0 26px, transparent 26px 52px),
      repeating-linear-gradient(90deg, rgb(255 255 255 / 0.035) 0 26px, transparent 26px 52px),
      radial-gradient(ellipse 95% 80% at 50% 30%, var(--felt-a) 0%, var(--felt-b) 58%, var(--felt-c) 100%);
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    touch-action: none;
    -webkit-tap-highlight-color: transparent;
    cursor: default;
    /* the vignette is the table's own inset shadow: it paints under the cards, never over them */
    box-shadow: inset 0 0 70px rgb(30 45 30 / 0.2);
  }
  .table[data-deck='four'] {
    --arc-suit-2: #187a40;
    --arc-suit-3: #1d5ec2;
  }
  :global(:root[data-theme='dark']) .table {
    --felt-a: #3d6453;
    --felt-b: #2f5044;
    --felt-c: #223b34;
    --paper: #f0eee6;
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .table {
      --felt-a: #3d6453;
      --felt-b: #2f5044;
      --felt-c: #223b34;
      --paper: #f0eee6;
    }
  }
  .table.dragging {
    cursor: grabbing;
  }
  /*
    The safe area: the left and right insets of a phone on its side keep the cards off the notch while the felt still runs to
    the edge. The right inset is the game's rail's business when the buttons stand beside the table (a phone on its side: the
    same media query as the shell's and both games' rails), because then the table does not touch the right edge of the screen.
  */
  .frame {
    position: absolute;
    top: 0;
    bottom: 0;
    left: var(--sal, 0px);
    right: var(--sar, 0px);
  }
  @media (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2) {
    .frame {
      right: 0;
    }
  }
  /* its own height, so the resize observer sees the inset change when the phone turns */
  .inset-probe {
    position: absolute;
    left: 0;
    top: 0;
    width: 1px;
    height: var(--sab, 0px);
    visibility: hidden;
    pointer-events: none;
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
    background: rgb(30 50 35 / 0.14);
    display: grid;
    place-items: center;
    color: rgb(255 252 240 / 0.62);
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
    font-family: var(--font-display);
    font-weight: 600;
    font-size: calc(var(--cw) * 0.5);
    line-height: 1;
  }
  .slot.warn {
    border-color: #ff9d8f;
    background: rgb(255 120 100 / 0.3);
    animation: warn-flash 0.45s ease-in-out 2;
  }
  @keyframes warn-flash {
    50% {
      background: rgb(255 120 100 / 0.5);
      box-shadow: 0 0 0 3px rgb(255 157 143 / 0.9);
    }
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
    background: rgb(48 28 34 / 0.78);
    color: #fff;
    font-size: calc(var(--cw) * 0.26);
    font-weight: 700;
    line-height: 1.65;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  /* where the lifted cards would land: a bright outline with a glow, above the resting cards so it reads on paper as well as felt */
  .landing {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    z-index: 4000;
    pointer-events: none;
    border-radius: var(--r);
    border: max(3px, var(--edge)) solid #8fe6ff;
    background: rgb(143 230 255 / 0.2);
    box-shadow:
      0 0 0 1.5px rgb(0 40 60 / 0.55),
      0 0 16px 4px rgb(143 230 255 / 0.65);
  }

  /* ---- cards ---- */
  .card {
    position: absolute;
    left: 0;
    top: 0;
    width: var(--cw);
    height: var(--ch);
    cursor: pointer;
    /* only transform ever animates: the position (--fly and --flip come from geometry.ts through the style attribute) */
    transition: transform var(--fly) var(--ease);
  }
  .card.moving {
    will-change: transform;
  }
  .card.lifted {
    transition: none;
  }
  .table.instant .card {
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
  /*
    A resting card is flat: one face, no 3D, no compositor layer of its own. The 3D turn exists only while .flipping (a Web
    Animation on .flip, started by the script), and its resting state equals the animation's last frame.
  */
  .flip {
    position: absolute;
    inset: 0;
  }
  .card.flipping .flip {
    transform-style: preserve-3d;
    transform: perspective(800px) rotateY(0deg);
  }
  .card.flipping:not(.up) .flip {
    transform: perspective(800px) rotateY(180deg);
  }
  .face {
    position: absolute;
    inset: 0;
    border-radius: var(--r);
    overflow: hidden;
    /* a thin edge and a soft shadow; box-shadow, never filter */
    box-shadow:
      0 0 0 0.6px rgb(70 40 30 / 0.42),
      0 1px 2px rgb(40 30 20 / 0.3);
  }
  .card.flipping .face {
    backface-visibility: hidden;
    -webkit-backface-visibility: hidden;
  }
  .card:not(.flipping).up .back,
  .card:not(.flipping):not(.up) .front {
    display: none;
  }
  .card.covered .face {
    box-shadow: none;
  }
  /* a face that cannot be picked up: a light veil over the paper, nothing moves */
  .card.dim,
  .card.still,
  .table.locked .card,
  .table.locked .slot.stock {
    cursor: default;
  }
  .table.dragging .card {
    cursor: grabbing;
  }
  .card.dim .front::after {
    content: '';
    position: absolute;
    inset: 0;
    background: rgb(60 36 40 / 0.26);
    pointer-events: none;
  }
  .front {
    background: var(--paper);
  }
  .card.flipping .back {
    transform: rotateY(180deg);
  }
  .back {
    background: #b85c74;
    border: calc(var(--cw) * 0.045) solid var(--paper);
  }
  .weave {
    position: absolute;
    inset: 0;
    border-radius: calc(var(--r) * 0.6);
    border: 1px solid rgb(255 255 255 / 0.55);
    background:
      radial-gradient(circle, rgb(255 255 255 / 0.42) 0 18%, transparent 21%) 0 0 / calc(var(--cw) * 0.2) calc(var(--cw) * 0.2),
      #d9798f;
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
  /* a refused move: red, steady (the shake is motion, this is not) */
  .hl-bad {
    box-shadow:
      0 0 0 3px #ff5a4a,
      0 0 12px 3px rgb(255 90 74 / 0.75);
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
  .slot.hl-bad {
    box-shadow:
      0 0 0 3px #ff5a4a,
      0 0 12px 3px rgb(255 90 74 / 0.75);
  }
  @keyframes pulse {
    50% {
      opacity: 0.5;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .card,
    .lift,
    .sh {
      transition-duration: 0.01ms !important;
      transition-delay: 0s !important;
    }
    .hl,
    .slot.hl-src,
    .slot.hl-dst,
    .slot.warn {
      animation: none;
    }
  }
</style>
