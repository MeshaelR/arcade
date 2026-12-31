<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { AlchemyPuzzle } from '../../../../games/alchemy';
  import { ELEMENTS } from '../../../../games/alchemy/data';
  import type { Recipe } from '../../../../games/alchemy/data';
  import { combine, exhaustedSet, movesOf, pickHint } from '../../../../games/alchemy/engine';
  import type { AlchemyState } from '../../../../games/alchemy/engine';
  import type { GameProps } from '../../../../games/core/types';
  import Sheet from '../../components/Sheet.svelte';
  import Icon from '../../components/Icon.svelte';
  import { ui } from '../../lib/ui.svelte';

  let { puzzle, state: st, update, ctx }: GameProps<AlchemyPuzzle, AlchemyState> = $props();

  /** The slots, search, sort and feedback are screen state only: the save holds discoveries, tried pairs and hints. */
  let slotA = $state<number | null>(null);
  let slotB = $state<number | null>(null);
  let busy = $state(false);
  let shaking = $state(false);
  let query = $state('');
  let sort = $state<'recent' | 'az'>('recent');
  let status = $state('Tap two elements to combine them.');
  let card = $state<{ recipe: Recipe; count: number; key: number } | null>(null);
  let hinted = $state(-1);
  let fresh = $state(-1);
  let completeOpen = $state(false);
  let root = $state<HTMLDivElement>();
  let scroller = $state<HTMLDivElement>();
  let searchEl = $state<HTMLInputElement>();

  const total = $derived(puzzle.total);
  const count = $derived(st.found.length);
  const complete = $derived(count >= total);
  const dim = $derived(exhaustedSet(st));
  const inTray = $derived(new Set([slotA, slotB].filter((x): x is number => x !== null)));

  const list = $derived.by(() => {
    const q = query.trim().toLowerCase();
    let items = sort === 'recent' ? [...st.found].reverse() : [...st.found].sort((a, b) => ELEMENTS[a]!.name.localeCompare(ELEMENTS[b]!.name));
    if (q) items = items.filter((i) => ELEMENTS[i]!.name.toLowerCase().includes(q));
    return items;
  });

  const timers = new Set<ReturnType<typeof setTimeout>>();
  function later(fn: () => void, ms: number): void {
    const t = setTimeout(() => {
      timers.delete(t);
      fn();
    }, ms);
    timers.add(t);
  }
  onDestroy(() => {
    timers.forEach(clearTimeout);
    clearTimeout(cardTimer);
    clearTimeout(shakeTimer);
  });

  /** One card at a time: a new discovery replaces it and restarts the clock. cardSeq never resets, so a stale timer can't match. */
  let cardSeq = 0;
  let cardTimer: ReturnType<typeof setTimeout> | undefined;
  /** The failed pair stays in the tray while it shakes; the next tap ends the shake early. */
  let shakeTimer: ReturnType<typeof setTimeout> | undefined;

  /** Smooth scrolling unless the player asked for less motion. */
  const behavior = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

  const label = (i: number) => `${ELEMENTS[i]!.emoji} ${ELEMENTS[i]!.name}`;

  function clearTray(): void {
    slotA = null;
    slotB = null;
    busy = false;
  }

  function endShake(): void {
    clearTimeout(shakeTimer);
    shaking = false;
    clearTray();
  }

  function pick(i: number): void {
    if (ctx.done || busy) return;
    if (shaking) endShake(); // the failed pair is still showing: this tap starts the next pair
    dismissCard();
    if (slotA === null) slotA = i;
    else if (slotB === null) slotB = i;
    else return;
    ctx.haptic('tap');
    if (slotA !== null && slotB !== null) {
      busy = true;
      later(run, 140);
    }
  }

  function dismissCard(): void {
    clearTimeout(cardTimer);
    card = null;
  }

  function clearSlot(which: 'a' | 'b'): void {
    if (busy) return;
    if (shaking) return endShake();
    if (which === 'a') slotA = null;
    else slotB = null;
    ctx.haptic('tap');
  }

  function fail(text: string): void {
    status = text;
    shaking = true;
    ctx.haptic('err');
    busy = false; // input is never locked while the shake plays
    clearTimeout(shakeTimer);
    shakeTimer = setTimeout(endShake, 420);
  }

  function run(): void {
    if (slotA === null || slotB === null) return clearTray();
    const a = slotA;
    const b = slotB;
    const pair = `${label(a)} + ${label(b)}`;
    const { state: next, outcome } = combine(st, a, b);
    if (next !== st) update(next);
    switch (outcome.kind) {
      case 'new': {
        const r = ELEMENTS[outcome.recipe.result]!;
        status = `${pair} → ${r.emoji} ${r.name}`;
        card = { recipe: outcome.recipe, count: next.found.length, key: ++cardSeq };
        clearTimeout(cardTimer);
        cardTimer = setTimeout(dismissCard, 4200);
        fresh = outcome.recipe.result;
        query = '';
        if (sort === 'recent') scroller?.scrollTo({ top: 0, behavior: behavior() });
        if (next.found.length >= total) {
          ctx.haptic('win');
          // The shell finishes puzzles with a result sheet; if it does not take this save as finished, say so here.
          later(() => {
            if (!ctx.done) completeOpen = true;
          }, 900);
        } else ctx.haptic('ok');
        clearTray();
        break;
      }
      case 'known':
      case 'repeat': {
        const r = ELEMENTS[outcome.recipe.result]!;
        status = `${pair} → ${r.emoji} ${r.name}, already found`;
        ctx.haptic('tap');
        clearTray();
        break;
      }
      case 'again':
        fail(`${pair}: you already tried that`);
        break;
      default:
        fail(`${pair}: nothing happens`);
    }
  }

  async function hint(): Promise<void> {
    if (ctx.done || complete) return;
    const h = pickHint(st);
    if (h < 0) return;
    update({ ...st, hints: st.hints + 1 });
    ctx.hint();
    hinted = h;
    status = `💡 ${label(h)} can still make something new.`;
    if (!list.includes(h)) query = '';
    await tick();
    root?.querySelector(`[data-el="${h}"]`)?.scrollIntoView({ block: 'center', behavior: behavior() });
    later(() => {
      if (hinted === h) hinted = -1;
    }, 3200);
  }

  function toggleSort(): void {
    sort = sort === 'recent' ? 'az' : 'recent';
    scroller?.scrollTo({ top: 0 });
  }

  function searchKey(e: KeyboardEvent): void {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = list[0];
      if (first !== undefined) {
        pick(first);
        query = '';
      }
    } else if (e.key === 'Escape') {
      // the focus is in this box after type-and-Enter, so the window handler never sees the key
      if (query) {
        e.stopPropagation();
        query = '';
      } else if (!busy) endShake();
    }
  }

  /** Desktop: typing anywhere searches, Escape empties the tray. Never while a sheet is open. */
  function onWindowKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey || ui.modalCount > 0) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (e.key === 'Escape') {
      if (!busy) clearTray();
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      searchEl?.focus();
    }
  }
