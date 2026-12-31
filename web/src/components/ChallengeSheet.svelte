<script lang="ts">
  import { untrack } from 'svelte';
  import { levelsOf } from '../../../games/core/daily';
  import type { GameMeta } from '../../../games/core/types';
  import { levelFor, rememberLevel } from '../lib/challenge';
  import { profile } from '../lib/profile.svelte';
  import { playHref } from '../lib/router';
  import { navigate } from '../lib/router.svelte';
  import { rollSeed } from '../lib/seed';
  import GameIcon from './GameIcon.svelte';
  import Icon from './Icon.svelte';
  import Sheet from './Sheet.svelte';

  /**
   * "How much of a challenge?": one slider stop per level of the game, then Play for a new random puzzle at that level.
   * `current` is the level of the puzzle on screen, if there is one. Dailies are not affected: everyone gets the same.
   */
  let { game, current, onclose, replace = false }: { game: GameMeta | null; current?: string; onclose: () => void; replace?: boolean } = $props();

  const levels = $derived(game ? levelsOf(game) : []);
  let at = $state(0);
  $effect(() => {
    if (!game) return;
    const want = levels.some((v) => v.id === current) ? current : levelFor(game, untrack(() => profile.current?.id));
    at = Math.max(0, levels.findIndex((v) => v.id === want));
  });
  const level = $derived(levels[at]);

  function play() {
    if (!game || !level) return;
    rememberLevel(game, profile.current?.id, level.id);
    const href = playHref(game.id, { seed: rollSeed(), variant: level.id });
    onclose();
    navigate(href, { replace });
  }
</script>

<Sheet open={game !== null} title="How much of a challenge?" {onclose} testid="challenge-sheet">
  {#if game && level}
    <div class="body" data-game={game.id}>
      <p class="which"><GameIcon game={game.id} size="40px" /> <span>{game.name}</span></p>
      <div class="say" aria-live="polite">
        <b data-testid="challenge-level">{level.label}</b>
        <span data-testid="challenge-note">{level.note ?? ''}</span>
      </div>
      <div class="slide" style="--n:{levels.length};--at:{at}">
        <div class="track" aria-hidden="true">
          <i class="fill"></i>
          {#each levels as v, i (v.id)}<i class="stop" class:on={i <= at} style="--i:{i}"></i>{/each}
        </div>
        <input
          type="range"
          min="0"
          max={levels.length - 1}
          step="1"
          bind:value={at}
          aria-label="Challenge"
          aria-valuetext={level.label}
          data-testid="challenge-slider"
        />
      </div>
      <div class="ends" aria-hidden="true"><span>Gentler</span><span>Tougher</span></div>
      <button type="button" class="btn primary block" onclick={play} data-testid="challenge-play"><Icon name="dice" /> Play a new puzzle</button>
    </div>
  {/if}
</Sheet>

<style>
  .which {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 10px;
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.15rem;
  }
  .say {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    /* two lines of note fit, so the slider never moves under the thumb */
    min-height: 88px;
    padding: 10px 16px;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--tint, var(--surface-2)) 55%, var(--surface));
    text-align: center;
  }
  .say b {
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.45rem;
    line-height: 1.2;
  }
  .slide {
    --thumb: 36px;
    /* stop i sits where the native thumb's centre is at value i */
    --span: calc(100% - var(--thumb));
    position: relative;
    height: 52px;
    margin-top: 14px;
  }
  .track {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .track::before,
  .fill {
    content: '';
    position: absolute;
    left: calc(var(--thumb) / 2 - 7px);
    top: calc(50% - 7px);
    height: 14px;
    border-radius: 7px;
  }
  .track::before {
    right: calc(var(--thumb) / 2 - 7px);
    background: var(--surface-2);
    box-shadow: inset 0 0 0 2px var(--border);
  }
  .fill {
    width: calc(var(--span) * var(--at) / (var(--n) - 1) + 14px);
    background: var(--accent);
    transition: width 0.16s ease-out;
  }
  .stop {
    position: absolute;
    left: calc(var(--thumb) / 2 + var(--span) * var(--i) / (var(--n) - 1) - 3px);
    top: calc(50% - 3px);
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--muted);
  }
  .stop.on {
    background: var(--accent-ink);
  }
  input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    background: none;
    appearance: none;
    -webkit-appearance: none;
    cursor: pointer;
    touch-action: none;
    outline: none;
  }
  input::-webkit-slider-runnable-track {
    background: none;
    height: var(--thumb);
  }
  input::-moz-range-track {
    background: none;
  }
  input::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: var(--thumb);
    height: var(--thumb);
    border-radius: 50%;
    border: 4px solid var(--surface);
    background: var(--accent);
    box-shadow: 0 0 0 2px var(--accent-edge), var(--shadow);
  }
  input::-moz-range-thumb {
    box-sizing: border-box;
    width: var(--thumb);
    height: var(--thumb);
    border-radius: 50%;
    border: 4px solid var(--surface);
    background: var(--accent);
    box-shadow: 0 0 0 2px var(--accent-edge);
  }
  input:focus-visible::-webkit-slider-thumb {
    outline: 3px solid var(--accent);
    outline-offset: 4px;
  }
  input:focus-visible::-moz-range-thumb {
    outline: 3px solid var(--accent);
    outline-offset: 4px;
  }
  .ends {
    display: flex;
    justify-content: space-between;
    margin: 0 4px 16px;
    color: var(--muted);
    font-weight: 700;
    font-size: 0.9rem;
  }
  /* a phone on its side has little height */
  @media (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2) {
    .which {
      display: none;
    }
    .say {
      min-height: 62px;
      padding: 6px 12px;
    }
    .slide {
      margin-top: 6px;
    }
    .ends {
      margin-bottom: 8px;
    }
  }
</style>
