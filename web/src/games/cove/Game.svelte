<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { GameProps } from '../../../../games/core/types';
  import {
    catalog,
    make,
    build,
    remove,
    step,
    start,
    footprint,
    obstruction,
    network,
    link,
    cost,
    rating,
    money,
    goals,
    upkeep,
    stats,
    dayLength,
    gate,
    preference,
    clamp,
    tile,
    size,
    type Lot,
    type Park,
    type Kind,
  } from '../../../../games/cove';
  import { parkView } from './view';
  import { effects } from './effects';
  import Icon from './Icon.svelte';
  import Editor from './Editor.svelte';
  import './park.css';

  let { state: saved, update, ctx }: GameProps<number, Park> = $props();
  let park = $state.raw(untrack(() => saved));
  let panel = $state('');
  let selection = $state(0);
  let guestId = $state(0);
  let ride = $state(0);
  let kmh = $state(0);
  let speed = $state(1);
  let auto = $state(true);
  let draft = $state.raw<Lot | null>(null);
  let erasing = $state(false);
  let sound = $state(false);
  let problem = $state(false);
  let message = $state('');
  let canvas: HTMLCanvasElement;
  let view: ReturnType<typeof parkView> | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let audio: ReturnType<typeof effects> | undefined;
  let elapsed = 0,
    fraction = 0,
    site = -1;
  let lastSave = untrack(() => saved);
  const categories: Record<string, Kind[]> = {
    Rides: ['wheel', 'tower', 'swing', 'carousel', 'cups'],
    Shops: ['burger', 'ice', 'balloon'],
    Scenery: ['grove', 'flowers', 'fountain', 'lamp'],
  };
  const nav = ['Coaster', 'Rides', 'Shops', 'Paths', 'Scenery', 'Park'];
  const net = $derived(network(park));
  const list = $derived(goals(park, net.live));
  const goal = $derived(list[park.goal]);
  const selected = $derived(park.lots.find((l) => l.id === selection));
  const visitor = $derived(park.guests.find((g) => g.id === guestId));
  const main = $derived(net.live.filter((l) => l.k === 'coaster').at(-1));
  const riding = $derived(park.lots.find((l) => l.id === ride));
  const path = $derived(draft && catalog[draft.k].fare ? link(park, draft) : []);
  const price = $derived(draft ? cost(draft) + (auto ? (path?.length ?? 0) * 10 : 0) : 0);
  const error = $derived(
    draft
      ? obstruction(park, draft) ||
          (!park.creative && price > park.cash ? 'Need ' + money(price - park.cash) + ' more' : '')
      : '',
  );
  const day = $derived(Math.floor(park.tick / dayLength) + 1);
  const trouble = $derived(park.lots.filter((l) => catalog[l.k].fare && l.open && !net.live.includes(l)));
  const editor = $derived(selected ?? make('coaster', 0));

  $effect(() => {
    const next = saved;
    if (next !== lastSave) {
      park = next;
      lastSave = next;
      close();
      ride = 0;
    }
  });
  function save(next: Park) {
    park = next;
    lastSave = next;
    update(next);
  }
  function beep(ok = true) {
    if (!sound) return;
    try {
      audio ??= effects();
      audio.beep(ok);
    } catch {
      /* Audio is optional in phone file viewers. */
    }
  }
  function tell(text: string, bad = false) {
    clearTimeout(timer);
    message = text;
    timer = setTimeout(() => (message = ''), 2800);
    ctx.haptic(bad ? 'err' : 'ok');
    beep(!bad);
  }
  function close() {
    panel = '';
    draft = null;
    erasing = false;
    selection = 0;
    guestId = 0;
    message = '';
    site = -1;
  }
  function show(name: string) {
    close();
    panel = name;
  }
  function inspect(l: Lot) {
    show('Manage');
    selection = l.id;
  }
  function board(l: Lot) {
    close();
    ride = l.id;
    if (!speed) speed = 1;
    ctx.haptic('tap');
  }
  function change(l: Lot, amount = 0) {
    if (amount > 0 && !park.creative && park.cash < amount) {
      tell('Insufficient cash', true);
      return false;
    }
    save({
      ...park,
      cash: park.cash - (park.creative ? 0 : amount),
      lots: park.lots.map((b) => (b.id === l.id ? l : b)),
    });
    return true;
  }
  function place(l: Lot) {
    const chosen = site;
    close();
    if (chosen >= 0) {
      draft = { ...l, at: chosen };
      view?.focus(chosen);
      return;
    }
    let best = Infinity,
      at = tile(10, 8);
    for (let i = 0; i < size * size; i++) {
      const test = { ...l, at: i };
      const dist = Math.hypot((i % size) - 10, Math.floor(i / size) - 11);
      if (dist >= best || obstruction({ ...park, creative: true }, test)) continue;
      const score = dist + (link(park, test)?.length ?? 50) * 2;
      if (score < best) {
        best = score;
        at = i;
      }
    }
    draft = { ...l, at };
    view?.focus(at);
  }
  function designed(l: Lot) {
    if (!selected) {
      place(l);
      return;
    }
    if (change(l, Math.max(0, cost(l) - cost(selected)))) {
      inspect(l);
      tell('Track updated');
    }
  }
  function construct() {
    if (!draft || error) return;
    const k = draft.k;
    let next = build(park, draft);
    if (next === park) return;
    if (auto && path?.length)
      next = { ...next, paths: next.paths.concat(path), cash: next.cash - (next.creative ? 0 : path.length * 10) };
    save(next);
    close();
    tell(
      !catalog[k].fare
        ? catalog[k].name + ' built'
        : network(next).live.some((l) => l.id === next.serial - 1)
          ? 'Open for guests!'
          : 'Connect a path to open',
    );
  }
  function demolish() {
    if (!selected) return;
    save(remove(park, selected.at));
    close();
    tell('Site cleared');
  }
  function tap(cell: number, id: number) {
    const lot = park.lots.find((l) => l.id === id) ?? park.lots.find((l) => footprint(l).includes(cell));
    if (draft) {
      if (cell < 0) {
        tell('Tap inside the fence', true);
        return;
      }
      draft = { ...draft, at: cell };
      message = '';
      if (draft.k === 'path') {
        const next = build(park, draft);
        if (next === park) tell(obstruction(park, draft), true);
        else {
          save(next);
          draft = { ...draft, at: -1 };
          ctx.haptic('tap');
          beep();
        }
      }
    } else if (erasing) {
      if (lot) {
        selection = lot.id;
        panel = 'Remove';
        erasing = false;
      } else if (cell === gate) tell('Keep the entrance path', true);
      else if (park.paths.includes(cell)) {
        save(remove(park, cell));
        ctx.haptic('tap');
      } else tell('Tap a path or building', true);
    } else if (id < 0) {
      show('Guest');
      guestId = -id;
    } else if (lot) inspect(lot);
    else if (cell === gate) show('Park');
    else if (cell >= 0) {
      show('Build');
      site = cell;
    }
  }
  function reset(creative: boolean) {
    save(start(creative));
    speed = 1;
    fraction = elapsed = 0;
    view?.home();
    close();
  }
  function shortcut(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      close();
      ride = 0;
      return;
    }
    if (panel || e.target instanceof HTMLInputElement) return;
    if (e.key === ' ' && e.target === document.body) {
      e.preventDefault();
      speed = speed ? 0 : 1;
    }
    if (e.key === '+' || e.key === '=') view?.magnify(1.24);
    if (e.key === '-') view?.magnify(0.8);
    if (e.key === 'r') view?.rotate();
  }
  onMount(() => {
    try {
      view = parkView(canvas, tap);
    } catch (e) {
      console.error(e);
      problem = true;
      return;
    }
    let last = performance.now(),
      raf = 0,
      lastDraw = 0;
    function render(now: number) {
      raf = requestAnimationFrame(render);
      if (document.hidden) {
        last = now;
        return;
      }
      if (now - last < 1000 / 45) return;
      if (panel && now - lastDraw < 180) {
        last = now;
        return;
      }
      lastDraw = now;
      const dt = Math.min(0.25, (now - last) / 1000) * (panel || draft || erasing ? 0 : ride ? 1 : speed);
      last = now;
      elapsed += dt;
      fraction += dt;
      while (fraction >= 1) {
        const next = step(park);
        if (next.goal > park.goal) tell('Goal reached! +' + money(goal?.bonus ?? 0));
        park = next;
        fraction--;
        if (park.tick % 6 === 0 || park.goal !== lastSave.goal) save(park);
      }
      const v = view!.draw(
        park,
        elapsed,
        fraction,
        dt,
        ride,
        erasing ? 'erase' : draft,
        !!error,
        selection,
        auto ? path : null,
      );
      if (ride) kmh = v;
      audio?.wind(ride && sound ? v : 0);
    }
    function flush() {
      if (park !== lastSave) save(park);
    }
    function visibility() {
      last = performance.now();
      if (document.hidden) {
        flush();
        audio?.wind(0);
      }
    }
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', visibility);
    raf = requestAnimationFrame(render);
    return () => {
      flush();
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      view?.dispose();
      audio?.dispose();
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', visibility);
    };
  });
