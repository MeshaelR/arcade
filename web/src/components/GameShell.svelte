<script module lang="ts">
  /**
   * Saved rows the player was already told were discarded. The row stays in storage until the next move, so reopening the
   * same puzzle (or reloading the app) must not toast again. Remembered on this device, newest 50.
   */
  const TOLD_KEY = 'arcade.discardTold';
  function toldBefore(id: string): boolean {
    try {
      return (JSON.parse(localStorage.getItem(TOLD_KEY) ?? '[]') as string[]).includes(id);
    } catch {
      return false;
    }
  }
  function remember(id: string): void {
    try {
      const list = (JSON.parse(localStorage.getItem(TOLD_KEY) ?? '[]') as string[]).filter((x) => x !== id);
      localStorage.setItem(TOLD_KEY, JSON.stringify([...list, id].slice(-50)));
    } catch {
      /* private mode: the toast may repeat, nothing else */
    }
  }
</script>

<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Component } from 'svelte';
  import { incomingWins } from '../../../games/core/merge';
  import type { GameCtx, GameLogic, GameProps } from '../../../games/core/types';
  import { registry } from '../games/registry';
  import Cat from './Cat.svelte';
  import ChallengeSheet from './ChallengeSheet.svelte';
  import GameIcon from './GameIcon.svelte';
  import Icon from './Icon.svelte';
  import { levelsOf } from '../../../games/core/daily';
  import { levelFor } from '../lib/challenge';
  import { fmtTime } from '../lib/format';
  import { haptic } from '../lib/haptics';
  import type { Plan } from '../lib/plan';
  import { readSave } from '../lib/readSave';
  import { playHref } from '../lib/router';
  import { goHome, navigate } from '../lib/router.svelte';
  import { rollSeed, uuid } from '../lib/seed';
  import { afterResult, getSession } from '../lib/session.svelte';
  import type { Session } from '../lib/session.svelte';
  import { copyText, shareText } from '../lib/share';
  import { syncState } from '../lib/sync-state.svelte';
  import { GameTimer } from '../lib/timer';
  import { dayLabel } from '../lib/torontoDate';
  import { toast } from '../lib/toast.svelte';
  import type { ResultOut, SavePayload } from '../lib/types';
  import { ui } from '../lib/ui.svelte';
  import IconButton from './IconButton.svelte';
  import Sheet from './Sheet.svelte';

  // The parent keys this component on plan.key, so the plan never changes during its life.
  let { plan: planProp }: { plan: Plan } = $props();
  const plan = untrack(() => planProp);
  const { meta, mode } = plan;
  const levels = levelsOf(meta);
  const levelLabel = meta.variants.find((v) => v.id === plan.variant)?.label ?? '';

  type AnyLogic = GameLogic<unknown, unknown>;
  /** How long opening a puzzle waits for the first server sync, so a second device sees the other one's progress. */
  const SYNC_WAIT_MS = 1800;
  /** After a wait ran out, opens skip it for this long: the server is unreachable or slow, and waiting again only stalls. */
  const SLOW_SERVER_MS = 60_000;
  const FRESH_SYNC_MS = 5000;
  function shouldWaitForSync(neverOpenedHere: boolean): boolean {
    if (!navigator.onLine || neverOpenedHere) return false;
    if (Date.now() < syncState.slowUntil) return false;
    if (syncState.lastError) return false; // the last attempt failed and none has succeeded since
    return !syncState.lastOkAt || Date.now() - Date.parse(syncState.lastOkAt) > FRESH_SYNC_MS;
  }
  const EPOCH = '1970-01-01T00:00:00.000Z';

  let phase = $state<'loading' | 'ready' | 'error'>('loading');
  let errorMsg = $state('');
  let canRestart = $state(false);
  let boundaryKey = $state(0);
  let Comp = $state.raw<Component<GameProps<unknown, unknown>> | null>(null);
  let puzzle = $state.raw<unknown>(null);
  let gstate = $state.raw<unknown>(null);
  let done = $state(false);
  let solved = $state(false);
  let elapsed = $state(0);
  let infoOpen = $state(false);
  let doneOpen = $state(false);
  let levelOpen = $state(false);
  let hidden = $state(typeof document !== 'undefined' && document.hidden);
  /**
   * A phone turned on its side (about 844 x 390): the boards would shrink to a dot matrix, and the
   * manifest no longer locks orientation, so a phone does turn. The game stays mounted but hidden, the timer waits, and a notice
   * asks for the phone to be turned back.
   * The aspect-ratio clause keeps a portrait phone whose on-screen keyboard shrinks the viewport out of this.
   */
  const SIDEWAYS = '(orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2)';
  let sidewaysRaw = $state(typeof matchMedia === 'function' && matchMedia(SIDEWAYS).matches);
  /** Card tables are played with the phone on its side: no notice, and the timer keeps running. */
  const tableLayout = meta.layout === 'table';
  const sideways = $derived(sidewaysRaw && !tableLayout);
  let stats = $state({ timeMs: 0, moves: 0, hints: 0 });

  let logic: AnyLogic | null = null;
  let session: Session | null = null;
  let timer = $state.raw(new GameTimer());
  /**
   * True once the player has made a move in THIS visit. Only then does the shell write anything back, and
   * only moves advance updatedAt (the last-write-wins clock): glancing at a puzzle never makes a stale
   * copy look like the newest write.
   */
  let moved = false;
  let lastMoveAt = '';

  const ctx: GameCtx = $derived({
    mode,
    day: plan.day,
    seed: plan.seed,
    variant: plan.variant,
    done,
    hint: () => haptic('tap'),
    haptic,
    ...(mode !== 'sandbox' ? { newRandom } : {}),
  });

  const subtitle = $derived(mode === 'daily' ? `Daily · ${dayLabel(plan.day!)}` : mode === 'random' ? `Random #${plan.seed}` : 'Sandbox');

  /** A move happened now: advance the last-write-wins clock (strictly past what was loaded). */
  function stamp(): void {
    let t = Date.now();
    const prev = Date.parse(lastMoveAt);
    if (!Number.isNaN(prev) && t <= prev) t = prev + 1;
    lastMoveAt = new Date(t).toISOString();
    moved = true;
  }

  function payload(): SavePayload {
    const l = logic!;
    const p: SavePayload = {
      state: gstate,
      elapsedMs: timer.elapsed(),
      done,
      genVersion: l.genVersion,
      variant: plan.variant,
      seed: plan.seed,
      updatedAt: lastMoveAt,
    };
    if (done) p.solved = solved;
    const summary = l.summary?.(puzzle, gstate);
    if (summary !== undefined) p.summary = summary;
    return p;
  }

  async function persist(): Promise<void> {
    if (!moved || !session || !logic || phase !== 'ready') return;
    await session.saves.put(plan.key, payload());
  }

  /**
   * The saved row as this build can show it, or null. A row written under an older genVersion goes through the game's
   * migrate() when it has one (see readSave); a row from a newer build, another variant or a state the game refuses is null.
   */
  function readable(saved: SavePayload): SavePayload | null {
    return logic ? (readSave(logic, puzzle, saved, plan.variant)?.payload ?? null) : null;
  }

  function showDone(): void {
    timer.pause();
    elapsed = timer.elapsed();
    let sc = { moves: 0, hints: 0 };
    try {
      sc = logic!.score(puzzle, gstate);
    } catch {
      /* unreadable finished state: the time still stands */
    }
    stats = { timeMs: elapsed, moves: sc.moves, hints: sc.hints };
    doneOpen = true;
  }

  /**
   * Take a readable save (already migrated, see readable) as the live state. A migrated row is NOT written back here:
   * the stored row stays as it was until the player moves, because the higher genVersion would beat (merge.ts rule 1)
   * whatever another device still on the old build writes in the meantime, and merely looking at a puzzle must not
   * decide that. The first move writes the migrated state with the current genVersion and a fresh updatedAt, which
   * is the normal last-write-wins path. A FINISHED migrated puzzle is written back at once (same updatedAt, same time,
   * done and solved untouched): it is final, so nothing can still be lost to it, and without the write the finished
   * row keeps its old genVersion, every later open migrates again, and a device on the old build could roll the
   * tile back to an older unfinished copy.
   */
  function adopt(saved: SavePayload, migrated = false): void {
    gstate = saved.state;
    timer = new GameTimer(saved.elapsedMs);
    done = saved.done;
    solved = !!saved.solved;
    lastMoveAt = saved.updatedAt;
    elapsed = timer.elapsed();
    if (done) showDone();
    if (migrated && done && session) void session.saves.put(plan.key, payload());
  }

  /** Tell the player once per saved row that their progress could not be kept (not on every reopen of the same puzzle). */
  function tellDiscarded(saved: SavePayload): void {
    const id = `${plan.key}@${saved.updatedAt}`;
    if (toldBefore(id)) return;
    remember(id);
    toast(saved.genVersion > (logic?.genVersion ?? 0) ? 'This puzzle was saved by a newer version of Arcade, so it starts over here' : 'This puzzle changed in an update, so it starts over');
  }

  async function load(): Promise<void> {
    try {
      const entry = registry[plan.game];
      if (!entry) throw new Error(`no such game: ${plan.game}`);
      const [lm, cm, s] = await Promise.all([entry.logic(), entry.component(), getSession()]);
      logic = lm.default as AnyLogic;
      session = s;
      puzzle = logic.generate(plan.seed, plan.variant);
      // Ask the server first (briefly), so a second device or a fresh install opens the real state, not an empty one.
      // Only when the wait can pay off: not when the server just failed to answer (a phone away from home, where every
      // open would stall), not when a sync has just succeeded, and not for a random puzzle this device has never opened.
      let saved = await s.saves.get(plan.key);
      if (shouldWaitForSync(mode === 'random' && !saved)) {
        const answered = await Promise.race([s.saves.sync().then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), SYNC_WAIT_MS))]);
        if (!answered) syncState.slowUntil = Date.now() + SLOW_SERVER_MS;
        saved = await s.saves.get(plan.key);
      } else if (navigator.onLine && !syncState.syncing) {
        void s.saves.sync(); // in the background: the adoptNewer effect brings in anything newer while the puzzle is untouched
      }
      gstate = logic.initialState(puzzle);
      timer = new GameTimer(0);
      const read = saved ? readSave(logic, puzzle, saved, plan.variant) : null;
      if (saved && read) {
        adopt(read.payload, read.migrated);
      } else if (saved) {
        console.warn('discarding an unreadable or outdated save for', plan.key);
        tellDiscarded(saved);
      }
      elapsed = timer.elapsed();
      Comp = cm.default as Component<GameProps<unknown, unknown>>;
      canRestart = true;
      phase = 'ready';
      if (!done && mode !== 'sandbox' && logic.isComplete(puzzle, gstate)) {
        await finish(); // saved state is complete but was never marked done (crash between steps)
      }
    } catch (e) {
      console.error(e);
      errorMsg = e instanceof Error ? e.message : String(e);
      phase = 'error';
    }
  }

  // Another device finished or moved on while this puzzle sat open and untouched: take its state.
  $effect(() => {
    void syncState.version;
    if (phase !== 'ready') return;
    untrack(() => void adoptNewer());
  });
  async function adoptNewer(): Promise<void> {
    if (!session || !logic) return;
    const saved = await session.saves.get(plan.key);
    if (!saved || phase !== 'ready' || !logic) return;
    const mine = { updatedAt: lastMoveAt || EPOCH, done, genVersion: logic.genVersion, elapsedMs: timer.elapsed() };
    // A row of an older genVersion competes AS WHAT IT BECOMES under migrate (the current genVersion): compared raw it
    // would always lose to ours (merge.ts rule 1) and a device still on the old build could never hand its progress over.
    const read = readable(saved);
    if (!read) return;
    // A game that can merge (a sandbox whose saves only grow) never ignores the other device: fold its state into
    // ours, so the next move writes the union instead of overwriting what the other device did.
    if (moved && logic.merge && !done && !saved.done) {
      const merged = logic.merge(puzzle, gstate, read.state);
      if (JSON.stringify(merged) !== JSON.stringify(gstate)) gstate = merged;
      if (Date.parse(saved.updatedAt) > Date.parse(lastMoveAt)) lastMoveAt = saved.updatedAt;
      return;
    }
    // after a move of our own only a FINISHED copy from elsewhere overrides us (a finished daily is final)
    if (moved && !(saved.done && !done)) return;
    if (!incomingWins(mine, read)) return;
    adopt(read, read !== saved);
  }

  function update(next: unknown): void {
    if (done || phase !== 'ready' || !logic) return;
    gstate = next;
    stamp();
    if (mode !== 'sandbox' && logic.isComplete(puzzle, next)) {
      void finish();
      return;
    }
    void persist();
  }

  /** Throw away a saved state the game cannot show and start the puzzle over. */
  function restart(): void {
    if (!logic) return;
    gstate = logic.initialState(puzzle);
    timer = new GameTimer(0);
    done = false;
    solved = false;
    doneOpen = false;
    elapsed = 0;
    boundaryKey++;
    if (phase === 'error') phase = 'ready';
    stamp();
    void persist();
  }

  /** The completion sheet opens after the game's own closing animation (meta.completeDelayMs), never under reduced motion. */
  let doneTimer: ReturnType<typeof setTimeout> | undefined;
  function openDoneSheet(): void {
    const delay = meta.completeDelayMs ?? 0;
    const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    clearTimeout(doneTimer);
    if (delay <= 0 || reduced) {
      doneOpen = true;
      return;
    }
    doneTimer = setTimeout(() => (doneOpen = true), delay);
  }

  let finishing = false;
  async function finish(): Promise<void> {
    if (finishing || done || !logic || !session) return;
    finishing = true;
    stamp();
    timer.pause();
    elapsed = timer.elapsed();
    const sc = logic.score(puzzle, gstate);
    solved = sc.solved;
    done = true;
    stats = { timeMs: elapsed, moves: sc.moves, hints: sc.hints };
    const result: ResultOut = {
      id: uuid(),
      player: session.profile.id,
      game: plan.game,
      mode: mode as 'daily' | 'random',
      variant: plan.variant,
      seed: plan.seed,
      genVersion: logic.genVersion,
      day: plan.day ?? null,
      solved: sc.solved,
      timeMs: elapsed,
      moves: sc.moves,
      hints: sc.hints,
      completedAt: new Date().toISOString(),
    };
    haptic(sc.solved ? 'win' : 'err');
    openDoneSheet();
    // Outbox first, then the save: a crash in between only costs a duplicate the server ignores.
    await session.outbox.add(result);
    await persist();
    void afterResult();
  }

  /**
   * One shape for every game: the shell writes the first line (icon, name, variant when the game has several, day or
   * seed) and the link; the game writes only the body. Dailies carry the link too, so whoever reads the text can play.
   */
  function shareBody(): string {
    const l = logic!;
    const body = l.share(puzzle, gstate, { mode, day: plan.day, seed: plan.seed, variant: plan.variant, timeMs: stats.timeMs });
    const variantLabel = meta.variants.length > 1 ? meta.variants.find((v) => v.id === plan.variant)?.label : undefined;
    const when = mode === 'daily' ? plan.day : mode === 'random' ? `#${plan.seed}` : undefined;
    const head = [`${meta.icon} ${meta.name}`, variantLabel, when].filter((x): x is string => !!x).join(' · ');
    const link = mode === 'random' ? linkFor(plan.seed, plan.variant) : location.origin + playHref(plan.game);
    return [head, body, link].join(String.fromCharCode(10));
  }
  const linkFor = (seed: number, variant: string) => location.origin + playHref(plan.game, { seed, variant });

  async function share() {
    const r = await shareText(shareBody());
    if (r === 'copied') toast('Copied to clipboard');
    else if (r === 'failed') toast('Could not share');
  }
  async function copyLink() {
    toast((await copyText(linkFor(plan.seed, plan.variant))) ? 'Link copied' : 'Could not copy');
  }
  function newRandom() {
    infoOpen = false;
    doneOpen = false;
    // a finished puzzle is replaced in history, so Back does not walk through every puzzle played
    navigate(playHref(plan.game, { seed: rollSeed(), variant: nextLevel() }), { replace: done });
  }
  /** Another random puzzle stays at this one's level; after a daily it is the level this player last chose. */
  function nextLevel(): string {
    return mode === 'random' && levels.some((v) => v.id === plan.variant) ? plan.variant : levelFor(meta, session?.profile.id);
  }
  function pickLevel() {
    infoOpen = false;
    doneOpen = false;
    levelOpen = true;
  }
  const home = () => goHome();

  // Timer: runs only while visible, no modal is open, and the puzzle is live.
  $effect(() => {
    if (phase !== 'ready' || done) return;
    if (hidden || sideways || ui.modalCount > 0) timer.pause();
    else timer.resume();
  });

  onMount(() => {
    // the 520 px phone column is lifted while a table game is open (app.css)
    if (tableLayout) document.documentElement.dataset.layout = 'table';
    void load();
    const tick = setInterval(() => {
      if (timer.running) elapsed = timer.elapsed();
    }, 500);
    const vis = () => {
      hidden = document.hidden;
      if (hidden) {
        timer.pause();
        if (moved && !done) void persist();
      }
    };
    const pagehide = () => {
      timer.pause();
      if (moved && !done) void persist();
    };
    const mq = matchMedia(SIDEWAYS);
    const turned = () => (sidewaysRaw = mq.matches);
    mq.addEventListener('change', turned);
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', pagehide);
    return () => {
      if (tableLayout) delete document.documentElement.dataset.layout;
      mq.removeEventListener('change', turned);
      clearInterval(tick);
      clearTimeout(doneTimer);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', pagehide);
      if (moved && !done && phase === 'ready') {
        timer.pause();
        void persist();
      }
    };
  });
