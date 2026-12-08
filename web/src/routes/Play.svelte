<script lang="ts">
  import GameShell from '../components/GameShell.svelte';
  import { getMeta } from '../../../games/meta';
  import { resolvePlan } from '../lib/plan';
  import { playHref } from '../lib/router';
  import type { Route } from '../lib/router';
  import { navigate } from '../lib/router.svelte';
  import { torontoDay } from '../lib/torontoDate';
  import NotFound from './NotFound.svelte';

  let { route }: { route: Extract<Route, { name: 'play' }> } = $props();
  const plan = $derived(resolvePlan(route.game, route.seed, route.variant, torontoDay()));

  // A variant the page cannot honour (mistyped, or given without a seed) is fixed in the address bar, so the URL,
  // "Copy link" and what is on screen all say the same thing. The history entry is replaced, not added.
  $effect(() => {
    const meta = getMeta(route.game);
    if (!meta || route.variant === null) return;
    const random = meta.kind === 'puzzle' && route.seed !== null;
    if (random && meta.variants.some((v) => v.id === route.variant)) return;
    navigate(random ? playHref(route.game, { seed: route.seed!, variant: meta.dailyVariant }) : playHref(route.game), { replace: true });
  });
</script>

{#if plan}
  {#key plan.key}
    <GameShell {plan} />
  {/key}
{:else}
  <NotFound />
{/if}
