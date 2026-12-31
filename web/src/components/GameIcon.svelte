<script lang="ts">
  /**
   * The little character that stands for each game (Home, the header, the household board). Drawn for this project (MIT).
   * Same colours by day and by night: each one sits on its game's pastel. An unknown game falls back to a plain block.
   */
  let { game, size = '1.35em' }: { game: string; size?: string } = $props();
</script>

{#snippet face(x: number, y: number, s = 1, ink = '#46302b', blush = '#f08a86')}
  <g transform="translate({x} {y}) scale({s})">
    <circle cx="-6" cy="0" r="2.1" fill={ink} />
    <circle cx="6" cy="0" r="2.1" fill={ink} />
    <path d="M-3 3.200Q0 6.600 3 3.200" fill="none" stroke={ink} stroke-width="1.900" stroke-linecap="round" />
    <ellipse cx="-10.300" cy="4.200" rx="2.700" ry="1.800" fill={blush} opacity="0.75" />
    <ellipse cx="10.300" cy="4.200" rx="2.700" ry="1.800" fill={blush} opacity="0.75" />
  </g>
{/snippet}

<svg viewBox="0 0 64 64" style:width={size} style:height={size} aria-hidden="true" focusable="false">
  {#if game === 'guess'}
    <g transform="rotate(12 45 22)">
      <rect x="28" y="7" width="29" height="29" rx="8" fill="#5f9f77" />
      <rect x="28" y="5" width="29" height="28" rx="8" fill="#83c398" />
      <path d="M37.500 25 42.500 11.500 47.500 25M39.300 20.500h6.400" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
    </g>
    <g transform="rotate(-6 26 38)">
      <rect x="6" y="20" width="40" height="39" rx="11" fill="#d9733c" />
      <rect x="6" y="18" width="40" height="37" rx="11" fill="#f79a5e" />
      <path d="M13 25.500c2-2.500 5-3.500 9-3.500" fill="none" stroke="#fff" stroke-width="2.600" stroke-linecap="round" opacity="0.6" />
      {@render face(26, 36, 1.15, '#46302b', '#e4573f')}
    </g>
  {:else if game === 'crossword'}
    <g transform="rotate(14 32 32)">
      <rect x="18" y="3" width="28" height="12" rx="6" fill="#ee8f9b" />
      <rect x="18" y="11" width="28" height="6" fill="#b9c3cc" />
      <path d="M18 17h28v27L34 60a2.500 2.500 0 0 1-4 0L18 44Z" fill="#f6dcb7" />
      <path d="M18 17h28v26c-2.300 2.600-4.700 2.600-7 0-2.300 2.600-4.700 2.600-7 0-2.300 2.600-4.700 2.600-7 0-2.300 2.600-4.700 2.600-7 0Z" fill="#ffc94a" />
      <path d="M39 17h7v26c-2.300 2.600-4.700 2.600-7 0Z" fill="#eaa92c" />
      <path d="M27.700 57 30 60a2.500 2.500 0 0 0 4 0l2.300-3c-2.600-1.700-6-1.700-8.600 0Z" fill="#46302b" />
      {@render face(31, 28, 0.9)}
    </g>
  {:else if game === 'wordsearch'}
    <path d="m41 41 14 14" stroke="#7d5540" stroke-width="10" stroke-linecap="round" />
    <path d="m42 41 12.500 12.500" stroke="#a87556" stroke-width="6" stroke-linecap="round" />
    <circle cx="27" cy="27" r="22" fill="#3f7fa8" />
    <circle cx="27" cy="27" r="17" fill="#eaf7ff" />
    <path d="M16.500 21.500c1.700-3.400 4.300-5.300 7.600-6" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" />
    {@render face(27, 27, 1.05)}
  {:else if game === 'sudoku'}
    <rect x="5" y="7" width="54" height="53" rx="13" fill="#4d9468" />
    <rect x="5" y="4" width="54" height="53" rx="13" fill="#74bd8d" />
    {#each [[11, 10], [26, 10], [41, 10], [11, 40], [26, 40], [41, 40], [11, 25], [41, 25]] as [x, y], i (i)}
      <rect {x} {y} width="12" height="11" rx="3.500" fill={i % 3 === 1 ? '#ffe08a' : '#dff4e4'} />
    {/each}
    <rect x="15" y="18" width="34" height="26" rx="10" fill="#fffcf8" />
    {@render face(32, 29, 1.05)}
  {:else if game === 'mystery'}
    <path d="M12 30 14 15l11 7ZM52 30 50 15l-11 7Z" fill="#c98d62" />
    <path d="M32 58c-13 0-21-7-21-17s8-18 21-18 21 8 21 18-8 17-21 17Z" fill="#e9b184" />
    <path d="M32 58c-7 0-11.500-3.500-11.500-8.500S25 42 32 42s11.500 2.500 11.500 7.500S39 58 32 58Z" fill="#fff1e0" />
    <path d="M14 27C14 13 21 6 32 6s18 7 18 21Z" fill="#8a72b8" />
    <path d="M32 6c4 5 5.500 12 5.500 21h-11C26.500 18 28 11 32 6Z" fill="#a58fd0" />
    <path d="M7 29.500c0-2.600 3-3.500 6-3.500h38c3 0 6 .9 6 3.500S53 33 32 33 7 32 7 29.500Z" fill="#6b5698" />
    <circle cx="32" cy="6" r="3.200" fill="#ffd772" />
    <circle cx="23" cy="40.500" r="2.500" fill="#46302b" />
    <circle cx="41" cy="40.500" r="2.500" fill="#46302b" />
    <path d="M29.800 45.500h4.400L32 48Z" fill="#46302b" />
    <path d="M28 50.500c1.500 1.600 3.200 1.600 4 0 .8 1.600 2.500 1.600 4 0" fill="none" stroke="#46302b" stroke-width="1.800" stroke-linecap="round" />
  {:else if game === 'klondike'}
    <g transform="rotate(12 42 32)">
      <rect x="25" y="8" width="31" height="44" rx="7" fill="#5b8fc7" />
      <rect x="28.500" y="11.500" width="24" height="37" rx="4.500" fill="none" stroke="#cfe3f7" stroke-width="2" />
    </g>
    <g transform="rotate(-7 26 34)">
      <rect x="7" y="11" width="37" height="49" rx="8" fill="#e6cdbd" />
      <rect x="7" y="9" width="37" height="49" rx="8" fill="#fffcf8" />
      <path d="M25.500 51C15 43 10.500 37.500 10.500 30.500c0-5 3.500-8.300 7.700-8.300 3 0 5.600 1.600 7.300 4.600 1.700-3 4.300-4.600 7.300-4.600 4.200 0 7.700 3.300 7.700 8.300C40.500 37.500 36 43 25.500 51Z" fill="#e8606b" />
      {@render face(25.5, 34, 0.85, '#46302b', '#ffc0bd')}
    </g>
  {:else if game === 'spider'}
    <path d="M32 0v14" stroke="#8f86a8" stroke-width="2" stroke-linecap="round" />
    <path d="M18 30C10 28 7 23 6 16M16 37C9 37 5 35 2 30M17 44c-7 1-11 4-13 9M22 50c-4 3-6 6-6 11M46 30c8-2 11-7 12-14M48 37c7 0 11-2 14-7M47 44c7 1 11 4 13 9M42 50c4 3 6 6 6 11" fill="none" stroke="#7a6fb3" stroke-width="3.600" stroke-linecap="round" />
    <circle cx="32" cy="36" r="20" fill="#5a5088" />
    <circle cx="32" cy="34.500" r="19" fill="#7468ab" />
    <circle cx="24.500" cy="33" r="7" fill="#fff" />
    <circle cx="39.500" cy="33" r="7" fill="#fff" />
    <circle cx="25.800" cy="34" r="3.600" fill="#2f2747" />
    <circle cx="38.200" cy="34" r="3.600" fill="#2f2747" />
    <circle cx="27" cy="32.600" r="1.200" fill="#fff" />
    <circle cx="39.400" cy="32.600" r="1.200" fill="#fff" />
    <path d="M28.500 43.500q3.500 3.400 7 0" fill="none" stroke="#2f2747" stroke-width="2" stroke-linecap="round" />
    <ellipse cx="19.500" cy="42" rx="3" ry="2" fill="#f49ab5" />
    <ellipse cx="44.500" cy="42" rx="3" ry="2" fill="#f49ab5" />
    <path d="m32 16.500-7.500-4.500v9ZM32 16.500l7.500-4.500v9Z" fill="#ff9fb8" />
    <circle cx="32" cy="16.500" r="2.600" fill="#e8708f" />
  {:else if game === 'alchemy'}
    <circle cx="46" cy="9" r="3.500" fill="#ffd772" />
    <circle cx="52.500" cy="17" r="2.200" fill="#f49ab5" />
    <path d="M25 8h14v14.500a20 20 0 1 1-14 0Z" fill="#eafaf7" />
    <path d="M13.500 35.500c6-3.500 12 2.500 18.500 0s12-3 18.500 0A19 19 0 0 1 32 60a19 19 0 0 1-18.500-24.500Z" fill="#3fb3a4" />
    <path d="M47 50A18 18 0 0 1 32 58c-6 0-11.500-3-15-7.700C24 55 38 56 47 50Z" fill="#2b8f83" />
    <path d="M20 33a14 14 0 0 1 6-7" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" />
    <rect x="22" y="3" width="20" height="8" rx="4" fill="#a87556" />
    {@render face(32, 43, 1.1, '#183f3a', '#ff9f9a')}
  {:else if game === 'kindlewood'}
    <path d="M10 53 46 44M54 53 18 44" stroke="#7c4a30" stroke-width="8" stroke-linecap="round" />
    <path d="M12 51.500 45 43.500M52 51.500 19 43.500" stroke="#a86b45" stroke-width="3" stroke-linecap="round" />
    <path d="M32 3c3 9 17 16 17 30 0 10-7.500 17-17 17s-17-7-17-17c0-6 3-10 6-13 0 4 2 6 4 6 4-6 3-15 7-23Z" fill="#e8663a" />
    <path d="M33 17c2 6 10 10 10 19 0 7-5 11.500-11 11.500S21 43 21 36c0-3 1-5 3-7 1 2 2 3 4 3 3-4 2-9 5-15Z" fill="#ffc25a" />
    {@render face(32, 37, 0.85, '#46302b', '#f0785a')}
  {:else if game === 'cove'}
    <path d="M3 57C10 57 9 12 24 12s13 30 22 30 8-13 15-13" fill="none" stroke="#fffcf8" stroke-width="8" stroke-linecap="round" />
    <path d="M3 57C10 57 9 12 24 12s13 30 22 30 8-13 15-13" fill="none" stroke="#3f8fb5" stroke-width="4" stroke-linecap="round" />
    <path d="M24 16v43M46 45v14" stroke="#7fb4cc" stroke-width="3.500" stroke-linecap="round" />
    <g transform="rotate(-8 33 34)">
      <path d="M13 24h40v13c0 7-5 11-11 11H24c-6 0-11-4-11-11Z" fill="#c23f4c" />
      <path d="M13 22h40v12c0 7-5 11-11 11H24c-6 0-11-4-11-11Z" fill="#ef6a70" />
      <rect x="10" y="18" width="46" height="8" rx="4" fill="#ffd772" />
      <circle cx="22" cy="48" r="4.500" fill="#46302b" />
      <circle cx="44" cy="48" r="4.500" fill="#46302b" />
      {@render face(33, 33, 0.95, '#46302b', '#ffc0bd')}
    </g>
  {:else}
    <rect x="8" y="12" width="48" height="46" rx="13" fill="#a08c80" />
    <rect x="8" y="8" width="48" height="46" rx="13" fill="#c9b6a9" />
    {@render face(32, 30, 1.2)}
  {/if}
</svg>

<style>
  svg {
    flex: none;
    display: inline-block;
    vertical-align: -0.32em;
    overflow: visible;
  }
</style>
