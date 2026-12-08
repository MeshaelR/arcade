<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import type { Component } from 'svelte';
  import type { GameCtx, GameLogic, GameProps } from '../../../games/core/types';
  import { registry } from '../games/registry';
  import { fmtTime } from '../lib/format';
  import { haptic } from '../lib/haptics';
  import type { Plan } from '../lib/plan';
  import { playHref } from '../lib/router';
  import { navigate } from '../lib/router.svelte';
  import { rollSeed, uuid } from '../lib/seed';
  import { afterResult, getSession } from '../lib/session.svelte';
  import type { Session } from '../lib/session.svelte';
  import { copyText, shareText } from '../lib/share';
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

  type AnyLogic = GameLogic<unknown, unknown>;
  let phase = $state<'loading' | 'ready' | 'error'>('loading');
  let errorMsg = $state('');
  let Comp = $state.raw<Component<GameProps<unknown, unknown>> | null>(null);
  let puzzle = $state.raw<unknown>(null);
  let gstate = $state.raw<unknown>(null);
  let done = $state(false);
  let solved = $state(false);
  let elapsed = $state(0);
  let infoOpen = $state(false);
  let doneOpen = $state(false);
  let hidden = $state(typeof document !== 'undefined' && document.hidden);
  let stats = $state({ timeMs: 0, moves: 0, hints: 0 });

  let logic: AnyLogic | null = null;
  let session: Session | null = null;
  let timer = new GameTimer();
  let touched = false;

  const ctx: GameCtx = $derived({
    mode,
    day: plan.day,
    seed: plan.seed,
    variant: plan.variant,
    done,
    hint: () => haptic('tap'),
    haptic,
  });

  const subtitle = $derived(mode === 'daily' ? `Daily · ${dayLabel(plan.day!)}` : mode === 'random' ? `Random #${plan.seed}` : 'Sandbox');

  function payload(): SavePayload {
    const l = logic!;
    const p: SavePayload = {
      state: gstate,
      elapsedMs: timer.elapsed(),
      done,
      genVersion: l.genVersion,
      variant: plan.variant,
      seed: plan.seed,
      updatedAt: new Date().toISOString(),
    };
    if (done) p.solved = solved;
    const summary = l.summary?.(puzzle, gstate);
    if (summary !== undefined) p.summary = summary;
    return p;
  }

  async function persist(): Promise<void> {
    if (!session || !logic || phase !== 'ready') return;
    await session.saves.put(plan.key, payload());
  }

  async function load(): Promise<void> {
    try {
      const entry = registry[plan.game];
      if (!entry) throw new Error(`no such game: ${plan.game}`);
      const [lm, cm, s] = await Promise.all([entry.logic(), entry.component(), getSession()]);
      logic = lm.default as AnyLogic;
      session = s;
      puzzle = logic.generate(plan.seed, plan.variant);
      const saved = await s.saves.get(plan.key);
      if (saved && saved.genVersion === logic.genVersion && saved.variant === plan.variant) {
        gstate = saved.state;
        timer = new GameTimer(saved.elapsedMs);
        done = saved.done;
        solved = !!saved.solved;
        touched = true;
      } else {
        gstate = logic.initialState(puzzle);
        timer = new GameTimer(0);
      }
      elapsed = timer.elapsed();
      Comp = cm.default as Component<GameProps<unknown, unknown>>;
      phase = 'ready';
      if (done) {
        const sc = logic.score(puzzle, gstate);
        stats = { timeMs: elapsed, moves: sc.moves, hints: sc.hints };
        doneOpen = true;
      } else if (mode !== 'sandbox' && logic.isComplete(puzzle, gstate)) {
        await finish(); // saved state is complete but was never marked done (crash between steps)
      }
    } catch (e) {
      console.error(e);
      errorMsg = e instanceof Error ? e.message : String(e);
      phase = 'error';
    }
  }

  function update(next: unknown): void {
    if (done || phase !== 'ready' || !logic) return;
    gstate = next;
    touched = true;
    if (mode !== 'sandbox' && logic.isComplete(puzzle, next)) {
      void finish();
      return;
    }
    void persist();
  }

  let finishing = false;
  async function finish(): Promise<void> {
    if (finishing || done || !logic || !session) return;
    finishing = true;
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
    doneOpen = true;
    // Outbox first, then the save: a crash in between only costs a duplicate the server ignores.
    await session.outbox.add(result);
    await persist();
    void afterResult();
  }

  function shareBody(): string {
    const l = logic!;
    let text = l.share(puzzle, gstate, { mode, day: plan.day, seed: plan.seed, variant: plan.variant, timeMs: stats.timeMs });
    if (mode === 'random') text += `\n${linkFor(plan.seed, plan.variant)}`;
    return text;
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
    navigate(playHref(plan.game, { seed: rollSeed(), variant: plan.variant }));
  }
  function setVariant(v: string) {
    navigate(playHref(plan.game, { seed: plan.seed, variant: v }), { replace: true });
  }
  const home = () => navigate('/');

  // Timer: runs only while visible, no modal is open, and the puzzle is live.
  $effect(() => {
    if (phase !== 'ready' || done) return;
    if (hidden || ui.modalCount > 0) timer.pause();
    else timer.resume();
  });

  onMount(() => {
    void load();
    const tick = setInterval(() => {
      if (timer.running) elapsed = timer.elapsed();
    }, 500);
    const vis = () => {
      hidden = document.hidden;
      if (hidden) {
        timer.pause();
        if (touched && !done) void persist();
      }
    };
    const pagehide = () => {
      timer.pause();
      if (touched && !done) void persist();
    };
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('pagehide', pagehide);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('pagehide', pagehide);
      if (touched && !done && phase === 'ready') {
        timer.pause();
        void persist();
      }
    };
  });
