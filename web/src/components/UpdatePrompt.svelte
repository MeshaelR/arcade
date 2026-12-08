<script lang="ts">
  import { onMount } from 'svelte';
  import { registerSW } from 'virtual:pwa-register';
  import { currentRoute } from '../lib/router.svelte';
  import { toast } from '../lib/toast.svelte';
  import { ui } from '../lib/ui.svelte';

  let updateSW: ((reload?: boolean) => Promise<void>) | undefined;
  let hidden = $state(false);

  onMount(() => {
    ui.applyUpdate = () => void updateSW?.(true);
    updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        ui.needRefresh = true;
      },
      onOfflineReady() {
        toast('Ready to play offline');
      },
      onRegisteredSW(_url, reg) {
        // Look for a new version when the app comes back to the foreground and hourly. Never auto-applied.
        if (!reg) return;
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void reg.update().catch(() => undefined));
        setInterval(() => void reg.update().catch(() => undefined), 3_600_000);
      },
    });
  });

  // "Later" hides the bar for now; it comes back each time the player lands on Home (never on a puzzle).
  $effect(() => {
    if (currentRoute().name === 'home') hidden = false;
  });
  const visible = $derived(ui.needRefresh && !hidden);
  // The bar pads for the notch itself, so the header below it must not (see --sat-hdr).
  $effect(() => {
    document.documentElement.classList.toggle('has-update-bar', visible);
    return () => document.documentElement.classList.remove('has-update-bar');
  });
</script>

{#if visible}
  <div class="bar" role="status" data-testid="update-prompt">
    <span>Update ready</span>
    <button type="button" class="go" onclick={() => updateSW?.(true)}>Update</button>
    <button type="button" class="later" onclick={() => (hidden = true)}>Later</button>
  </div>
{/if}

<style>
  .bar {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: calc(6px + var(--sat)) 12px 6px;
    background: var(--accent);
    color: var(--accent-ink);
    font-weight: 600;
  }
  span {
    flex: 1;
  }
  button {
    min-height: var(--tap);
    padding: 0 14px;
    border-radius: 10px;
    border: 1px solid currentColor;
    background: transparent;
    color: inherit;
    font-weight: 700;
  }
  .go {
    background: var(--accent-ink);
    color: var(--accent);
    border-color: var(--accent-ink);
  }
</style>