</script>

<!--
  The result bar. A card table never changes the height of its stage when a game ends (the table would be re-laid out
  mid-celebration), so for those the bar is just one chip inside the header row: no extra row, no clock repeated.
  Every other game keeps the bar under the header.
-->
{#snippet resultBar()}
  {#if done && phase === 'ready'}
    {#if tableLayout}
      <div class="result-chip" data-testid="result-bar">
        <button type="button" class="chip" onclick={() => (doneOpen = true)} data-testid="show-result">{solved ? '✓ Solved' : 'Missed'}</button>
      </div>
    {:else}
      <div class="sub result" data-testid="result-bar">
        <span>{solved ? '✓ Solved' : 'Missed'} · {fmtTime(stats.timeMs)}</span>
        <span class="spacer"></span>
        <button type="button" class="chip" onclick={() => (doneOpen = true)} data-testid="show-result">Result</button>
      </div>
    {/if}
  {/if}
{/snippet}

<div class="shell" class:table={tableLayout} class:finished={done} data-game={plan.game} data-mode={mode} data-testid="game-shell">
  <!-- one box for the header and its bars: transparent in portrait, one compact row for a table on its side -->
  <div class="top" data-testid="shell-top">
  <header class="hdr">
    <IconButton label="Home" onclick={home} testid="shell-home"><Icon name="home" size="25px" /></IconButton>
    <div class="title">
      <strong><GameIcon game={meta.id} /> {meta.name}</strong>
      <small data-testid="shell-subtitle">{subtitle}</small>
    </div>
    {#if tableLayout}{@render resultBar()}{/if}
    {#if mode !== 'sandbox'}<div class="time" data-testid="shell-timer" aria-label="Elapsed time">{fmtTime(elapsed)}</div>{/if}
    <IconButton label="Puzzle info" onclick={() => (infoOpen = true)} testid="shell-info"><Icon name="help" size="25px" /></IconButton>
  </header>

  {#if mode === 'random'}
    <div class="sub" data-testid="random-bar">
      <span class="seed" data-testid="seed-chip">#{plan.seed}</span>
      {#if meta.variants.length > 1}
        <button type="button" class="chip level" aria-label={`Challenge: ${levelLabel}. Change it`} onclick={pickLevel} data-testid="level-chip"><Icon name="slider" size="18px" /> <span>{levelLabel}</span></button>
      {/if}
      <span class="spacer"></span>
      <button type="button" class="chip" onclick={copyLink} data-testid="copy-link"><Icon name="link" size="18px" /> Copy link</button>
    </div>
  {/if}
  {#if !tableLayout}{@render resultBar()}{/if}
  </div>

  <main class="stage" class:sideways aria-busy={phase === 'loading'}>
    {#if sideways}
      <div class="turn" role="status" data-testid="turn-upright">
        <Cat size="84px" />
        <p><strong>Turn your phone upright</strong></p>
        <p class="muted">The puzzle waits here, and the clock is paused.</p>
      </div>
    {/if}
    {#if phase === 'loading'}
      <p class="note">Loading…</p>
    {:else if phase === 'error'}
      <div class="note">
        <p>Could not open this puzzle.</p>
        <p class="err">{errorMsg}</p>
        <div class="actions">
          {#if canRestart}<button type="button" class="btn primary" onclick={restart} data-testid="restart">Restart this puzzle</button>{/if}
          <button type="button" class="btn" onclick={home}>Home</button>
        </div>
      </div>
    {:else if Comp}
      {#key boundaryKey}
        <svelte:boundary>
          <Comp {puzzle} state={gstate} {update} {ctx} />
          {#snippet failed()}
            <div class="note" data-testid="game-error">
              <p>This puzzle's saved progress could not be shown.</p>
              <div class="actions">
                <button type="button" class="btn primary" onclick={restart} data-testid="restart">Restart this puzzle</button>
                <button type="button" class="btn" onclick={home}>Home</button>
              </div>
            </div>
          {/snippet}
        </svelte:boundary>
      {/key}
    {/if}
  </main>
</div>

<Sheet open={infoOpen} title={`${meta.name}`} onclose={() => (infoOpen = false)} testid="info-sheet">
  <p class="lead">{meta.blurb}</p>
  {#if meta.howTo}
    <ul class="how">
      {#each meta.howTo as line (line)}<li>{line}</li>{/each}
    </ul>
  {/if}
  {#if meta.keys}<p class="blurb keys">{meta.keys}</p>{/if}
  <p class="blurb">
    {#if mode === 'daily'}Today's daily puzzle ({dayLabel(plan.day!)}). Everyone in the house gets the same one.{:else if mode === 'random'}Random puzzle #{plan.seed}. Share the link and the other player gets the same puzzle.{:else}One persistent sandbox. It saves as you go.{/if}
  </p>
  <div class="actions" class:rowed={tableLayout}>
    {#if mode !== 'sandbox'}<button type="button" class="btn block" onclick={newRandom} data-testid="new-random"><Icon name="dice" /> New random puzzle</button>{/if}
    {#if levels.length > 1}<button type="button" class="btn block" onclick={pickLevel} data-testid="change-level"><Icon name="slider" /> Choose the challenge</button>{/if}
    {#if mode === 'random'}<button type="button" class="btn block" onclick={copyLink} data-testid="info-copy-link"><Icon name="link" /> Copy link</button>{/if}
    <button type="button" class="btn block" onclick={home}><Icon name="home" /> Home</button>
  </div>
</Sheet>

<Sheet open={doneOpen} title={solved ? 'Solved!' : 'Missed'} onclose={() => (doneOpen = false)} testid="done-sheet">
  <div class="cat"><Cat mood={solved ? 'cheer' : 'oops'} size="112px" /></div>
  <dl class="stats">
    <div><dt>Time</dt><dd data-testid="done-time">{fmtTime(stats.timeMs)}</dd></div>
    <div><dt>Moves</dt><dd>{stats.moves}</dd></div>
    <div><dt>Hints</dt><dd>{stats.hints}</dd></div>
  </dl>
  {#if mode === 'daily'}<p class="blurb">Your result is on the household board. Come back tomorrow for the next daily.</p>{/if}
  <div class="actions" class:rowed={tableLayout}>
    <button type="button" class="btn primary block" onclick={share} data-testid="share"><Icon name="share" /> Share</button>
    {#if mode !== 'sandbox'}<button type="button" class="btn block" onclick={newRandom} data-testid="done-new-random"><Icon name="dice" /> New random puzzle</button>{/if}
    {#if levels.length > 1 && !tableLayout}<button type="button" class="btn block" onclick={pickLevel} data-testid="done-change-level"><Icon name="slider" /> Choose the challenge</button>{/if}
    <button type="button" class="btn block" onclick={home} data-testid="done-home"><Icon name="home" /> Home</button>
  </div>
</Sheet>

<ChallengeSheet game={levelOpen ? meta : null} current={mode === 'random' ? plan.variant : undefined} onclose={() => (levelOpen = false)} replace={done} />

<style>
  .shell {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    /* the ground takes a breath of the game's own colour */
    --bg: color-mix(in srgb, var(--tint, var(--page)) var(--tint-part), var(--page));
    background: var(--bg);
  }
  .top {
    display: contents;
  }
  .hdr {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 52px;
    padding: calc(2px + var(--sat-hdr)) 6px 2px;
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.15;
  }
  .title strong {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.2rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .title small {
    color: var(--muted);
  }
  /* a card table runs its felt to the screen edges (app.css), so its header and bars keep to the safe area themselves */
  .shell.table .hdr {
    padding-left: calc(6px + var(--sal));
    padding-right: calc(6px + var(--sar));
  }
  .shell.table .sub,
  .shell.table .sub.result {
    padding-left: calc(12px + var(--sal));
    padding-right: calc(12px + var(--sar));
  }
  /* a table's row keeps its height whatever the result chip takes: the subtitle gives way, it never wraps */
  .shell.table .title small {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .time {
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    padding: 0 6px;
  }
  .sub {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: calc(var(--tap) + 8px);
    padding: 4px 12px;
    margin: 0 8px 4px;
    border-radius: var(--radius);
    background: var(--surface);
  }
  .sub.result {
    background: var(--surface-2);
    font-weight: 600;
  }
  .seed {
    font-family: var(--font-mono);
    font-weight: 700;
  }
  .spacer {
    flex: 1;
  }
  .chip {
    min-height: var(--tap);
    padding: 0 12px;
    border-radius: 999px;
    border: 2px solid var(--border);
    background: var(--surface);
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  /* a long level name shortens; it must not squeeze Copy link onto two lines */
  .sub .chip {
    flex: none;
    white-space: nowrap;
  }
  .sub .level {
    flex: 0 1 auto;
    min-width: 0;
  }
  .level span {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .chip:active {
    background: var(--surface-2);
  }
  /* the table's result chip lives in the header row (see resultBar): no box of its own */
  .result-chip {
    display: contents;
  }
  /*
   * A table game (the card games) on a small phone, upright or on its side: header, random-puzzle bar and result chip
   * become ONE row, so the table keeps the height (upright 360x640: 52 px of chrome instead of 106 before the first move).
   * The seed chip (the subtitle says it upright) and Copy link (the info sheet has it) stay out of the row. The same
   * row serves a window up to 600 px wide and a phone turned on its side (same media query as SIDEWAYS above).
   * Wider windows fold it too (a laptop browser window is only about 600 px tall, and two rows of chrome took 53 px of it):
   * there the seed chip stays out (the subtitle says it) and Copy link stays in. Phone games keep the header and the bar under it.
   */
  .shell.table .top {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 52px;
    min-width: 0;
    padding: calc(2px + var(--sat-hdr)) calc(6px + var(--sar)) 2px calc(6px + var(--sal));
    overflow: hidden;
  }
  .shell.table .hdr,
  .shell.table .sub {
    display: contents;
  }
  .shell.table .title {
    order: 1;
    flex: 0 1 auto;
    min-width: 5.5em;
  }
  /* the subtitle already says the seed */
  .shell.table .seed {
    display: none;
  }
  .shell.table .level {
    order: 3;
    min-height: 36px;
    max-width: 140px;
    margin: 0 4px;
  }
  .shell.table [data-testid='copy-link'] {
    order: 4;
    min-height: 36px;
    white-space: nowrap;
  }
  .shell.table .spacer {
    display: block;
    order: 5;
  }
  .shell.table .result-chip .chip {
    order: 3;
    min-height: 34px;
    padding: 0 10px;
    white-space: nowrap;
  }
  /* the clock and the info button always end the row, with or without a bar to push them (a daily has none) */
  .shell.table .time {
    order: 6;
    white-space: nowrap;
    margin-left: auto;
  }
  .shell.table .top :global([data-testid='shell-info']) {
    order: 7;
  }
  @media (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2), (max-width: 600px) {
    /* upright and finished there is no room for the level button as well as the title, and nothing to pick for */
    .shell.table.finished .level {
      display: none;
    }
    .shell.table .title {
      flex: 1;
    }
    .shell.table [data-testid='copy-link'],
    .shell.table .spacer {
      display: none;
    }
    .shell.table .level {
      max-width: 120px;
    }
  }
  /* on its side the row is 44 px, and the title gives way before anything else does */
  @media (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2) {
    .shell.table .top {
      height: 44px;
      min-height: 0;
      gap: 6px;
      padding: 0 calc(6px + var(--sar)) 0 calc(6px + var(--sal));
    }
    .shell.table .title {
      flex: 0 1 auto;
      flex-direction: row;
      align-items: baseline;
      gap: 8px;
      min-width: 5.5em;
    }
    .shell.table .title strong {
      font-size: 1rem;
      flex: 0 1 auto;
      min-width: 3em;
    }
    .shell.table .title small {
      flex: 0 100 auto;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* the seed chip says it already */
    .shell.table[data-mode='random'] .title small {
      display: none;
    }
    .shell.table .seed {
      display: block;
      order: 2;
      white-space: nowrap;
    }
    .shell.table .level,
    .shell.table.finished .level {
      display: inline-flex;
      margin: 0;
      min-height: 34px;
    }
    .shell.table .time {
      padding: 0 4px;
    }
  }
  .stage {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  /* sideways: the game (and its loading/error notes) stay mounted but out of sight; only the notice shows */
  .stage.sideways > :global(*:not(.turn)) {
    display: none;
  }
  .turn {
    margin: auto;
    padding: 12px 24px;
    text-align: center;
  }
  .turn p {
    margin: 4px 0;
  }
  .turn :global(svg) {
    margin: 0 auto;
  }
  .lead {
    margin: 0 0 10px;
    font-size: 1.05rem;
  }
  .how {
    margin: 0 0 12px;
    padding: 0;
    list-style: none;
    display: grid;
    gap: 7px;
  }
  .how li {
    position: relative;
    padding-left: 22px;
  }
  .how li::before {
    content: '';
    position: absolute;
    left: 3px;
    top: 0.42em;
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--near);
  }
  .keys {
    display: none;
  }
  @media (pointer: fine) {
    .keys {
      display: block;
    }
  }
  .cat {
    float: right;
    margin: -52px 0 -10px 12px;
  }
  .muted {
    color: var(--muted);
  }
  .note {
    margin: auto;
    text-align: center;
    color: var(--muted);
    padding: 24px;
  }
  .err {
    font-family: var(--font-mono);
    font-size: 0.8rem;
    word-break: break-word;
  }
  .blurb {
    margin: 0 0 12px;
    color: var(--muted);
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 8px;
  }
  .stats {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
    margin: 0 0 12px;
    text-align: center;
    clear: both;
  }
  .stats div {
    background: var(--surface-2);
    border-radius: var(--radius);
    padding: 10px 4px;
  }
  dt {
    font-size: 0.85rem;
    color: var(--muted);
  }
  dd {
    margin: 2px 0 0;
    font-family: var(--font-display);
    font-size: 1.5rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  /* a table on its side has little height: the sheet's buttons stand in one row, and the stats are slimmer */
  @media (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2) {
    .actions.rowed {
      display: grid;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      margin-top: 4px;
    }
    .actions.rowed .btn {
      padding: 0 8px;
      line-height: 1.15;
      text-align: center;
    }
    .stats {
      margin-bottom: 8px;
    }
    .stats div {
      padding: 6px 4px;
    }
    .blurb {
      margin-bottom: 8px;
    }
    .cat {
      display: none;
    }
  }
</style>
