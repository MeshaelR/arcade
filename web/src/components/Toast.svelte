<script lang="ts">
  import { toasts } from '../lib/toast.svelte';
</script>

<div class="toasts" aria-live="polite" role="status">
  {#each toasts.items as t (t.id)}
    <div class="toast">{t.text}</div>
  {/each}
</div>

<style>
  .toasts {
    position: absolute;
    left: 0;
    right: 0;
    max-width: 520px;
    margin: 0 auto;
    /* Under the header, where no game keeps a control: the bottom is every game's action bar and keyboard. */
    top: calc(56px + var(--sat-hdr));
    z-index: 60;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    pointer-events: none;
  }
  .toast {
    background: var(--text);
    color: var(--bg);
    padding: 11px 18px;
    border-radius: 22px;
    font-weight: 700;
    text-align: center;
    font-size: 0.95rem;
    max-width: 90%;
    box-shadow: var(--shadow);
    animation: pop 0.18s ease-out;
  }
  @keyframes pop {
    from {
      transform: translateY(-8px);
      opacity: 0;
    }
  }
</style>
