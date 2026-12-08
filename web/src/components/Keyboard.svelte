<script lang="ts">
  import { haptic } from '../lib/haptics';
  import type { KeyState } from '../lib/types';
  import { ui } from '../lib/ui.svelte';

  /**
   * On-screen letter keyboard. `onkey` gets a lower-case character ('a'), 'Enter' or 'Backspace'.
   * Physical keys work too (desktop). Colour a key with `states={{ a: 'ok', b: 'miss' }}`.
   */
  let {
    rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'],
    states = {},
    onkey,
    special = true,
    enterLabel = 'Enter',
    disabled = false,
    physical = true,
  }: {
    rows?: string[];
    states?: Record<string, KeyState>;
    onkey: (key: string) => void;
    special?: boolean;
    enterLabel?: string;
    disabled?: boolean;
    physical?: boolean;
  } = $props();

  const chars = $derived(new Set(rows.join('').split('')));
  const cols = $derived(Math.max(...rows.map((r) => r.length + (special && r === rows[rows.length - 1] ? 3 : 0))));

  function press(k: string) {
    if (disabled) return;
    haptic('tap');
    onkey(k);
  }
  /** A pointer click leaves focus on the key, where a later physical Enter would re-press it: drop the focus. */
  function click(e: MouseEvent & { currentTarget: HTMLButtonElement }, k: string) {
    press(k);
    if (e.detail > 0) e.currentTarget.blur();
  }

  function physicalKey(e: KeyboardEvent) {
    if (!physical || disabled || ui.modalCount > 0) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    // Enter on a focused link or button elsewhere (Home, Info, Copy link) must still activate it.
    if (e.key === 'Enter' && t?.closest('a, button, [role="button"], summary')) return;
    let k: string | null = null;
    if (special && (e.key === 'Enter' || e.key === 'Backspace')) k = e.key;
    else if (e.key.length === 1 && chars.has(e.key.toLowerCase())) k = e.key.toLowerCase();
    if (k === null) return;
    e.preventDefault();
    press(k);
  }
</script>

<svelte:window onkeydown={physicalKey} />

<div class="kb" style="--cols:{cols}" role="group" aria-label="Keyboard" data-testid="keyboard">
  {#each rows as row, ri (ri)}
    <div class="row">
      {#if special && ri === rows.length - 1}
        <button type="button" class="key wide" {disabled} onclick={(e) => click(e, 'Enter')}>{enterLabel}</button>
      {/if}
      {#each row.split('') as ch (ch)}
        <button type="button" class="key {states[ch] ?? 'none'}" {disabled} data-key={ch} onclick={(e) => click(e, ch)}>{ch.toUpperCase()}</button>
      {/each}
      {#if special && ri === rows.length - 1}
        <button type="button" class="key wide" {disabled} aria-label="Backspace" onclick={(e) => click(e, 'Backspace')}>⌫</button>
      {/if}
    </div>
  {/each}
</div>

<style>
  .kb {
    --kgap: 6px;
    display: flex;
    flex-direction: column;
    gap: var(--kgap);
    padding: 8px 6px calc(10px + var(--sab));
    user-select: none;
    -webkit-user-select: none;
    touch-action: manipulation;
  }
  .row {
    display: flex;
    justify-content: center;
    gap: var(--kgap);
  }
  .key {
    --w: calc((100% - (var(--cols) - 1) * var(--kgap)) / var(--cols));
    flex: 0 1 var(--w);
    min-width: 0;
    height: 52px;
    min-height: var(--tap);
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: var(--surface-2);
    color: var(--text);
    font-weight: 700;
    font-size: 1.05rem;
  }
  .key.wide {
    flex-basis: calc(var(--w) * 1.5);
    font-size: 0.8rem;
  }
  .key:active:not(:disabled) {
    filter: brightness(0.9);
  }
  .key:disabled {
    opacity: 0.5;
  }
  .key.ok {
    background: var(--ok);
    color: var(--ok-ink);
  }
  .key.near {
    background: var(--near);
    color: var(--near-ink);
  }
  .key.miss {
    background: var(--miss);
    color: var(--miss-ink);
  }
</style>
