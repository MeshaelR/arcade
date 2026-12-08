<script lang="ts">
  import GameShell from '../components/GameShell.svelte';
  import { resolvePlan } from '../lib/plan';
  import type { Route } from '../lib/router';
  import { torontoDay } from '../lib/torontoDate';
  import NotFound from './NotFound.svelte';

  let { route }: { route: Extract<Route, { name: 'play' }> } = $props();
  const plan = $derived(resolvePlan(route.game, route.seed, route.variant, torontoDay()));
</script>

{#if plan}
  {#key plan.key}
    <GameShell {plan} />
  {/key}
{:else}
  <NotFound />
{/if}
