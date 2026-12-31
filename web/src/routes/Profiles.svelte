<script lang="ts">
  import { onMount } from 'svelte';
  import AppHeader from '../components/AppHeader.svelte';
  import Cat from '../components/Cat.svelte';
  import Icon from '../components/Icon.svelte';
  import { api, ApiError } from '../lib/api';
  import Sheet from '../components/Sheet.svelte';
  import { cacheProfiles, chooseProfile, forgetProfile, profile } from '../lib/profile.svelte';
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
  /** The profile whose Rename / Remove sheet is open, and which step it is on. */
  let managing = $state<Profile | null>(null);
  let confirmRemove = $state(false);
  let renameTo = $state('');
  let busy = $state(false);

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

  /** The same name always gets the same pastel. */
  const HUES = ['guess', 'crossword', 'wordsearch', 'sudoku', 'mystery', 'klondike', 'spider', 'alchemy'];
  const hue = (n: string): number => Array.from(n).reduce((h, ch) => (h * 31 + ch.codePointAt(0)!) % 9973, 7) % HUES.length;

  function pick(p: Profile) {
    chooseProfile(p);
    useProfile(p);
    if (!gate) navigate('/', { replace: true });
  }

  function manage(p: Profile) {
    managing = p;
    renameTo = p.name;
    confirmRemove = false;
  }
  const failMsg = (err: unknown, fallback: string) =>
    err instanceof ApiError && err.status === 0 ? 'You need a connection for that' : err instanceof Error ? err.message : fallback;

  async function rename(e: Event) {
    e.preventDefault();
    const p = managing;
    const n = renameTo.trim();
    if (!p || !n || busy || n === p.name) return;
    busy = true;
    try {
      const got = await api.renamePlayer(p.id, n);
      cacheProfiles(profile.list.map((x) => (x.id === got.id ? { id: got.id, name: got.name } : x)));
      managing = null;
    } catch (err) {
      toast(err instanceof ApiError && err.code === 'name_taken' ? 'Someone already has that name' : failMsg(err, 'Could not rename'));
    } finally {
      busy = false;
    }
  }

  async function remove() {
    const p = managing;
    if (!p || busy) return;
    busy = true;
    try {
      try {
        await api.removePlayer(p.id);
      } catch (err) {
        if (!(err instanceof ApiError && err.status === 404)) throw err; // already gone: the list below is what is wrong
      }
      const wasMe = profile.current?.id === p.id;
      forgetProfile(p.id);
      cacheProfiles(profile.list);
      if (wasMe) useProfile(null);
      managing = null;
      toast(`${p.name} was removed`);
    } catch (err) {
      toast(failMsg(err, 'Could not remove'));
    } finally {
      busy = false;
    }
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
  <div class="welcome">
    <Cat size="132px" />
    <p>{gate ? 'Welcome in. Pick your name and get cozy.' : 'Pick your name, or add someone new.'}</p>
  </div>
  {#if loading && profile.list.length === 0}
    <p class="muted">Loading…</p>
  {/if}
  <ul class="list" data-testid="profile-list">
    {#each profile.list as p (p.id)}
      <li>
        <button type="button" class="who" class:current={profile.current?.id === p.id} onclick={() => pick(p)} data-testid={`profile-${p.name}`}>
          <span class="ini" style:background="var(--t-{HUES[hue(p.name)]})">{Array.from(p.name)[0]?.toUpperCase()}</span>
          <span class="nm">{p.name}</span>
          {#if profile.current?.id === p.id}<span class="chk"><Icon name="check" size="24px" weight={3} /></span>{/if}
        </button>
        <button type="button" class="more" aria-label={`Rename or remove ${p.name}`} onclick={() => manage(p)} data-testid={`manage-${p.name}`}><Icon name="more" size="24px" /></button>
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

<Sheet open={managing !== null} title={managing?.name ?? ''} onclose={() => (managing = null)} testid="manage-sheet">
  {#if managing}
    {#if !confirmRemove}
      <form class="rename" onsubmit={rename}>
        <label for="rename-to">Name</label>
        <div class="row">
          <input id="rename-to" type="text" maxlength="20" autocomplete="off" bind:value={renameTo} data-testid="rename-to" />
          <button type="submit" class="btn primary" disabled={!renameTo.trim() || renameTo.trim() === managing.name || busy} data-testid="rename-save">Save</button>
        </div>
      </form>
      <div class="actions">
        <button type="button" class="btn block danger" onclick={() => (confirmRemove = true)} data-testid="remove-start">Remove this name…</button>
      </div>
    {:else}
      <p class="warn" data-testid="remove-warning">
        Remove <strong>{managing.name}</strong>? Their results, streaks and saved puzzles are deleted for everyone and cannot be brought back.
      </p>
      <div class="actions">
        <button type="button" class="btn block danger" onclick={remove} disabled={busy} data-testid="remove-confirm">Remove {managing.name}</button>
        <button type="button" class="btn block" onclick={() => (confirmRemove = false)}>Keep</button>
      </div>
    {/if}
  {/if}
</Sheet>

<style>
  .welcome {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin: 4px 0 18px;
    text-align: center;
  }
  .welcome p {
    margin: 0;
    padding-top: 12px;
    width: 100%;
    border-top: 5px solid var(--wood);
    border-radius: 3px 3px 0 0;
    font-family: var(--font-display);
    font-size: 1.15rem;
    font-weight: 500;
  }
  .list {
    list-style: none;
    margin: 8px 0 20px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  li {
    display: flex;
    gap: 6px;
  }
  .more {
    flex: none;
    width: 56px;
    border-radius: var(--radius);
    border: 2px solid var(--border);
    background: var(--surface);
    color: var(--muted);
  }
  .who {
    flex: 1;
    min-width: 0;
    width: 100%;
    min-height: 64px;
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 6px 14px;
    border-radius: var(--radius);
    border: 2px solid var(--border);
    background: var(--surface);
    text-align: left;
    font-size: 1.1rem;
    font-weight: 700;
  }
  .who:active,
  .more:active {
    background: var(--surface-2);
  }
  .who.current {
    border-color: var(--accent);
  }
  .ini {
    width: 46px;
    height: 46px;
    border-radius: 50%;
    color: var(--text);
    font-family: var(--font-display);
    font-size: 1.35rem;
    display: grid;
    place-items: center;
    font-weight: 600;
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
    border: 2px solid var(--border);
    background: var(--surface);
  }
  .rename label {
    display: block;
    font-weight: 700;
    margin-bottom: 6px;
  }
  .actions {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
  }
  .warn {
    margin: 0 0 4px;
  }
  .danger {
    color: var(--danger);
    border-color: var(--danger);
  }
  .muted {
    color: var(--muted);
  }
  .small {
    font-size: 0.85rem;
  }
</style>
