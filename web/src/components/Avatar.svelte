<script lang="ts">
  import { profile } from '../lib/profile.svelte';
</script>

<a class="avatar" href="/profiles" aria-label={`Switch player (now ${profile.current?.name ?? 'nobody'})`} data-testid="avatar">
  {(profile.current?.name ?? '?').slice(0, 1).toUpperCase()}
</a>

<style>
  .avatar {
    width: var(--tap);
    height: var(--tap);
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-ink);
    display: grid;
    place-items: center;
    border: 3px solid var(--surface);
    box-shadow: 0 0 0 2px var(--border);
    font-family: var(--font-display);
    font-weight: 600;
    font-size: 1.2rem;
    text-decoration: none;
  }
</style>