</script>

<svelte:window onkeydown={onWindowKey} />

<div class="alch" bind:this={root} data-testid="alchemy">
  <div class="top">
    <div class="prog">
      <div class="count" data-testid="progress" aria-label={`${count} of ${total} elements found`}>
        <strong>{count}</strong><span>/{total}</span>
        {#if complete}<em>✓ all found</em>{/if}
      </div>
      <div class="bar" aria-hidden="true"><i style:width={`${(count / total) * 100}%`}></i></div>
      <button type="button" class="hint" onclick={hint} disabled={ctx.done || complete} data-testid="hint-btn" aria-label={`Hint (${st.hints} used)`}>
        <Icon name="bulb" size="21px" /> Hint{#if st.hints > 0}<b data-testid="hint-count">{st.hints}</b>{/if}
      </button>
    </div>
    <div class="find">
      <div class="search">
        <input
          bind:this={searchEl}
          bind:value={query}
          onkeydown={searchKey}
          type="search"
          inputmode="search"
          enterkeyhint="go"
          placeholder="Search elements"
          aria-label="Search elements"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          data-testid="search"
        />
        {#if query}
          <button type="button" class="clear" aria-label="Clear search" onclick={() => (query = '')} data-testid="search-clear"><Icon name="close" size="20px" /></button>
        {/if}
      </div>
      <button type="button" class="sort" onclick={toggleSort} data-testid="sort-toggle" aria-label={sort === 'recent' ? 'Sorted by recent. Switch to A to Z' : 'Sorted A to Z. Switch to recent'}>
        {#if sort === 'recent'}<Icon name="clock" size="20px" /> Recent{:else}<Icon name="az" size="22px" /> A–Z{/if}
      </button>
    </div>
  </div>

  <div class="stage">
    <div class="scroller" bind:this={scroller} data-testid="inventory">
      {#if list.length === 0}
        <p class="empty">No element matches “{query}”.</p>
      {:else}
        <div class="grid">
          {#each list as i (i)}
            {@const e = ELEMENTS[i]!}
            <button
              type="button"
              class="cell"
              class:dim={dim.has(i)}
              class:sel={inTray.has(i)}
              class:hinted={hinted === i}
              class:fresh={fresh === i}
              data-el={i}
              data-testid={`el-${e.id}`}
              aria-label={dim.has(i) ? `${e.name}, nothing new left to make` : e.name}
              onclick={() => {
                pick(i);
                if (query) {
                  query = ''; // the next element is found by searching again, not by clearing first
                  searchEl?.focus();
                }
              }}
            >
              <span class="emo" aria-hidden="true">{e.emoji}</span>
              <span class="nm">{e.name}</span>
            </button>
          {/each}
        </div>
        {#if count < 10 && !query}
          <p class="tip" data-testid="tip">
            Tap two elements to mix them. Every pair you try is remembered, and a faded element has nothing new left to make.
          </p>
        {/if}
      {/if}
    </div>

    {#if card}
      {#key card.key}
        {@const r = ELEMENTS[card.recipe.result]!}
        <div class="card" role="status" data-testid="discovery-card">
          <div class="big" aria-hidden="true">{r.emoji}</div>
          <div class="txt">
            <small>New discovery · {card.count}/{total}</small>
            <strong data-testid="discovery-name">{r.name}</strong>
            <span class="why" data-testid="discovery-why">{card.recipe.why}</span>
            <span class="eq" aria-hidden="true">{ELEMENTS[card.recipe.a]!.emoji} + {ELEMENTS[card.recipe.b]!.emoji}</span>
          </div>
        </div>
      {/key}
    {/if}
  </div>

  <div class="dock" data-testid="tray" data-busy={busy}>
    <p class="status" aria-live="polite" data-testid="feedback">{status}</p>
    <div class="slots" class:shake={shaking}>
      <button type="button" class="slot" class:filled={slotA !== null} onclick={() => clearSlot('a')} data-testid="slot-a" aria-label={slotA === null ? 'First slot, empty' : `First slot: ${ELEMENTS[slotA]!.name}. Tap to clear`}>
        {#if slotA !== null}
          {#key slotA}<span class="emo pop" aria-hidden="true">{ELEMENTS[slotA]!.emoji}</span>{/key}
          <span class="nm">{ELEMENTS[slotA]!.name}</span>
        {:else}<span class="ph">1</span>{/if}
      </button>
      <span class="plus" aria-hidden="true">+</span>
      <button type="button" class="slot" class:filled={slotB !== null} onclick={() => clearSlot('b')} data-testid="slot-b" aria-label={slotB === null ? 'Second slot, empty' : `Second slot: ${ELEMENTS[slotB]!.name}. Tap to clear`}>
        {#if slotB !== null}
          {#key slotB}<span class="emo pop" aria-hidden="true">{ELEMENTS[slotB]!.emoji}</span>{/key}
          <span class="nm">{ELEMENTS[slotB]!.name}</span>
        {:else}<span class="ph">2</span>{/if}
      </button>
    </div>
  </div>
</div>

<Sheet open={completeOpen} title="Everything found!" onclose={() => (completeOpen = false)} testid="alchemy-complete">
  <p class="blurb">All {total} elements are in your collection. {movesOf(st)} pairs tried, {st.hints} hint{st.hints === 1 ? '' : 's'} used.</p>
  <p class="blurb">The sandbox stays open: browse, search, and replay any recipe.</p>
  <button type="button" class="btn primary block" onclick={() => (completeOpen = false)} data-testid="alchemy-complete-close">Keep browsing</button>
</Sheet>

<style>
  .alch {
    height: 100%;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .top {
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 2px 12px 8px;
  }
  .prog {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .count {
    display: flex;
    align-items: baseline;
    gap: 1px;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }
  .count strong {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.7rem;
    line-height: 1;
  }
  .count span {
    color: var(--muted);
    font-size: 1rem;
  }
  .count em {
    margin-left: 8px;
    font-style: normal;
    font-size: 0.8rem;
    font-weight: 700;
    color: var(--ok-text);
  }
  .bar {
    flex: 1;
    min-width: 24px;
    height: 14px;
    border-radius: 7px;
    background: var(--surface);
    box-shadow: inset 0 0 0 1.5px var(--border);
    overflow: hidden;
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--ok);
    border-radius: 7px;
    transition: width 0.35s ease-out;
  }
  .hint,
  .sort {
    min-height: var(--tap);
    padding: 0 14px;
    border-radius: var(--radius);
    border: 2px solid var(--border);
    background: var(--surface);
    font-weight: 700;
    font-size: 0.95rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
  }
  .hint:active:not(:disabled),
  .sort:active {
    background: var(--surface-2);
  }
  .hint:disabled {
    opacity: 0.45;
  }
  .hint b {
    min-width: 20px;
    padding: 1px 6px;
    border-radius: 10px;
    background: var(--surface-2);
    font-size: 0.78rem;
    line-height: 1.3;
  }
  .find {
    display: flex;
    gap: 8px;
  }
  .search {
    position: relative;
    flex: 1;
    min-width: 0;
  }
  .search input {
    width: 100%;
    height: var(--tap);
    padding: 0 44px 0 14px;
    border-radius: var(--radius);
    border: 2px solid var(--border);
    background: var(--surface);
    font-size: 16px;
    -webkit-appearance: none;
    appearance: none;
  }
  .search input::-webkit-search-cancel-button {
    display: none;
  }
  .search input::placeholder {
    color: var(--muted);
  }
  .clear {
    position: absolute;
    right: 0;
    top: 0;
    width: var(--tap);
    height: var(--tap);
    border: 0;
    background: transparent;
    font-size: 1.5rem;
    color: var(--muted);
    border-radius: var(--radius);
  }

  .stage {
    flex: 1;
    min-height: 0;
    position: relative;
  }
  .scroller {
    position: absolute;
    inset: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    padding: 2px 12px 16px;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
  }
  .tip {
    margin: 20px 8px 0;
    text-align: center;
    color: var(--muted);
    font-size: 0.9rem;
    line-height: 1.45;
  }
  .empty {
    margin: 32px 0;
    text-align: center;
    color: var(--muted);
  }
  .cell {
    min-height: 74px;
    padding: 6px 2px 5px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 1px;
    border-radius: 18px;
    border: 2px solid transparent;
    background: var(--surface);
    touch-action: manipulation;
    transition:
      transform 0.08s ease-out,
      opacity 0.2s,
      background 0.15s,
      border-color 0.15s;
  }
  .cell:active {
    transform: scale(0.94);
  }
  .emo {
    font-size: 1.9rem;
    line-height: 1.15;
    filter: var(--emo-edge, none);
  }
  /* Dark emoji (paw prints, the cave hole, coal) vanish on the dark cells: give every emoji a light edge there. */
  :global(:root[data-theme='dark']) .alch {
    --emo-edge: drop-shadow(0 0 1.5px rgb(255 255 255 / 0.6));
  }
  @media (prefers-color-scheme: dark) {
    :global(:root:not([data-theme='light'])) .alch {
      --emo-edge: drop-shadow(0 0 1.5px rgb(255 255 255 / 0.6));
    }
  }
  .nm {
    max-width: 100%;
    padding: 0 3px;
    font-size: 0.8rem;
    font-weight: 700;
    line-height: 1.2;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .cell.dim {
    opacity: 0.55;
  }
  .cell.dim .emo {
    filter: grayscale(0.6) var(--emo-edge, none);
  }
  .cell.sel {
    opacity: 1;
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 16%, var(--surface));
  }
  .cell.fresh {
    animation: glow 1.4s ease-out 2;
  }
  .cell.hinted {
    opacity: 1;
    border-color: var(--near);
    animation: nudge 0.9s ease-in-out infinite;
  }

  .card {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 10px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 12px 16px;
    border-radius: 24px;
    background: var(--surface);
    border: 3px solid var(--accent);
    box-shadow: var(--shadow);
    pointer-events: none;
    animation:
      cardin 0.38s cubic-bezier(0.2, 1.3, 0.4, 1),
      cardout 0.4s ease-in 3.7s forwards;
  }
  .card .big {
    filter: var(--emo-edge, none);
    font-size: 3rem;
    line-height: 1;
    animation: bounce 0.6s ease-out 0.1s;
  }
  .card .txt {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .card small {
    color: var(--accent);
    font-weight: 700;
    font-size: 0.88rem;
  }
  .card strong {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.5rem;
    line-height: 1.15;
  }
  .card .why {
    color: var(--text);
    font-size: 0.95rem;
  }
  .card .eq {
    margin-top: 2px;
    color: var(--muted);
    font-size: 0.85rem;
  }

  .dock {
    flex: none;
    padding: 8px 12px calc(10px + var(--sab));
    background: var(--surface);
    border-radius: 26px 26px 0 0;
    box-shadow: 0 -4px 14px rgb(94 56 38 / 0.1);
  }
  .status {
    margin: 0 0 8px;
    min-height: 1.35em;
    color: var(--muted);
    font-size: 0.95rem;
    font-weight: 600;
    text-align: center;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .slots {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 10px;
  }
  .plus {
    font-size: 1.6rem;
    color: var(--muted);
    font-weight: 700;
  }
  .slot {
    min-height: 72px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border-radius: 20px;
    border: 2.5px dashed var(--edge);
    background: var(--bg);
    padding: 4px;
    transition: border-color 0.15s, background 0.15s;
  }
  .slot.filled {
    border-style: solid;
    border-color: var(--accent);
    background: color-mix(in srgb, var(--accent) 12%, var(--surface));
  }
  .slot .ph {
    color: var(--muted);
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.4rem;
  }
  .slot .emo.pop {
    animation: popin 0.18s ease-out;
  }
  .shake {
    animation: shake 0.4s ease-in-out;
  }
  .blurb {
    margin: 0 0 10px;
    color: var(--muted);
  }

  @keyframes cardin {
    from {
      opacity: 0;
      transform: translateY(18px) scale(0.9);
    }
  }
  @keyframes cardout {
    to {
      opacity: 0;
      transform: translateY(8px);
    }
  }
  @keyframes bounce {
    0% {
      transform: scale(0.5) rotate(-12deg);
    }
    60% {
      transform: scale(1.18) rotate(6deg);
    }
    100% {
      transform: scale(1) rotate(0);
    }
  }
  @keyframes popin {
    from {
      transform: scale(0.5);
      opacity: 0.4;
    }
  }
  @keyframes shake {
    0%,
    100% {
      transform: translateX(0);
    }
    20% {
      transform: translateX(-8px);
    }
    40% {
      transform: translateX(7px);
    }
    60% {
      transform: translateX(-5px);
    }
    80% {
      transform: translateX(3px);
    }
  }
  @keyframes glow {
    0% {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 70%, transparent);
      border-color: var(--accent);
    }
    100% {
      box-shadow: 0 0 0 10px transparent;
    }
  }
  @keyframes nudge {
    0%,
    100% {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--near) 80%, transparent);
    }
    50% {
      box-shadow: 0 0 0 6px color-mix(in srgb, var(--near) 35%, transparent);
    }
  }
</style>
