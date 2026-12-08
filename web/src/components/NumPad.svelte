<script lang="ts">
  import { haptic } from '../lib/haptics';
  import { ui } from '../lib/ui.svelte';

  /**
   * 1-9 + erase + notes toggle. `remaining[n-1]` (optional) = how many of digit n are still to place;
   * 0 dims the key. `notes` is bindable. Physical keys 1-9, Backspace/Delete/0, N work on desktop.
   */
  let {
    onnum,
    onerase,
    notes = $bindable(false),
    showNotes = true,
    remaining,
    disabled = false,
  }: {
    onnum: (n: number) => void;
    onerase: () => void;
    notes?: boolean;
    showNotes?: boolean;
    remaining?: number[];
    disabled?: boolean;
  } = $props();

  function num(n: number) {
    if (disabled) return;
    haptic('tap');
    onnum(n);
  }
  function erase() {
    if (disabled) return;
    haptic('tap');
    onerase();
  }
  function physicalKey(e: KeyboardEvent) {
    if (disabled || ui.modalCount > 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) return;
    if (/^[1-9]$/.test(e.key)) num(Number(e.key));
    else if (e.key === 'Backspace' || e.key === 'Delete' || e.key === '0') erase();
    else if ((e.key === 'n' || e.key === 'N') && showNotes) notes = !notes;
    else return;
    e.preventDefault();
  }
</script>

<svelte:window onkeydown={physicalKey} />

<div class="pad" role="group" aria-label="Number pad" data-testid="numpad">
  {#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as n (n)}
    <button type="button" class="k" disabled={disabled} class:dim={remaining?.[n - 1] === 0} onclick={() => num(n)}>{n}</button>
  {/each}
  <button type="button" class="k erase" {disabled} aria-label="Erase" onclick={erase}>⌫</button>
  {#if showNotes}
    <button type="button" class="notes" class:on={notes} aria-pressed={notes} onclick={() => (notes = !notes)}>✎ Notes {notes ? 'on' : 'off'}</button>
  {/if}
</div>

<style>
  .pad {
    display: grid;
    grid-template-columns: repeat(5, 1fr);
    gap: 6px;
    padding: 8px 10px calc(10px + var(--sab));
    touch-action: manipulation;
    user-select: none;
    -webkit-user-select: none;
  }
  .k {
    height: 52px;
    min-height: var(--tap);
    border: 0;
    border-radius: 10px;
    background: var(--surface-2);
    font-size: 1.4rem;
    font-weight: 700;
  }
  .k:active:not(:disabled) {
    filter: brightness(0.9);
  }
  .k.dim {
    opacity: 0.35;
  }
  .k:disabled {
    opacity: 0.5;
  }
  .notes {
    grid-column: 1 / -1;
    min-height: var(--tap);
    border-radius: 10px;
    border: 1px solid var(--border);
    background: var(--surface);
    font-weight: 600;
  }
  .notes.on {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }
</style>
