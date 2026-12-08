<script lang="ts">
  import { onMount } from 'svelte';
  import AppHeader from '../components/AppHeader.svelte';
  import { api, ApiError } from '../lib/api';
  import { cacheProfiles, chooseProfile, profile } from '../lib/profile.svelte';
  import type { Profile } from '../lib/profile.svelte';
  import { navigate } from '../lib/router.svelte';
  import { useProfile } from '../lib/session.svelte';
  import { toast } from '../lib/toast.svelte';

  /** `gate`: first launch, nobody chosen yet. Stays on the current URL after picking so deep links still work. */
  let { gate = false }: { gate?: boolean } = $props();

  let loading = $state(true);
  let offline = $state(false);
  let name = $state('');
  let adding = $state(false);

  onMount(async () => {
    try {
      cacheProfiles(await api.players());
      offline = false;
    } catch {
      offline = true;
    } finally {
      loading = false;
    }
  });

  function pick(p: Profile) {
    chooseProfile(p);
    useProfile(p);
    if (!gate) navigate('/', { replace: true });
  }

  async function add(e: Event) {
    e.preventDefault();
    const n = name.trim();
    if (!n || adding) return;
    adding = true;
    try {
      const p = await api.createPlayer(n);
      cacheProfiles([...profile.list.filter((x) => x.id !== p.id), p]);
      name = '';
      pick(p);
    } catch (err) {
      toast(err instanceof ApiError && err.status === 0 ? 'You need a connection to add a name' : err instanceof Error ? err.message : 'Could not add');
    } finally {
      adding = false;
    }
  }
</script>

{#if gate}
  <AppHeader title="Who's playing?" />
{:else}
  <AppHeader title="Who's playing?" back="/" />
{/if}

<div class="page">
  {#if loading && profile.list.length === 0}
    <p class="muted">Loading…</p>
  {/if}
  <ul class="list" data-testid="profile-list">
    {#each profile.list as p (p.id)}
      <li>
        <button type="button" class="who" class:current={profile.current?.id === p.id} onclick={() => pick(p)} data-testid={`profile-${p.name}`}>
          <span class="ini">{p.name.slice(0, 1).toUpperCase()}</span>
          <span class="nm">{p.name}</span>
          {#if profile.current?.id === p.id}<span class="chk">✓</span>{/if}
        </button>
      </li>
    {/each}
  </ul>
  {#if offline}
    <p class="muted">{profile.list.length ? 'Offline: showing saved names.' : 'Connect once to pick a name.'}</p>
  {/if}

  <form class="add" onsubmit={add}>
    <label for="new-name">Add a name</label>
    <div class="row">
      <input id="new-name" name="name" type="text" maxlength="20" autocomplete="off" autocapitalize="words" placeholder="Your name" bind:value={name} data-testid="new-name" />
      <button type="submit" class="btn primary" disabled={!name.trim() || adding} data-testid="add-name">Add</button>
    </div>
    <p class="muted small">No password. Your saves follow your name on every device.</p>
  </form>
</div>

<style>
  .list {
    list-style: none;
    margin: 8px 0 20px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .who {
    width: 100%;
    min-height: 56px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 6px 14px;
    border-radius: var(--radius);
    border: 2px solid var(--border);
    background: var(--surface);
    text-align: left;
    font-size: 1.1rem;
    font-weight: 600;
  }
  .who.current {
    border-color: var(--accent);
  }
  .ini {
    width: 40px;
    height: 40px;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-ink);
    display: grid;
    place-items: center;
    font-weight: 800;
  }
  .nm {
    flex: 1;
  }
  .chk {
    color: var(--accent);
  }
  .add label {
    display: block;
    font-weight: 700;
    margin-bottom: 6px;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  input {
    flex: 1;
    min-width: 0;
    min-height: var(--tap);
    padding: 0 12px;
    border-radius: var(--radius);
    border: 1px solid var(--border);
    background: var(--surface);
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
  }
</style>
