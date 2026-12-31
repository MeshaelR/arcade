<script lang="ts">
  /**
   * The picture at the top of Home: the cat asleep on the window sill, sun and hills by day, moon and stars by night
   * (`night` follows the clock; the dark theme is always night, which is kinder to tired eyes). Still, so it costs a
   * phone nothing. Drawn for this project (MIT).
   */
  let { night = false }: { night?: boolean } = $props();
</script>

<svg class:night viewBox="0 0 220 150" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
  <defs>
    <linearGradient id="nook-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" style="stop-color: var(--sky-a)" />
      <stop offset="1" style="stop-color: var(--sky-b)" />
    </linearGradient>
    <clipPath id="nook-pane"><rect x="66" y="14" width="126" height="104" rx="12" /></clipPath>
  </defs>
  <rect x="59" y="7" width="140" height="118" rx="18" style="fill: var(--wood)" />
  <g clip-path="url(#nook-pane)">
    <rect x="66" y="14" width="126" height="104" fill="url(#nook-sky)" />
    <circle cx="164" cy="42" r="14" style="fill: var(--orb)" />
    <g style="fill: #fff; opacity: calc(0.85 - var(--star))">
      <path d="M82 48a7 7 0 0 1 13-3 6 6 0 0 1 9 5c0 3-2 5-5 5H85c-4 0-5-5-3-7Z" />
    </g>
    <g style="fill: #fff6d8; opacity: var(--star)">
      <circle cx="84" cy="32" r="1.800" /><circle cx="102" cy="52" r="1.300" /><circle cx="114" cy="28" r="1.500" /><circle cx="142" cy="60" r="1.400" /><circle cx="180" cy="68" r="1.600" /><circle cx="78" cy="66" r="1.400" />
      <circle cx="170" cy="37" r="12" style="fill: var(--sky-a)" />
    </g>
    <path d="M60 104c24-26 48-26 70-8 20-18 44-18 68 2v24H60Z" style="fill: var(--hill)" />
  </g>
  <path d="M129 14v104" style="stroke: var(--wood)" stroke-width="6" />
  <path d="M59 7h26c0 26-6 50-26 62ZM199 7h-26c0 26 6 50 26 62Z" fill="#e88f8f" />
  <path d="M59 7h12c0 22-3 42-12 55ZM199 7h-12c0 22 3 42 12 55Z" fill="#d47478" />
  <path d="M52 8c36 14 118 14 154 0" fill="none" stroke="#7a5545" stroke-width="1.600" />
  {#each [[72, 15, '#ffd772'], [98, 18.500, '#ff9fb8'], [129, 19.500, '#8fd9a9'], [160, 18.500, '#ffd772'], [186, 15, '#9cc4ff']] as [x, y, c] (x)}
    <circle cx={x} cy={y} r="3.400" fill={String(c)} />
  {/each}
  <!-- the sill, a mug, a plant -->
  <rect x="38" y="122" width="182" height="11" rx="5" style="fill: var(--wood)" />
  <rect x="38" y="130" width="182" height="5" rx="2.500" fill="#46302b" opacity="0.22" />
  <path d="M46 104h20v13a6 6 0 0 1-6 6h-8a6 6 0 0 1-6-6Z" fill="#74bd8d" />
  <path d="M66 107h3a4.500 4.500 0 0 1 0 9h-3" fill="none" stroke="#74bd8d" stroke-width="3.400" />
  <path d="M52 99c-3-4 3-6 0-10M59 99c-3-4 3-6 0-10" fill="none" stroke="#fffcf8" stroke-width="2.200" stroke-linecap="round" opacity="0.85" />
  <path d="M190 122c-8-6-9-15-6-22 6 4 8 10 7 16 1-10 5-16 12-19 2 10-2 20-9 25Z" fill="#5f9f77" />
  <path d="M182 113h21l-3 9.500h-15Z" fill="#d9733c" />
  <!-- the cat, curled up -->
  <path d="M84 123c-4-20 10-34 34-34 27 0 46 12 46 26 0 5-3 8-8 8Z" fill="#eeb27f" />
  <path d="M120 89c4-.2 8 0 11.500.5l-2 10c-1 3-3 3-4 0ZM138 91c4 1 7.500 2.500 10.500 4.200l-5 8c-1.700 2.500-3.700 1.500-3.700-1.200Z" fill="#d8935f" />
  <path d="M164 112c4 9-2 14-12 14h-46c-7 0-7-8 0-8h42c5 0 7-2 6-7Z" fill="#d8935f" />
  <path d="m82 96 1-13c.2-2 2-2.300 3.200-1l8 8ZM112 95l-1.500-12.500c-.2-2-2-2.300-3.200-1L99 90Z" fill="#eeb27f" />
  <path d="M97 124c-13 0-20-6-20-17s8-19 20-19 21 8 21 19-8 17-21 17Z" fill="#f4bf8f" />
  <ellipse cx="97" cy="115" rx="8" ry="5.500" fill="#fff4e6" />
  <path d="M84 107q4 4 8 0M102 107q4 4 8 0" fill="none" stroke="#46302b" stroke-width="2.200" stroke-linecap="round" />
  <path d="M95 111.500h4.500l-2.200 2.600Z" fill="#e07b78" />
  <path d="M94 116q1.700 2.200 3.300 0 1.700 2.200 3.300 0" fill="none" stroke="#46302b" stroke-width="1.600" stroke-linecap="round" />
  <ellipse cx="82.500" cy="112.500" rx="3.200" ry="2" fill="#f08a86" opacity="0.65" /><ellipse cx="112" cy="112.500" rx="3.200" ry="2" fill="#f08a86" opacity="0.65" />
</svg>

<style>
  svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  /* the dark theme's sky, in the light theme's room */
  .night {
    --sky-a: #1b2350;
    --sky-b: #57457d;
    --hill: #2f3a5c;
    --orb: #fff0c2;
    --star: 1;
  }
</style>
