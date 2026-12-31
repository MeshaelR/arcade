<script lang="ts">
  import AppHeader from '../components/AppHeader.svelte';
  import Cat from '../components/Cat.svelte';

  /** A shared puzzle link that does not parse (mistyped, cut off by a chat app). */
  let { badLink = false }: { badLink?: boolean } = $props();
</script>

<AppHeader title={badLink ? 'Puzzle link' : 'Not found'} back="/" />
<div class="page">
  <Cat mood="oops" size="132px" />
  {#if badLink}
    <p data-testid="bad-link">This puzzle link is not valid. Ask for it again, or pick a game from Home.</p>
  {:else}
    <p>There is nothing at this address.</p>
  {/if}
  <a class="btn primary" href="/">Home</a>
</div>
