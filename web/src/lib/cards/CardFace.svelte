<!--
  The face of a playing card, drawn as one inline SVG on a 100 x 140 grid so it scales from 30 px to 120 px wide.
  What is drawn depends on the width (see faceSize in geometry.ts):
    tiny (< 44 px)  rank and suit side by side in the corner, so the index fits the strip of a fanned card; one big suit
    mid  (< 64 px)  rank above suit in the corner; one big suit (courts: a serif letter and a small suit)
    full (>= 64 px) the traditional pips for ace to ten, a framed panel for J Q K, and the rotated index bottom right
  Suits come from CardSprite (symbols, never glyphs). The colour is `var(--arc-suit-N)` on the table, so the deck setting
  recolours every card at once.
-->
<script lang="ts">
  import { RANK_LABEL, faceSize } from './geometry';
  import { PIPS } from './pips';

  let { rank, suit, cw }: { rank: number; suit: number; cw: number } = $props();

  const size = $derived(faceSize(cw));
  const label = $derived(RANK_LABEL[rank] ?? '?');
  const court = $derived(rank >= 10);
  const pips = $derived(PIPS[rank] ?? []);
  /** Rank text width differs for "10": tighten it so it stays inside the index strip. */
  const rankFont = $derived(size === 'tiny' ? 36 : size === 'mid' ? 32 : 25);
  const tight = $derived(label === '10' ? -0.06 : 0);
</script>

<svg class="face-svg" viewBox="0 0 100 140" style:color="var(--arc-suit-{suit})" aria-hidden="true" focusable="false">
  {#snippet index(ox: number, oy: number)}
    {#if size === 'tiny'}
      <text class="rank" x={ox + 4} y={oy + 32} font-size={rankFont} letter-spacing="{tight}em">{label}</text>
      <use href="#arc-su-{suit}" x={ox + (label === '10' ? 59 : 46)} y={oy + 8} width="30" height="30" />
    {:else if size === 'mid'}
      <text class="rank" x={ox + 4} y={oy + 29} font-size={rankFont} letter-spacing="{tight}em">{label}</text>
      <use href="#arc-su-{suit}" x={ox + 4} y={oy + 34} width="23" height="23" />
    {:else}
      <text class="rank" x={ox + 4} y={oy + 24} font-size={rankFont} letter-spacing="{tight}em">{label}</text>
      <use href="#arc-su-{suit}" x={ox + 3} y={oy + 27} width="17" height="17" />
    {/if}
  {/snippet}

  {@render index(0, 0)}

  {#if size === 'full'}
    <g transform="rotate(180 50 70)">{@render index(0, 0)}</g>
    {#if court}
      <rect class="panel" x="23" y="21" width="54" height="98" rx="5" fill="currentColor" fill-opacity="0.07" stroke="currentColor" stroke-width="1.6" />
      <rect x="27" y="25" width="46" height="90" rx="3" fill="none" stroke="currentColor" stroke-opacity="0.45" stroke-width="0.8" />
      <use href="#arc-su-{suit}" x="40" y="29" width="20" height="20" />
      <use href="#arc-su-{suit}" x="40" y="91" width="20" height="20" transform="rotate(180 50 101)" />
      <text class="court" x="50" y="89" text-anchor="middle" font-size="58">{label}</text>
    {:else if rank === 0}
      <use href="#arc-su-{suit}" x="25" y="45" width="50" height="50" />
    {:else}
      {#each pips as p, i (i)}
        <use href="#arc-su-{suit}" x={p.x - 9} y={p.y - 9} width="18" height="18" transform={p.f ? `rotate(180 ${p.x} ${p.y})` : undefined} />
      {/each}
    {/if}
  {:else if court}
    <text class="court" x="52" y={size === 'tiny' ? 96 : 100} text-anchor="middle" font-size={size === 'tiny' ? 54 : 60}>{label}</text>
    <use href="#arc-su-{suit}" x={size === 'tiny' ? 38 : 40} y={size === 'tiny' ? 102 : 105} width="24" height="24" />
  {:else if size === 'tiny'}
    <use href="#arc-su-{suit}" x="20" y="52" width="60" height="60" />
  {:else}
    <use href="#arc-su-{suit}" x="20" y="62" width="60" height="60" />
  {/if}
</svg>

<style>
  .face-svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }
  .rank {
    font-family: 'Helvetica Neue', Helvetica, Arial, 'Segoe UI', system-ui, sans-serif;
    font-weight: 700;
    fill: currentColor;
  }
  .court {
    font-family: Georgia, 'Times New Roman', 'Noto Serif', serif;
    font-weight: 700;
    fill: currentColor;
  }
</style>
