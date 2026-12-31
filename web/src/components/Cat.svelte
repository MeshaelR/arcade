<script lang="ts">
  /** Biscuit, the house cat. Decoration: always hidden from screen readers. Drawn for this project (MIT). */
  let { mood = 'happy', size = '96px' }: { mood?: 'happy' | 'cheer' | 'oops'; size?: string } = $props();
</script>

<svg viewBox="0 0 120 100" style:width={size} style:height="calc({size} * 100 / 120)" aria-hidden="true" focusable="false">
  {#if mood === 'cheer'}
    <g class="confetti">
      <path d="m12 22 6 3" stroke="#f79a5e" /><path d="m104 16-4 6" stroke="#74bd8d" /><path d="m24 6 1 7" stroke="#ffc94a" />
      <path d="m92 4 3 6" stroke="#e8606b" /><path d="m6 46 7-1" stroke="#7468ab" /><path d="m114 42-7-2" stroke="#5b8fc7" />
    </g>
  {/if}
  <path d="M90 82c14 2 20-8 16-18-2-5-8-4-7 1 1 6-3 9-10 8Z" fill="#d8935f" />
  <path d="M26 98c-2-22 10-34 34-34s36 12 34 34Z" fill="#eeb27f" />
  <path d="M44 98c-1-14 5-21 16-21s17 7 16 21Z" fill="#fff4e6" />
  <path d="M30 34 32 9c.3-3 3.300-3.700 5.300-1.700L52 22ZM90 34 88 9c-.3-3-3.300-3.700-5.300-1.700L68 22Z" fill="#eeb27f" />
  <path d="m36 24 1-10 8 9ZM84 24l-1-10-8 9Z" fill="#f7a8a0" />
  <path d="M60 74C38 74 26 63 26 46s13-29 34-29 34 12 34 29-12 28-34 28Z" fill="#f4bf8f" />
  <path d="M60 17c3 0 6 .3 8.600.8L66 30c-.8 3-2.500 3-3 0l-1-5h-4l-1 5c-.5 3-2.200 3-3 0l-2.600-12.200c2.700-.5 5.500-.8 8.600-.8Z" fill="#d8935f" />
  <path d="M26.500 42 38 44M27 52l10.500-1.500M93.500 42 82 44M93 52l-10.500-1.500" stroke="#d8935f" stroke-width="3" stroke-linecap="round" />
  <ellipse cx="60" cy="59" rx="13" ry="9.500" fill="#fff4e6" />
  {#if mood === 'oops'}
    <circle cx="46" cy="46" r="4" fill="#46302b" /><circle cx="74" cy="46" r="4" fill="#46302b" />
    <circle cx="47.300" cy="44.600" r="1.300" fill="#fff" /><circle cx="75.300" cy="44.600" r="1.300" fill="#fff" />
    <path d="m40 38 8-2.500M80 38l-8-2.500" stroke="#46302b" stroke-width="2.400" stroke-linecap="round" />
    <path d="M55 65.500q5-4 10 0" fill="none" stroke="#46302b" stroke-width="2.400" stroke-linecap="round" />
  {:else}
    <path d="M40 48q6-7.500 12 0M68 48q6-7.500 12 0" fill="none" stroke="#46302b" stroke-width="3" stroke-linecap="round" />
    <path d="M54 60.500q3 4 6 0 3 4 6 0" fill="none" stroke="#46302b" stroke-width="2.400" stroke-linecap="round" />
  {/if}
  <path d="M56.500 54h7L60 58Z" fill="#e07b78" />
  <ellipse cx="37" cy="57" rx="5" ry="3.200" fill="#f08a86" opacity="0.65" />
  <ellipse cx="83" cy="57" rx="5" ry="3.200" fill="#f08a86" opacity="0.65" />
  {#if mood === 'cheer'}
    <path d="M30 86C20 80 16 72 17 64M90 86c10-6 14-14 13-22" stroke="#eeb27f" stroke-width="11" stroke-linecap="round" fill="none" />
  {:else}
    <ellipse cx="48" cy="96" rx="9" ry="5" fill="#f9d2ab" /><ellipse cx="72" cy="96" rx="9" ry="5" fill="#f9d2ab" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
  .confetti path {
    stroke-width: 4;
    stroke-linecap: round;
  }
</style>
