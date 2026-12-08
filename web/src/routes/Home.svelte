<script lang="ts">
  import { ALL_GAME_META, GAME_META } from '../../../games/meta';
  import type { GameMeta } from '../../../games/core/types';
  import Avatar from '../components/Avatar.svelte';
  import AppHeader from '../components/AppHeader.svelte';
  import { board } from '../lib/board.svelte';
  import { fmtTime } from '../lib/format';
  import { profile } from '../lib/profile.svelte';
  import { playHref } from '../lib/router';
  import { navigate } from '../lib/router.svelte';
  import { rollSeed } from '../lib/seed';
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

  const byKey = $derived(new Map(saves.map((s) => [s.key, s.payload])));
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

  const streakOf = (id: string) => mine?.games[id]?.streak ?? 0;

  const cont = $derived(
    saves
      .filter(({ key, payload }) => {
        if (payload.done) return false;
        const [game, kind] = key.split(':');
        if (!games.some((m) => m.id === game)) return false;
        return kind === 'sandbox' || kind === 'random' || key === dailyKey(game!, day);
      })
      .sort((a, b) => Date.parse(b.payload.updatedAt) - Date.parse(a.payload.updatedAt))
      .slice(0, 4)
      .map(({ key, payload }) => {
        const [game, kind] = key.split(':') as [string, string];
        const m = games.find((g) => g.id === game)!;
        const href = kind === 'random' ? playHref(game, { seed: payload.seed, variant: payload.variant }) : playHref(game);
        const label = kind === 'daily' ? 'Daily' : kind === 'random' ? `#${payload.seed}` : (payload.summary ?? 'Sandbox');
        return { key, m, href, label };
      }),
  );

  function randomPuzzle(g: GameMeta) {
    navigate(playHref(g.id, { seed: rollSeed(), variant: g.dailyVariant }));
  }

  function cell(c: BoardCell | undefined, g: GameMeta): string {
    if (!c) return '–';
    if (g.kind === 'sandbox') return c.summary ?? '–';
    if (c.daily) return c.daily.solved ? `✓ ${fmtTime(c.daily.timeMs)}` : '✗';
    return c.inProgress ? 'Playing' : '–';
  }
</script>

<AppHeader title="Arcade">
  {#snippet right()}
    <a class="gear" href="/about" aria-label="Settings" data-testid="settings-link">⚙</a>
    <Avatar />
  {/snippet}
</AppHeader>

<div class="page">
  {#if cont.length}
    <section aria-label="Continue">
      <h2>Continue</h2>
      <div class="cont" data-testid="continue-row">
        {#each cont as c (c.key)}
          <a class="chip" href={c.href} data-testid={`continue-${c.key}`}>{c.m.icon} {c.m.name} <small>{c.label}</small></a>
        {/each}
      </div>
    </section>
  {/if}

  <section aria-label="Games">
    <h2>Today <small>{dayLabel(day)}</small></h2>
    <div class="grid" data-testid="tiles">
      {#each games as g (g.id)}
        {@const st = status(g)}
        {@const streak = g.kind === 'sandbox' ? 0 : streakOf(g.id)}
        <div class="tile" data-testid={`tile-${g.id}`}>
          <a class="main" href={playHref(g.id)} data-testid={`play-${g.id}`}>
            <span class="icon" aria-hidden="true">{g.icon}</span>
            <span class="name">{g.name}</span>
            <span class="status {st.cls}" data-testid={`status-${g.id}`}>{st.text}</span>
            {#if streak > 0}<span class="streak" data-testid={`streak-${g.id}`} title="Day streak">🔥 {streak}</span>{/if}
          </a>
          {#if g.kind === 'puzzle'}
            <button type="button" class="rnd" onclick={() => randomPuzzle(g)} data-testid={`random-${g.id}`}>🎲 Random</button>
          {:else}
            <span class="rnd note">♾ Play any time</span>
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
      <div class="wrap">
        <table data-testid="board-table">
          <thead>
            <tr>
              <th scope="col"><span class="sr-only">Game</span></th>
              {#each board.data.players as p (p.id)}
                <th scope="col" class:me={p.id === profile.current?.id} data-testid={`board-player-${p.name}`}>{p.name}{#if p.id === profile.current?.id}{' '}<small>(you)</small>{/if}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each games as g (g.id)}
              <tr>
                <th scope="row"><span aria-hidden="true">{g.icon}</span> {g.name}</th>
                {#each board.data.players as p (p.id)}
                  {@const c = p.games[g.id]}
                  <td class:me={p.id === profile.current?.id} data-testid={`board-${p.name}-${g.id}`}>
                    <span class="val">{cell(c, g)}</span>{#if c && c.streak > 0}<span class="fl">🔥{c.streak}</span>{/if}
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

<style>
  section {
    margin-bottom: 20px;
  }
  h2 {
    margin: 8px 0;
    font-size: 1rem;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  h2 small {
    text-transform: none;
    letter-spacing: 0;
    font-weight: 400;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 10px;
  }
  .tile {
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .main {
    position: relative;
    flex: 1;
    min-height: 104px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    text-decoration: none;
  }
  .icon {
    font-size: 1.9rem;
    line-height: 1.1;
  }
  .name {
    font-weight: 700;
  }
  .status {
    font-size: 0.9rem;
    color: var(--muted);
  }
  .status.ok {
    color: var(--ok-text);
    font-weight: 700;
  }
  .status.prog {
    color: var(--accent);
    font-weight: 600;
  }
  .status.miss {
    color: var(--danger);
  }
  .streak {
    position: absolute;
    top: 10px;
    right: 10px;
    font-weight: 700;
    font-size: 0.9rem;
  }
  .rnd {
    min-height: var(--tap);
    border: 0;
    border-top: 1px solid var(--border);
    background: var(--surface-2);
    font-size: 0.9rem;
    font-weight: 600;
  }
  .rnd.note {
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    font-weight: 500;
  }
  .cont {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding-bottom: 4px;
  }
  .chip {
    flex: none;
    min-height: var(--tap);
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0 14px;
    border-radius: 999px;
    background: var(--surface);
    border: 1px solid var(--border);
    text-decoration: none;
    font-weight: 600;
  }
  .chip small {
    color: var(--muted);
    font-weight: 400;
  }
  .gear {
    width: var(--tap);
    height: var(--tap);
    display: grid;
    place-items: center;
    font-size: 1.4rem;
    text-decoration: none;
    color: var(--muted);
  }
  .wrap {
    overflow-x: auto;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius);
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
  .fl {
    margin-left: 6px;
    font-size: 0.85rem;
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
  }
</style>
