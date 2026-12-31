<script lang="ts">
  import { ALL_GAME_META, GAME_META, getMeta } from '../../../games/meta';
  import type { GameMeta } from '../../../games/core/types';
  import Avatar from '../components/Avatar.svelte';
  import ChallengeSheet from '../components/ChallengeSheet.svelte';
  import AppHeader from '../components/AppHeader.svelte';
  import GameIcon from '../components/GameIcon.svelte';
  import Icon from '../components/Icon.svelte';
  import Nook from '../components/Nook.svelte';
  import { registry } from '../games/registry';
  import { board } from '../lib/board.svelte';
  import { fmtTime } from '../lib/format';
  import { profile } from '../lib/profile.svelte';
  import { readSave } from '../lib/readSave';
  import { playHref } from '../lib/router';
  import { getSession, sessionState } from '../lib/session.svelte';
  import { syncState } from '../lib/sync-state.svelte';
  import { today } from '../lib/today.svelte';
  import { dayLabel } from '../lib/torontoDate';
  import type { BoardCell, SavePayload } from '../lib/types';
  import { dailyKey, sandboxKey } from '../lib/types';

  // Reactive: it moves when midnight passes while the app stays open (see startLifecycle).
  const day = $derived(today.day);
  // Fixture games (the shell's own e2e game) are hidden from people; the test suite switches them on.
  const showFixtures = (() => {
    try {
      return localStorage.getItem('arcade.demo') === '1';
    } catch {
      return false;
    }
  })();
  const games = showFixtures ? ALL_GAME_META : GAME_META;
  let saves = $state.raw<{ key: string; payload: SavePayload }[]>([]);

  // Re-read the local saves whenever sync or a profile switch changes them.
  $effect(() => {
    void syncState.version;
    void sessionState.openedFor;
    const me = profile.current?.id;
    void (async () => {
      try {
        const s = await getSession();
        const list = await s.saves.list();
        if (profile.current?.id === me) saves = list;
      } catch {
        saves = [];
      }
    })();
  });

  /**
   * Saves of another genVersion that the game cannot read (no migrate, or it refuses the state) are not progress: the tile
   * says Not started and the Continue row leaves them out, which is exactly what opening the puzzle will do (GameShell
   * discards them). A save of the CURRENT genVersion needs no check, so this only loads a game's logic when its row differs.
   * Until the check has run the row counts as readable, so the common case never flickers.
   */
  let unreadable = $state.raw<ReadonlySet<string>>(new Set());
  const verdicts = new Map<string, boolean>(); // key@updatedAt@genVersion -> readable
  $effect(() => {
    const list = saves;
    const todayKey = (g: string) => dailyKey(g, day);
    void (async () => {
      const bad = new Set<string>();
      for (const { key, payload } of list) {
        const game = key.split(':')[0]!;
        const kind = key.split(':')[1];
        const shown = key === todayKey(game) || kind === 'sandbox' || (kind === 'random' && !payload.done);
        const entry = registry[game];
        if (!shown || !entry) continue;
        const id = `${key}@${payload.updatedAt}@${payload.genVersion}`;
        let ok = verdicts.get(id);
        if (ok === undefined) {
          try {
            const logic = (await entry.logic()).default;
            ok = payload.genVersion === logic.genVersion || readSave(logic, logic.generate(payload.seed, payload.variant), payload, payload.variant) !== null;
          } catch {
            ok = false;
          }
          verdicts.set(id, ok);
        }
        if (!ok) bad.add(key);
      }
      if (bad.size !== unreadable.size || [...bad].some((k) => !unreadable.has(k))) unreadable = bad;
    })();
  });

  const byKey = $derived(new Map(saves.filter((s) => !unreadable.has(s.key)).map((s) => [s.key, s.payload])));
  const mine = $derived(board.data?.players.find((p) => p.id === profile.current?.id));

  function status(g: GameMeta): { text: string; cls: string } {
    if (g.kind === 'sandbox') {
      const p = byKey.get(sandboxKey(g.id));
      return { text: p?.summary ?? mine?.games[g.id]?.summary ?? 'Not started', cls: p ? 'prog' : '' };
    }
    const p = byKey.get(dailyKey(g.id, day));
    if (!p) return { text: 'Not started', cls: '' };
    if (!p.done) return { text: 'In progress', cls: 'prog' };
    return p.solved === false ? { text: 'Missed', cls: 'miss' } : { text: `✓ ${fmtTime(p.elapsedMs)}`, cls: 'ok' };
  }

  // The viewer's own column first, then the others in the order they joined: on a phone "you" is never off-screen.
  const columns = $derived(
    board.data ? [...board.data.players].sort((a, b) => Number(b.id === profile.current?.id) - Number(a.id === profile.current?.id)) : [],
  );

  // The hero: a greeting, and one bead per daily, filled as they are finished.
  const hour = new Date().getHours();
  const greeting = (() => {
    const h = hour;
    return h < 5 ? 'Still up' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  })();
  const dailies = $derived(games.filter((g) => g.kind === 'puzzle' && !g.hidden));
  const beads = $derived(dailies.map((g) => ({ id: g.id, done: byKey.get(dailyKey(g.id, day))?.done === true })));
  const doneToday = $derived(beads.filter((b) => b.done).length);

  const streakOf = (id: string) => mine?.games[id]?.streak ?? 0;

  /** Random puzzles stay on the Continue row for this long after the last move, and only the latest few. */
  const RANDOM_CHIP_MS = 7 * 86_400_000;
  const RANDOM_CHIPS = 3;
  const touched = (p: SavePayload): number => Date.parse(p.updatedAt);

  // Today's unfinished dailies first (they are the point of the app), then the last few random puzzles. Alchemy is a
  // sandbox that is never done and already has its own tile, so it never appears here.
  const cont = $derived.by(() => {
    const open = saves
      .map(({ key, payload }) => ({ key, payload, game: key.split(':')[0]!, kind: key.split(':')[1]! }))
      .filter((s) => !s.payload.done && !unreadable.has(s.key) && games.some((m) => m.id === s.game) && getMeta(s.game)?.kind === 'puzzle');
    const newest = (a: { payload: SavePayload }, b: { payload: SavePayload }) => touched(b.payload) - touched(a.payload);
    const dailies = open.filter((s) => s.key === dailyKey(s.game, day)).sort(newest);
    const cutoff = Date.now() - RANDOM_CHIP_MS;
    const randoms = open
      .filter((s) => s.kind === 'random' && touched(s.payload) >= cutoff)
      .sort(newest)
      .slice(0, RANDOM_CHIPS);
    return [...dailies, ...randoms].map(({ key, payload, game, kind }) => {
      const m = games.find((g) => g.id === game)!;
      const href = kind === 'random' ? playHref(game, { seed: payload.seed, variant: payload.variant }) : playHref(game);
      const variant = m.variants.length > 1 ? m.variants.find((v) => v.id === payload.variant)?.label : undefined;
      const label = kind === 'daily' ? 'Daily' : `${variant ? `${variant} ` : ''}#${payload.seed}`;
      return { key, m, href, label };
    });
  });

  /** The game whose Random button was pressed: the sheet asks for the level, then starts a puzzle. */
  let choosing = $state<GameMeta | null>(null);

  function cell(c: BoardCell | undefined, g: GameMeta): string {
    if (!c) return '–';
    if (g.kind === 'sandbox') return c.summary ?? '–';
    if (c.daily) return c.daily.solved ? `✓ ${fmtTime(c.daily.timeMs)}` : 'Missed';
    return c.inProgress ? 'Playing' : '–';
  }
