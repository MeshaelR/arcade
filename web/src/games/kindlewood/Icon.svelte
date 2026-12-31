<script lang="ts">
  let { name }: { name: string } = $props();
</script>

<svg viewBox="0 0 16 16" aria-hidden="true" width="1em" height="1em" fill="currentColor" shape-rendering="crispEdges">
  {#if name === 'fire'}
    <path fill="#f35730" d="M7 0h2v2h2v3h1v3h1V6h1v3h1v4h-2v2h-2v1H5v-1H3v-2H1V8h2V6h1v2h1V5h2z" />
    <path fill="#ffa927" d="M8 4h1v2h1v3h2v2h1v2h-2v2H5v-1H4v-2H3V9h2v2h1V8h2z" />
    <path fill="#fff7a1" d="M8 9h1v2h1v2h1v2H9v1H6v-1H5v-3h2v-1h1z" />
  {:else if name === 'leaf'}
    <path fill="#297553" d="M1 7h1V5h2V4h2V3h4V2h3V1h2v6h-1v3h-1v2h-2v1H9v1H5v-1H4v1H3v1H1v-2h1v-1h1v-1H1z" />
    <path fill="#63b450" d="M3 7h2V5h3V4h4V3h1v2h-2v1H9v1H7v2H5v1H3zm4 4h2V9h2V7h2v3h-2v1H9v1H7z" />
  {:else if name === 'drop'}
    <path fill="#2768a8" d="M7 0h2v2h1v2h2v2h1v2h1v5h-2v2h-2v1H6v-1H4v-2H2V8h1V6h1V4h2V2h1z" />
    <path fill="#55baf0" d="M7 3h2v2h1v2h2v5h-2v1H6v-1H4V8h1V6h2z" /><path fill="#cefbff" d="M6 7h1v2H6v2H5V8h1z" />
  {:else if name === 'sun'}
    <path
      fill="#c86522"
      d="M7 0h2v3H7zM7 13h2v3H7zM0 7h3v2H0zM13 7h3v2h-3zM2 2h2v2H2zM12 2h2v2h-2zM2 12h2v2H2zM12 12h2v2h-2zM6 4h4v1h1v1h1v4h-1v1h-1v1H6v-1H5v-1H4V6h1V5h1z"
    />
    <path fill="#ffb520" d="M6 5h4v1h1v4h-1v1H6v-1H5V6h1z" />
  {:else if name === 'moon' || name === 'night'}
    <path
      fill={name === 'moon' ? '#774ca1' : '#ffd17a'}
      d="M6 1h3v2H7v5h1v1h1v1h5V8h1v3h-1v2h-2v1h-2v1H5v-1H3v-2H2v-2H1V6h1V4h1V3h1V2h2zM12 1h1v2h2v1h-2v2h-1V4h-2V3h2z"
    />
    <path fill={name === 'moon' ? '#ba89e2' : '#fff3c5'} d="M5 3h1v5h1v2h2v1h4v1h-3v1H6v-1H4v-2H3V6h1V4h1z" />
  {:else if name === 'cards'}
    <path fill="#417ab2" d="M0 4h2V3h4v2H3l2 8H3zM6 1h9v13H6z" /><path fill="#91d4ff" d="M5 1h9v12H5zM0 5h2l2 8H2z" />
    <path fill="#437cc5" d="M9 4h1v1h1v1h1v2h-1v1h-1v1H9V9H8V8H7V6h1V5h1z" />
  {:else if name === 'discard'}
    <path d="M2 3h4V1h4v2h4v2H2zm1 3h10v8h-1v1H4v-1H3zm2 1v6h1V7zm3 0v6h1V7zm3 0v6h1V7z" fill-rule="evenodd" />
  {:else if name === 'sound' || name === 'silent'}
    <path d="M1 6h3V5h1V4h1V3h2v10H6v-1H5v-1H4v-1H1z" />
    {#if name === 'sound'}<path d="M10 5h1v1h1v4h-1v1h-1zM12 2h1v1h1v2h1v6h-1v2h-1v1h-1v-2h1V4h-1z" />
    {:else}<path d="M10 5h2v2h1V5h2v2h-1v2h1v2h-2V9h-1v2h-2V9h1V7h-1z" />{/if}
  {:else if name === 'gear'}
    <path
      fill-rule="evenodd"
      d="M6 1h4v2h2V2h2v2h-1v2h2v4h-2v2h1v2h-2v-1h-2v2H6v-2H4v1H2v-2h1v-2H1V6h2V4H2V2h2v1h2zM6 5v1H5v4h1v1h4v-1h1V6h-1V5z"
    />
  {:else if name === 'book'}
    <path fill="#bf6243" d="M0 3h16v11H9v1H7v-1H0z" /><path
      fill="#ffe6a5"
      d="M1 2h5v1h2v10H6v-1H1zM15 2h-5v1H9v10h1v-1h5z"
    />
    <path fill="#bb8253" d="M2 5h4v1H2zM2 8h4v1H2zM10 5h4v1h-4zM10 8h4v1h-4zM7 3h2v10H7z" />
    <path fill="#ed6440" d="M11 2h2v5h-2z" />
  {:else if name === 'star'}
    <path d="M7 0h2v4h1v2h2v1h4v2h-4v1h-2v2H9v4H7v-4H6v-2H4V9H0V7h4V6h2V4h1z" />
  {:else if name === 'home'}
    <path d="M7 1h2v2h2v2h2v2h2v2h-2v6H9v-5H7v5H3V9H1V7h2V5h2V3h2z" />
  {:else if name === 'play'}
    <path d="M3 2h2v1h2v1h2v1h2v1h2v1h2v2h-2v1h-2v1H9v1H7v1H5v1H3z" />
  {/if}
</svg>
