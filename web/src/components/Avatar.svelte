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
    font-weight: 800;
    font-size: 1.1rem;
    text-decoration: none;
  }
</style>