</script>

<div class="shell" data-game={plan.game} data-mode={mode} data-testid="game-shell">
  <header class="hdr">
    <IconButton label="Home" onclick={home} testid="shell-home">←</IconButton>
    <div class="title">
      <strong>{meta.icon} {meta.name}</strong>
      <small data-testid="shell-subtitle">{subtitle}</small>
    </div>
    {#if mode !== 'sandbox'}<div class="time" data-testid="shell-timer" aria-label="Elapsed time">{fmtTime(elapsed)}</div>{/if}
    <IconButton label="Puzzle info" onclick={() => (infoOpen = true)} testid="shell-info">ⓘ</IconButton>
  </header>

  {#if mode === 'random'}
    <div class="sub" data-testid="random-bar">
      <span class="seed" data-testid="seed-chip">#{plan.seed}</span>
      {#if meta.variants.length > 1}
        <select aria-label="Variant" value={plan.variant} onchange={(e) => setVariant(e.currentTarget.value)} data-testid="variant-select">
          {#each meta.variants as v (v.id)}<option value={v.id}>{v.label}</option>{/each}
        </select>
      {/if}
      <span class="spacer"></span>
      <button type="button" class="chip" onclick={copyLink} data-testid="copy-link">🔗 Copy link</button>
    </div>
  {/if}
  {#if done && phase === 'ready'}
    <div class="sub result" data-testid="result-bar">
      <span>{solved ? '✓ Solved' : 'Finished'} · {fmtTime(stats.timeMs)}</span>
      <span class="spacer"></span>
      <button type="button" class="chip" onclick={() => (doneOpen = true)} data-testid="show-result">Result</button>
    </div>
  {/if}

  <main class="stage" aria-busy={phase === 'loading'}>
    {#if phase === 'loading'}
      <p class="note">Loading…</p>
    {:else if phase === 'error'}
      <div class="note">
        <p>Could not open this puzzle.</p>
        <p class="err">{errorMsg}</p>
        <button type="button" class="btn" onclick={home}>Home</button>
      </div>
    {:else if Comp}
      <Comp {puzzle} state={gstate} {update} {ctx} />
    {/if}
  </main>
</div>

<Sheet open={infoOpen} title={`${meta.name}`} onclose={() => (infoOpen = false)} testid="info-sheet">
  <p class="blurb">{meta.blurb}</p>
  <p class="blurb">
    {#if mode === 'daily'}Today's daily puzzle ({dayLabel(plan.day!)}). Everyone in the house gets the same one.{:else if mode === 'random'}Random puzzle #{plan.seed}. Share the link and the other player gets the same puzzle.{:else}One persistent sandbox. It saves as you go.{/if}
  </p>
  <div class="actions">
    {#if mode !== 'sandbox'}<button type="button" class="btn block" onclick={newRandom} data-testid="new-random">🎲 New random puzzle</button>{/if}
    {#if mode === 'random'}<button type="button" class="btn block" onclick={copyLink}>🔗 Copy link</button>{/if}
    <button type="button" class="btn block" onclick={home}>Home</button>
  </div>
</Sheet>

<Sheet open={doneOpen} title={solved ? 'Solved!' : 'Finished'} onclose={() => (doneOpen = false)} testid="done-sheet">
  <dl class="stats">
    <div><dt>Time</dt><dd data-testid="done-time">{fmtTime(stats.timeMs)}</dd></div>
    <div><dt>Moves</dt><dd>{stats.moves}</dd></div>
    <div><dt>Hints</dt><dd>{stats.hints}</dd></div>
  </dl>
  {#if mode === 'daily'}<p class="blurb">Your result is on the household board. Come back tomorrow for the next daily.</p>{/if}
  <div class="actions">
    <button type="button" class="btn primary block" onclick={share} data-testid="share">Share</button>
    {#if mode !== 'sandbox'}<button type="button" class="btn block" onclick={newRandom} data-testid="done-new-random">🎲 New random puzzle</button>{/if}
    <button type="button" class="btn block" onclick={home} data-testid="done-home">Home</button>
  </div>
</Sheet>

<style>
  .shell {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .hdr {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    min-height: 52px;
    padding: calc(2px + var(--sat)) 6px 2px;
  }
  .title {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    line-height: 1.15;
  }
  .title strong {
    font-size: 1.05rem;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .title small {
    color: var(--muted);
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
    min-height: var(--tap);
    padding: 0 12px;
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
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
  select {
    min-height: 36px;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--bg);
    padding: 0 8px;
  }
  .chip {
    min-height: 36px;
    padding: 0 12px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--bg);
    font-weight: 600;
  }
  .stage {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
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
  }
  .stats div {
    background: var(--surface-2);
    border-radius: var(--radius);
    padding: 10px 4px;
  }
  dt {
    font-size: 0.8rem;
    color: var(--muted);
  }
  dd {
    margin: 2px 0 0;
    font-size: 1.4rem;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }
</style>
