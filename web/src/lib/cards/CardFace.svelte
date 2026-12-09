<!--
  The face of a playing card, one inline SVG in the card's own pixels (viewBox 0 0 cw ch). One design for every size; the
  placement is computed by faceLayout.ts (and unit-tested there):
    INDEX  rank and suit side by side at the top-left, inside a band indexBand(cw) px tall, so a fanned strip as tall as
           the band shows both completely. Nothing else enters the band.
    BODY   under 64 px: one large suit (courts: a large serif letter, the suit under it)
           from 64 px: the traditional pips, the ace one very large pip, courts a framed panel; a small rotated index in
           the opposite corner when nothing is in its way.
  Suits come from CardSprite (symbols, never glyphs). The colour is `var(--arc-suit-N)` on the table, so the deck setting
  recolours every card at once.
-->
<script lang="ts">
  import { faceLayout } from './faceLayout';

  let { rank, suit, cw, ch }: { rank: number; suit: number; cw: number; ch?: number } = $props();

  const L = $derived(faceLayout(cw, rank, ch));
  const turn = (m: { x: number; y: number; s: number }): string => `rotate(180 ${m.x + m.s / 2} ${m.y + m.s / 2})`;
</script>

<svg class="face-svg" viewBox="0 0 {L.w} {L.h}" style:color="var(--arc-suit-{suit})" aria-hidden="true" focusable="false">
  {#snippet index()}
    <text
      class="rank"
      x={L.rank.x}
      y={L.rank.y}
      font-size={L.rank.size}
      textLength={L.rank.textLength}
      lengthAdjust={L.rank.textLength ? 'spacingAndGlyphs' : undefined}>{L.rank.text}</text
    >
    <use href="#arc-su-{suit}" x={L.suit.x} y={L.suit.y} width={L.suit.s} height={L.suit.s} />
  {/snippet}

  {@render index()}
  {#if L.rotated}<g transform="rotate(180 {L.w / 2} {L.h / 2})">{@render index()}</g>{/if}

  {#if L.frame}
    {@const f = L.frame}
    <rect class="panel" x={f.outer.x} y={f.outer.y} width={f.outer.w} height={f.outer.h} rx={f.r} fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width={Math.max(1, L.w * 0.014)} />
    <rect x={f.inner.x} y={f.inner.y} width={f.inner.w} height={f.inner.h} rx={f.r * 0.6} fill="none" stroke="currentColor" stroke-opacity="0.5" stroke-width={Math.max(0.6, L.w * 0.007)} />
    <text class="court" x={f.letter.x} y={f.letter.y} text-anchor="middle" font-size={f.letter.size}>{f.letter.text}</text>
    {#each f.marks as mk, i (i)}
      <use href="#arc-su-{suit}" x={mk.x} y={mk.y} width={mk.s} height={mk.s} transform={mk.flip ? turn(mk) : undefined} />
    {/each}
  {:else if L.letter}
    <text class="court" x={L.letter.x} y={L.letter.y} text-anchor="middle" font-size={L.letter.size}>{L.letter.text}</text>
    {#if L.letterSuit}<use href="#arc-su-{suit}" x={L.letterSuit.x} y={L.letterSuit.y} width={L.letterSuit.s} height={L.letterSuit.s} />{/if}
  {:else if L.big}
    <use href="#arc-su-{suit}" x={L.big.x} y={L.big.y} width={L.big.s} height={L.big.s} />
  {:else}
    {#each L.pips as p, i (i)}
      <use href="#arc-su-{suit}" x={p.x} y={p.y} width={p.s} height={p.s} transform={p.flip ? turn(p) : undefined} />
    {/each}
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
