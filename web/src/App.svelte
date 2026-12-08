<script lang="ts">
  import Toast from './components/Toast.svelte';
  import UpdatePrompt from './components/UpdatePrompt.svelte';
  import { profile } from './lib/profile.svelte';
  import { currentRoute } from './lib/router.svelte';
  import About from './routes/About.svelte';
  import Home from './routes/Home.svelte';
  import NotFound from './routes/NotFound.svelte';
  import Profiles from './routes/Profiles.svelte';

  const route = $derived(currentRoute());
</script>

<UpdatePrompt />
{#if !profile.current}
  <Profiles gate />
{:else if route.name === 'home'}
  <Home />
{:else if route.name === 'play'}
  {#await import('./routes/Play.svelte') then m}
    <m.default {route} />
  {/await}
{:else if route.name === 'profiles'}
  <Profiles />
{:else if route.name === 'about'}
  <About />
{:else if route.name === 'kit'}
  {#await import('./routes/Kit.svelte') then m}
    <m.default />
  {/await}
{:else}
  <NotFound badLink={route.name === 'notfound' && route.badLink === true} />
{/if}
<Toast />
