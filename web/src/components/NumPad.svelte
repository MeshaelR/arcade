<script lang="ts">
  import { haptic } from '../lib/haptics';
  import { ui } from '../lib/ui.svelte';
  import Icon from './Icon.svelte';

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
    <button type="button" class="k" disabled={disabled} class:dim={remaining?.[n - 1] === 0} onclick={() => num(n)}>{n}{#if remaining}<small aria-hidden="true">{remaining[n - 1] === 0 ? 'done' : `${remaining[n - 1]} left`}</small>{/if}</button>
  {/each}
  <button type="button" class="k erase" {disabled} aria-label="Erase" onclick={erase}><Icon name="erase" size="26px" /></button>
  {#if showNotes}
    <button type="button" class="notes" class:on={notes} aria-pressed={notes} onclick={() => (notes = !notes)}><Icon name="pencil" /> Notes {notes ? 'on' : 'off'}</button>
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
    position: relative;
    height: 54px;
    min-height: var(--tap);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 11px;
    background: var(--surface);
    box-shadow: inset 0 0 0 1.5px var(--border), 0 3px 0 var(--edge);
    color: var(--text);
    font-family: var(--font-display);
    font-weight: 500;
    font-size: 1.6rem;
    line-height: 1;
  }
  .k:active:not(:disabled) {
    transform: translateY(2px);
    box-shadow: inset 0 0 0 1.5px var(--border), 0 1px 0 var(--edge);
  }
  .k small {
    margin-top: 2px;
    font-family: var(--font);
    font-size: 0.7rem;
    font-weight: 700;
    color: var(--muted);
  }
  .k.erase {
    background: var(--surface-2);
  }
  .k.dim {
    opacity: 0.4;
    box-shadow: none;
  }
  .k:disabled {
    opacity: 0.5;
  }
  .notes {
    grid-column: 1 / -1;
    min-height: var(--tap);
    border-radius: 14px;
    border: 2px solid var(--border);
    background: var(--surface);
    font-weight: 600;
  }
  .notes.on {
    background: var(--accent);
    color: var(--accent-ink);
    border-color: var(--accent);
  }
</style>