</script>

<AppHeader title="Arcade">
  {#snippet right()}
    <a class="gear" href="/about" aria-label="Settings" data-testid="settings-link"><Icon name="gear" size="26px" /></a>
    <Avatar />
  {/snippet}
</AppHeader>

<div class="page">
  <section class="hero" aria-label="Today at a glance">
    <div class="scene"><Nook night={hour < 6 || hour >= 18} /></div>
    <div class="hello">
      <p class="greet">{greeting},<br /><b>{profile.current?.name}</b></p>
      <p class="tally" data-testid="daily-tally">{doneToday === dailies.length ? 'All done today!' : `${doneToday} of ${dailies.length} dailies done`}</p>
      <div class="beads" aria-hidden="true">
        {#each beads as b (b.id)}<i class:on={b.done}></i>{/each}
      </div>
    </div>
  </section>

  {#if cont.length}
    <section aria-label="Continue">
      <h2>Continue</h2>
      <div class="cont" data-testid="continue-row">
        {#each cont as c (c.key)}
          <a class="chip" href={c.href} data-game={c.m.id} data-testid={`continue-${c.key}`}><GameIcon game={c.m.id} size="30px" /> {c.m.name} <small>{c.label}</small></a>
        {/each}
      </div>
    </section>
  {/if}

  <section aria-label="Games">
    <h2>Today's puzzles <small>{dayLabel(day)}</small></h2>
    <div class="grid" data-testid="tiles">
      {#each games as g (g.id)}
        {@const st = status(g)}
        {@const streak = g.kind === 'sandbox' ? 0 : streakOf(g.id)}
        <div class="tile" data-game={g.id} data-testid={`tile-${g.id}`}>
          <a class="main" href={playHref(g.id)} data-testid={`play-${g.id}`}>
            <GameIcon game={g.id} size="52px" />
            <span class="name">{g.name}</span>
            <span class="line">
              <span class="status {st.cls}" data-testid={`status-${g.id}`}>{st.text}</span>
              {#if streak > 0}<span class="streak" data-testid={`streak-${g.id}`} title="Day streak"><Icon name="flame" size="15px" weight={2.6} />{streak}</span>{/if}
            </span>
          </a>
          {#if g.kind === 'puzzle'}
            <button type="button" class="rnd" aria-label={`Random ${g.name}`} onclick={() => (choosing = g)} data-testid={`random-${g.id}`}><Icon name="dice" size="18px" /> Random</button>
          {:else}
            <span class="rnd note"><Icon name="loop" size="18px" /> Endless</span>
          {/if}
        </div>
      {/each}
    </div>
  </section>

  <section aria-label="Household board" data-testid="board">
    <h2>Household <small>{board.data ? dayLabel(board.data.date) : ''}</small></h2>
    {#if !board.data}
      <p class="muted">{board.loading ? 'Loading…' : 'The board appears once you are online.'}</p>
    {:else}
      {#if board.offline}<p class="muted small">Offline: showing the last saved board.</p>{/if}
      <!-- a scroll container must take the keyboard (arrow keys) -->
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <div class="wrap" data-testid="board-scroll" role="region" aria-label="Household results, scrolls sideways" tabindex="0">
        <table data-testid="board-table">
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Game</span></th>
              {#each columns as p (p.id)}
                <th scope="col" class:me={p.id === profile.current?.id} data-testid={`board-player-${p.name}`} title={p.name}>
                  <span class="pn">{p.name}</span>{#if p.id === profile.current?.id}{' '}<small>(you)</small>{/if}
                </th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each games as g (g.id)}
              <tr>
                <th scope="row"><GameIcon game={g.id} size="28px" /><span class="gname"> {g.name}</span></th>
                {#each columns as p (p.id)}
                  {@const c = p.games[g.id]}
                  <td class:me={p.id === profile.current?.id} data-testid={`board-${p.name}-${g.id}`}>
                    <span class="val" class:done={c?.daily?.solved}>{cell(c, g)}</span>{#if c && c.streak > 0}<span class="fl"><Icon name="flame" size="14px" weight={2.6} />{c.streak}</span>{/if}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </section>
</div>

<ChallengeSheet game={choosing} onclose={() => (choosing = null)} />

<style>
  section {
    margin-bottom: 20px;
  }
  h2 {
    margin: 12px 2px 10px;
    font-size: 1.3rem;
    line-height: 1.15;
  }
  h2 small {
    margin-left: 4px;
    font-family: var(--font);
    font-size: 0.9rem;
    font-weight: 600;
    color: var(--muted);
  }
  .hero {
    position: relative;
    height: 132px;
    margin: 2px 0 14px;
    border-radius: 26px;
    background: var(--wall);
    overflow: hidden;
  }
  .scene {
    position: absolute;
    right: 0;
    top: 0;
    bottom: 0;
    width: 200px;
  }
  .hello {
    position: relative;
    height: 100%;
    width: calc(100% - 158px);
    padding: 13px 0 13px 16px;
    display: flex;
    flex-direction: column;
  }
  .hello p {
    margin: 0;
  }
  .greet {
    font-family: var(--font-display);
    font-weight: 500;
    font-size: 1.15rem;
    line-height: 1.15;
  }
  .greet b {
    display: block;
    font-weight: 600;
    font-size: 1.5rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .greet br {
    display: none;
  }
  .hello .tally {
    margin-top: auto;
    font-size: 0.9rem;
    font-weight: 700;
    line-height: 1.2;
  }
  .beads {
    display: flex;
    gap: 5px;
    margin-top: 7px;
  }
  .beads i {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--text) 45%, transparent);
  }
  .beads i.on {
    border-color: var(--ok);
    background: var(--ok);
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .tile {
    position: relative;
    display: flex;
    flex-direction: column;
    background: var(--tint, var(--surface));
    border-radius: 24px;
    box-shadow: 0 4px 0 color-mix(in srgb, var(--tint, var(--surface)) 82%, #5a2f20);
    transition: transform 0.12s ease-out;
  }
  @media (hover: hover) {
    .tile:hover {
      transform: translateY(-2px);
    }
  }
  .main {
    flex: 1;
    min-height: 128px;
    padding: 10px 12px 11px;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    border-radius: 24px;
    text-decoration: none;
  }
  .main:active {
    background: color-mix(in srgb, var(--text) 6%, transparent);
  }
  .name {
    margin-top: 7px;
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.18rem;
    line-height: 1.15;
  }
  .status {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.92rem;
    font-weight: 600;
    line-height: 1.35;
    color: var(--text);
  }
  .line {
    max-width: 100%;
    min-height: 25px;
    margin-top: 2px;
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .status.ok,
  .status.prog,
  .status.miss {
    padding: 1px 10px;
    border-radius: 999px;
    background: var(--surface);
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
  .status.ok {
    background: var(--ok);
    color: var(--ok-ink);
  }
  .status.prog {
    color: var(--accent);
  }
  .status.miss {
    color: var(--danger);
  }
  .streak {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    font-weight: 800;
    font-size: 0.92rem;
  }
  .rnd {
    position: absolute;
    top: 8px;
    right: 8px;
    min-height: var(--tap);
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    padding: 0 11px;
    border: 0;
    border-radius: 17px;
    background: color-mix(in srgb, var(--surface) 72%, transparent);
    font-size: 0.88rem;
    font-weight: 700;
  }
  button.rnd:active {
    background: var(--surface);
  }
  .rnd.note {
    background: none;
    font-weight: 600;
  }
  /* a narrow phone: the word stays, its little picture goes, so the pill keeps clear of the character */
  @media (max-width: 379px) {
    .rnd {
      padding: 0 12px;
    }
    .rnd :global(svg) {
      display: none;
    }
  }
  .cont {
    display: flex;
    gap: 10px;
    margin: 0 -16px;
    padding: 0 16px 6px;
    overflow-x: auto;
    scrollbar-width: none;
  }
  .chip {
    flex: none;
    min-height: 52px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0 18px 0 12px;
    border-radius: 999px;
    background: var(--tint, var(--surface));
    text-decoration: none;
    font-weight: 700;
  }
  .chip small {
    font-size: 0.88rem;
    font-weight: 600;
  }
  .gear {
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    border-radius: 50%;
    text-decoration: none;
    color: var(--muted);
  }
  .wrap {
    overflow-x: auto;
    border: 2px solid var(--border);
    border-radius: 22px;
    /* scroll shadows: a soft edge appears on the side that has more columns hidden beyond it */
    background:
      linear-gradient(to right, var(--surface) 30%, transparent) left center / 24px 100% no-repeat local,
      linear-gradient(to left, var(--surface) 30%, transparent) right center / 24px 100% no-repeat local,
      radial-gradient(farthest-side at 0 50%, rgb(94 56 38 / 0.3), transparent) left center / 10px 100% no-repeat scroll,
      radial-gradient(farthest-side at 100% 50%, rgb(94 56 38 / 0.3), transparent) right center / 10px 100% no-repeat scroll,
      var(--surface);
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9rem;
  }
  th,
  td {
    padding: 8px 10px;
    text-align: left;
    border-bottom: 1px solid var(--border);
    vertical-align: middle;
    white-space: nowrap; /* "✓ 0:04 🔥1" is one line, always */
  }
  .fl {
    white-space: nowrap;
  }
  .pn {
    display: inline-block;
    max-width: 9ch;
    overflow: hidden;
    text-overflow: ellipsis;
    vertical-align: bottom;
  }
  /* the game column stays put while the players scroll under it */
  th:first-child {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--surface);
    box-shadow: 1px 0 0 var(--border);
  }
  @media (max-width: 479px) {
    .gname {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
    }
    tbody th {
      text-align: center;
      font-size: 1.15rem;
    }
  }
  tbody tr:last-child > * {
    border-bottom: 0;
  }
  thead th {
    font-size: 0.85rem;
    white-space: nowrap;
  }
  thead th.me,
  td.me {
    background: color-mix(in srgb, var(--accent) 10%, transparent);
  }
  th small {
    font-weight: 400;
    color: var(--muted);
  }
  tbody th {
    font-weight: 600;
    white-space: nowrap;
  }
  .val {
    font-variant-numeric: tabular-nums;
  }
  .val.done {
    color: var(--ok-text);
    font-weight: 800;
  }
  .fl {
    margin-left: 7px;
    font-size: 0.85rem;
    font-weight: 700;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
  }
</style>