</script>

<svelte:window onkeydown={shortcut} />
{#snippet icon(name: string, size = 24)}<Icon {name} {size} />{/snippet}
{#snippet stepper(label: string, n: number, max: number, fn: (n: number) => void, currency = true)}
  <div class="line">
    <strong>{label}</strong>
    <div class="adjust">
      <button aria-label={'Decrease ' + label} disabled={n <= 0} onclick={() => fn(n - 1)}>
        {@render icon('minus', 19)}
      </button>
      <b>{currency ? money(n) : n}</b>
      <button aria-label={'Increase ' + label} disabled={n >= max} onclick={() => fn(n + 1)}>
        {@render icon('plus', 19)}
      </button>
    </div>
  </div>
{/snippet}
{#snippet status(l: Lot)}
  {#if !net.doors.has(l.id) || net.doors.get(l.id) === undefined}Needs path{:else if l.wear >= 100}Broken down{:else if !l.open}Closed{:else}Open{/if}
{/snippet}
{#snippet menu()}
  {#each nav as label}
    <button
      onclick={() => {
        if (panel === 'Build') panel = label;
        else show(label);
      }}
    >
      {@render icon(label.toLowerCase(), 33)}{label}
    </button>
  {/each}
{/snippet}
<div class="cove" data-testid="cove">
  <canvas aria-label="Park map. Drag to pan, pinch to zoom or tap to inspect." bind:this={canvas}></canvas>
  {#if problem}
    <div class="notice">3D graphics are unavailable. Open Coaster Cove in a browser with WebGL 2 enabled.</div>
  {:else if riding}
    <div class="onboard">
      <button onclick={() => (ride = 0)}>{@render icon('back', 20)} Exit ride</button>
      <strong>{riding.name}</strong><b>{kmh} km/h</b>
      <button
        class="volume"
        aria-label="Ride sound"
        aria-pressed={sound}
        onclick={() => {
          sound = !sound;
          beep();
        }}
      >
        {@render icon(sound ? 'sound' : 'muted', 21)}
      </button>
    </div>
    <div class="car"></div>
  {:else}
    <div class="hud">
      <button class="funds" onclick={() => show('Park')} aria-label="Park finances">
        {@render icon('cash')}
        {park.creative ? '∞' : money(park.cash)}
      </button>
      <button onclick={() => show('Guests')} aria-label="Guests">{@render icon('guests')}{park.guests.length}</button>
      <button onclick={() => show('Guests')} aria-label="Guest happiness">{@render icon('mood')}{rating(park)}%</button>
    </div>
    <div class="time">
      <button
        aria-label={speed ? 'Pause' : 'Play'}
        onclick={() => {
          speed = speed ? 0 : 1;
          if (!speed) save(park);
        }}
      >
        {@render icon(speed ? 'pause' : 'play', 20)}
      </button>
      <button
        aria-label="Change game speed"
        class:boost={speed > 1}
        onclick={() => (speed = speed === 1 ? 2 : speed === 2 ? 4 : 1)}
      >
        {speed || 1}×
      </button>
    </div>
    {#if !draft && !erasing}
      <button class="task" onclick={() => show('Goals')}>
        {@render icon('goal', 21)}
        {#if goal && !park.creative}
          {goal.label} <b>{Math.min(goal.value, goal.max)}/{goal.max}</b>
          <i style:width={Math.min(100, (goal.value / goal.max) * 100) + '%'}></i>
        {:else}{park.creative ? 'Creative mode' : 'All goals complete!'}{/if}
      </button>
      <span class="date">{speed ? 'Day ' + day : 'Paused'}</span>
    {/if}
    {#if trouble.length && !draft && !erasing}
      <button class="alert" onclick={() => inspect(trouble[0]!)}>! {trouble.length} offline</button>
    {/if}
    <div class="camera">
      <button aria-label="Zoom in" onclick={() => view?.magnify(1.3)}>{@render icon('plus')}</button>
      <button aria-label="Zoom out" onclick={() => view?.magnify(1 / 1.3)}>{@render icon('minus')}</button>
      <button aria-label="Rotate view" onclick={() => view?.rotate()}>{@render icon('rotate')}</button>
      <button aria-label="Center park" onclick={() => view?.home()}>{@render icon('center')}</button>
    </div>
    {#if draft || erasing}
      <section class="placing">
        {#if draft && draft.k !== 'path'}
          <div class="line"><strong>{draft.name}</strong><b>{park.creative ? 'Free' : money(price)}</b></div>
          <div class="hint" class:warning={!!error}>{error || 'Tap the map to move · Drag to pan'}</div>
          {#if catalog[draft.k].fare && path?.length}
            <label>
              <input type="checkbox" bind:checked={auto} /> Add {path.length} path tiles · {money(path.length * 10)}
            </label>
          {:else if path === null}<p>No route to the gate. Choose another site or clear space.</p>{/if}
          <div class="line">
            <button onclick={close}>Cancel</button>
            <button
              aria-label="Rotate building"
              onclick={() => {
                if (draft) draft = { ...draft, turn: (draft.turn + 1) % 4 };
              }}
            >
              {@render icon('rotate', 21)}
            </button>
            <button class="primary" disabled={!!error} onclick={construct}>Build</button>
          </div>
        {:else}
          <div class="line">
            <strong>{erasing ? 'Tap a path or building to remove' : 'Tap tiles to lay path · $10 each'}</strong><button
              class="primary"
              onclick={close}
            >
              Done
            </button>
          </div>
        {/if}
      </section>
    {:else}
      {#if main}<button class="ride" onclick={() => main && board(main)}>
          {@render icon('camera', 22)} Ride cam
        </button>{/if}
      <nav aria-label="Park tools">{@render menu()}</nav>
    {/if}
  {/if}
  {#if panel}
    <button class="shade" aria-label="Dismiss" onclick={close}></button>
    {#key panel}
      <div class="sheet" role="dialog" aria-label={panel} aria-modal="true">
        <header>
          <h2>
            {panel === 'Manage'
              ? selected?.name
              : panel === 'Coaster'
                ? 'Coaster studio'
                : panel === 'Park'
                  ? 'Park office'
                  : panel}
          </h2>
          <button aria-label="Close" onclick={close}>{@render icon('close')}</button>
        </header>
        <div class="inside">
          {#if panel === 'Build'}
            <div class="tools">{@render menu()}</div>
            <p>
              Tap a ride or guest to inspect it. Drag to pan and pinch to zoom. Twist with two fingers to turn the view.
            </p>
          {:else if panel === 'Coaster'}
            <Editor initial={editor} finish={designed} />
          {:else if categories[panel]}
            {#each categories[panel]! as k}
              {@const c = catalog[k]}
              <button class="choice" onclick={() => place(make(k, 0))}>
                {@render icon(k, 31)}
                <span>
                  {c.name}<small>
                    {c.w} × {c.d}
                    {c.thrill
                      ? ' · Intensity ' + c.thrill + '/10'
                      : c.fare
                        ? ' · ' + money(c.fare) + ' per sale'
                        : ' · Boosts mood near paths'}
                  </small>
                </span>
                <b>{park.creative ? 'Free' : money(c.cost)}</b>
              </button>
            {/each}
          {:else if panel === 'Paths'}
            <button
              class="choice"
              onclick={() => {
                close();
                draft = make('path', -1);
              }}
            >
              {@render icon('path')} Lay paths <b>$10</b>
            </button>
            <button
              class="choice"
              onclick={() => {
                close();
                erasing = true;
              }}
            >
              {@render icon('erase')} Remove <b>60% refund</b>
            </button>
            <p>Connect any edge of a ride or shop to the main entrance. Paths must touch side to side.</p>
          {:else if panel === 'Manage' && selected}
            {@const l = selected}
            {@const c = catalog[l.k]}
            {#if c.fare}
              <div class="line">
                <strong>{@render status(l)}</strong>
                <button onclick={() => change({ ...l, open: !l.open })}>
                  {l.open ? 'Close' : 'Open'}
                  {c.thrill ? 'ride' : 'shop'}
                </button>
              </div>
              {#if net.doors.get(l.id) === undefined}
                <button
                  class="primary"
                  onclick={() => {
                    close();
                    draft = make('path', -1);
                    view?.focus(l.at);
                  }}
                >
                  Lay a path to the entrance
                </button>
              {/if}
              <div class="metrics">
                <span><b>{l.served}</b>Served</span><span><b>{money(l.earned)}</b>Sales</span>
                <span><b>{park.guests.filter((g) => g.target === l.id && g.wait).length}</b>In line</span>
              </div>
              {@render stepper(c.thrill ? 'Ticket' : 'Price', l.price, 25, (n) => change({ ...l, price: n }))}
              <p>Upkeep {money(c.upkeep)} per day{c.thrill ? ' · Condition ' + (100 - l.wear) + '%' : ''}</p>
              {#if l.k === 'coaster'}
                {@const data = stats(l.track, l.roll)}
                <p>{data.length} m long · {data.drop} m drop · Intensity {data.thrill}/10</p>
                <div class="line">
                  <button onclick={() => (panel = 'Coaster')}>Edit track</button>
                  <button class="primary" onclick={() => board(l)}>
                    {@render icon('camera', 22)}
                    {net.live.includes(l) ? 'Ride cam' : 'Test ride'}
                  </button>
                </div>
              {/if}
              {#if l.wear > 0}<button
                  class="choice"
                  onclick={() => {
                    if (change({ ...l, wear: 0 }, 75)) tell('Ride serviced');
                  }}
                >
                  Service ride <b>$75</b>
                </button>{/if}
            {:else}<p>Scenery lifts guest happiness when it borders a connected path.</p>{/if}
            <button class="danger" onclick={() => (panel = 'Remove')}>Remove {l.name}</button>
          {:else if panel === 'Remove' && selected}
            <p>
              Remove {selected.name}{park.creative
                ? ''
                : ' for a ' + money(Math.floor(cost(selected) * 0.6)) + ' refund'}?
            </p>
            <div class="line">
              <button onclick={close}>Cancel</button><button class="danger" onclick={demolish}>Remove</button>
            </div>
          {:else if panel === 'Goals'}
            {#each list as g, i}
              <div class="line objective">
                <strong>
                  {i < park.goal ? '✓ ' : ''}{g.label}<small>
                    {i < park.goal ? 'Complete' : money(g.bonus) + ' reward'}
                  </small>
                </strong>
                <b>{i < park.goal ? g.max : Math.min(g.value, g.max)}/{g.max}</b>
              </div>
            {/each}
            <p>
              {park.creative
                ? 'Creative mode has unlimited funds. Start a budget park for rewards.'
                : 'Finish goals in order to earn cash. Keep building after the last award.'}
            </p>
          {:else if panel === 'Guest' && visitor}
            <h3>Guest #{visitor.id} · {preference(visitor.id)} rides</h3>
            <p>“{visitor.thought}”</p>
            <div class="metrics">
              <span><b>{visitor.mood}%</b>Happy</span><span><b>{clamp(visitor.hunger, 100)}%</b>Hunger</span><span>
                <b>{money(visitor.spent)}</b>Spent
              </span>
            </div>
            <button class="primary" onclick={() => show('Guests')}>All guests</button>
          {:else if panel === 'Guests'}
            <div class="metrics">
              <span><b>{park.visits}</b>Visits</span><span><b>{rating(park)}%</b>Happy</span><span>
                <b>{park.guests.filter((g) => g.hunger > 48).length}</b>Hungry
              </span>
            </div>
            {#if !park.guests.length}<p>
                Open a ride and connect it to the entrance to draw a crowd. High admission prices keep guests away.
              </p>{/if}
            {#each [...park.guests].sort((a, b) => a.mood - b.mood) as g}
              <button
                class="choice"
                onclick={() => {
                  show('Guest');
                  guestId = g.id;
                  view?.focus(g.at);
                }}
              >
                <span>Guest #{g.id}<small>{g.thought}</small></span><b>{g.mood}%</b>
              </button>
            {/each}
          {:else if panel === 'Park'}
            <strong>Day {day} · {park.creative ? 'Creative' : money(park.cash) + ' on hand'}</strong>
            <div class="metrics">
              <span><b>{money(park.income)}</b>Sales</span><span><b>{money(park.expenses)}</b>Upkeep</span><span>
                <b>{money(park.profit)}</b>Last day net
              </span>
            </div>
            {@render stepper('Entry fee', park.entry, 20, (n) => save({ ...park, entry: n }))}
            {@render stepper('Mechanics', park.crew, 6, (n) => save({ ...park, crew: n }), false)}
            <p>
              Each mechanic costs $125 a day and repairs the most worn rides. Total daily upkeep is about {money(
                upkeep(park),
              )}.
            </p>
            <button class="choice" onclick={() => show('Attractions')}>
              Attractions <b>{net.live.length} open</b>
            </button>
            <button class="choice" onclick={() => show('Goals')}>Park goals <b>{park.goal}/{list.length}</b></button>
            <div class="line">
              <button
                onclick={() => {
                  sound = !sound;
                  beep();
                }}
              >
                {@render icon(sound ? 'sound' : 'muted', 19)} Sound {sound ? 'on' : 'off'}
              </button>
              <button onclick={() => show('Guide')}>How to play</button>
            </div>
            <button class="danger" onclick={() => show('New park')}>New park</button>
          {:else if panel === 'Attractions'}
            {#each park.lots.filter((l) => catalog[l.k].fare) as l}
              <button
                class="choice"
                onclick={() => {
                  inspect(l);
                  view?.focus(l.at);
                }}
              >
                {l.name}<b>{@render status(l)}</b>
              </button>
            {:else}<p>Start by adding a ride.</p>{/each}
          {:else if panel === 'Guide'}
            <h3>Explore</h3>
            <p>
              Drag the map to move, pinch to zoom and twist to rotate. Tap a guest for their thoughts or a ride to set
              fares, service it or edit its track.
            </p>
            <h3>Build</h3>
            <p>
              Pick a tool, tap the ground to move the footprint, then build. Rides and stalls need paths to the gate.
              Under Paths you can add tiles or clear sites.
            </p>
            <h3>Run the park</h3>
            <p>
              Keep admission affordable. Mix gentle and intense rides. Hungry visitors need burgers or ice cream. Place
              scenery next to paths and hire mechanics before rides break down.
            </p>
            <p>
              Time pauses while menus are open or you are building. Each day is two minutes at 1×. Your park saves
              automatically.
            </p>
          {:else if panel === 'New park'}
            <p>Starting a new park replaces this park and its progress. This cannot be undone.</p>
            <button class="choice" onclick={() => reset(false)}>Start over with $5,800</button>
            <button class="choice" onclick={() => reset(true)}>Blank park · Unlimited cash</button>
            <button class="primary" onclick={close}>Keep this park</button>
          {/if}
        </div>
      </div>
    {/key}
  {/if}
  {#if message}<div class="notice" role="status">{message}</div>{/if}
</div>
