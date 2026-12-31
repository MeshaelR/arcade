<script lang="ts">
  let { name, size = 28 }: { name: string; size?: number } = $props();
  const paths: Record<string, string> = {
    plus: 'M8 16h16M16 8v16',
    minus: 'M8 16h16',
    close: 'M9 9l14 14M23 9L9 23',
    rotate: 'M6 13A11 11 0 1 1 9 24M6 6v8h8',
    center: 'M4 12V5h8M20 5h7v7M27 20v7h-7M12 27H5v-7M16 13a3 3 0 1 1-.01 0',
    erase: 'M6 9h20M12 8V5h8v3M9 10l1 17h12l1-17M14 14v8M18 14v8',
    camera: 'M4 7h16v18H4zM20 14l8-5v14l-8-5z',
    back: 'M17 6L7 16l10 10M8 16h19',
    sound: 'M5 13h5l7-6v18l-7-6H5zM21 12q4 4 0 8M24 8q8 8 0 16',
    muted: 'M5 13h5l7-6v18l-7-6H5zM22 13l6 6M28 13l-6 6',
    pause: 'M12 8v16M20 8v16',
    play: 'M10 7l14 9-14 9z',
    tick: 'M5 16l7 7L27 8',
    fast: 'M5 8l10 8-10 8zM17 8l10 8-10 8z',
  };
</script>

<svg
  aria-hidden="true"
  width={size}
  height={size}
  viewBox="0 0 32 32"
  fill="none"
  stroke="#143553"
  stroke-linejoin="round"
  stroke-linecap="round"
  stroke-width="1.75"
>
  {#if paths[name]}
    <path
      d={paths[name]}
      stroke="currentColor"
      stroke-width={name === 'pause' ? 5 : 2.7}
      fill={['fast', 'play'].includes(name) ? 'currentColor' : 'none'}
    />
  {:else if name === 'cash'}
    <ellipse cx="13" cy="22" rx="10" ry="5" fill="#ffa125" /><ellipse cx="13" cy="17" rx="10" ry="5" fill="#ffd853" />
    <circle cx="20" cy="12" r="9.5" fill="#ffc227" /><circle cx="20" cy="12" r="6.6" stroke="#fff18a" />
    <path d="M20 9v6m-1-5h2" stroke="#986120" stroke-width="2.5" />
  {:else if name === 'guests'}
    <path d="M14 26v-6a8 8 0 0 1 16 0v6Z" fill="#ff7856" /><circle cx="22" cy="10" r="5" fill="#ffba77" />
    <path d="M2 28v-6a10 9 0 0 1 20 0v6Z" fill="#4cc7ff" /><circle cx="12" cy="10" r="6.8" fill="#ffdb99" />
    <path d="M6 10C4 1 18 0 19 8L8 7Z" fill="#2276cd" />
  {:else if name === 'mood'}
    <circle cx="16" cy="16" r="13" fill="#ffce32" /><path d="M10 18q6 10 12 0M11 11v2m10-2v2" stroke-width="2.5" />
  {:else if name === 'goal'}
    <path d="M8 7H2q1 10 10 10M24 7h6q-1 10-10 10M16 18v8M10 27h12" stroke-width="3" stroke="#f5a331" />
    <path d="M7 4h18q-1 16-9 16T7 4" fill="#ffcb31" /><path d="M11 8q0 5 3 7" stroke="#fff" />
    <path d="M9 28h14" stroke-width="4" stroke="#fcce5e" />
  {:else if name === 'coaster'}
    <path d="M4 26V14m6 12V8m6 18V11m6 15v-5m6 5v-8M3 26h26" stroke-width="2.4" />
    <path d="M2 19C7 1 13 3 18 15S28 22 30 14" stroke-width="5" />
    <path d="M2 19C7 1 13 3 18 15S28 22 30 14" stroke="#ff4c56" stroke-width="2.6" />
    <path d="M17 4l10 6-4 5-8-6z" fill="#ffb731" /><circle cx="21" cy="4" r="2" fill="#67caff" />
  {:else if name === 'rides' || name === 'wheel'}
    <circle cx="16" cy="14" r="11.5" fill="#adebf5" />
    <path d="M5 14h22M16 3v22M8 6l16 16M8 22L24 6" stroke="#287eb6" />
    {#each [0, 60, 120, 180, 240, 300] as a, i}
      <circle transform={'rotate(' + a + ' 16 14)'} cx="16" cy="3" r="3.1" fill={i % 2 ? '#ff6563' : '#ffbb25'} />
    {/each}
    <path d="M8 29l8-15 8 15H8" stroke-width="2.6" /><circle cx="16" cy="14" r="3.6" fill="#ffcb31" />
  {:else if ['shops', 'burger', 'ice', 'balloon'].includes(name)}
    <path d="M5 12h22v16H5z" fill="#ffd568" /><path d="M10 28V17h6v11m4-11h4v5h-4z" fill="#77dcf3" />
    <path d="M6 4h20l4 8q-3 5-7 1-3 4-7 0-3 4-7 0-4 4-7-1z" fill="#f7494f" />
    <path d="M11 5l-2 7q3 4 6 0l.5-7m5 0 2 7q-3 4-6 0l-.4-7" fill="#fff4de" stroke="none" />
  {:else if name === 'paths' || name === 'path'}
    <path d="M2 27L14 4h13l3 23z" fill="#e7ab60" /><path
      d="M8 16h20M5 22h25M11 10h17M17 16l1-6M23 10V4m-1 18v-6m-8 6-2 5"
    />
    <path d="M3 16l-1-6 4 3 2-6" stroke="#1d975e" stroke-width="2.6" />
  {:else if ['scenery', 'grove', 'flowers', 'lamp', 'fountain'].includes(name)}
    <path d="M10 28v-9m12 9v-9" stroke-width="4" />
    <path d="M10 3L1 16h4l-4 7h18l-4-7h3Z" fill="#0abe92" />
    <path d="M17 21c-8-5-1-16 5-15s12 13 5 15q-5 4-10 0Z" fill="#90d447" /><path d="M21 10l-3 4" stroke="#e3fc90" />
  {:else if name === 'park'}
    <rect x="5" y="5" width="22" height="24" rx="3" fill="#46b7e3" /><path
      d="M8 9h16v17H8z"
      fill="#fff7d9"
      stroke="none"
    />
    <rect x="11" y="2" width="10" height="7" rx="2" fill="#ffb730" />
    <path d="M11 22v-4m5 4v-9m5 9v-6" stroke-width="3" stroke="#00897b" />
  {:else}
    <path d="M16 2l4 9 10 1-7 7 2 10-9-5-9 5 2-10-7-7 10-1z" fill="#ffc92d" />
  {/if}
</svg>
