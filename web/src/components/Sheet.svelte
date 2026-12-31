<script module lang="ts">
  /** Open sheets, oldest first: Escape closes only the top one. */
  const stack: symbol[] = [];
</script>

<script lang="ts">
  import { untrack } from 'svelte';
  import type { Snippet } from 'svelte';
  import { ui } from '../lib/ui.svelte';

  /** Bottom sheet / modal. While open it pauses the game timer (ui.modalCount). */
  let {
    open,
    title = '',
    onclose,
    dismissible = true,
    testid,
    children,
  }: { open: boolean; title?: string; onclose?: () => void; dismissible?: boolean; testid?: string; children: Snippet } = $props();

  let el = $state<HTMLDivElement>();
  /** A tap that wins a game commits on pointerup; the click that follows it lands on the backdrop that just appeared. */
  let openedAt = 0;
  const GRACE_MS = 400;

  const me = Symbol('sheet');

  $effect(() => {
    if (!open) return;
    openedAt = Date.now();
    stack.push(me);
    // untrack: `++` reads then writes modalCount, which would make this effect depend on itself.
    untrack(() => {
      ui.modalCount++;
    });
    return () => {
      ui.modalCount--;
      const i = stack.indexOf(me);
      if (i >= 0) stack.splice(i, 1);
    };
  });
  $effect(() => {
    // preventScroll: the sheet starts 24 px below the app box (the rise animation), and focusing it would scroll the whole app up to show it
    if (open) el?.focus({ preventScroll: true });
  });

  function keydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && dismissible) {
      e.stopPropagation();
      onclose?.();
    }
  }
  // Escape on the window as well: after a touch win the click that follows the tap lands on the backdrop, and focus
  // is no longer inside the sheet, so a keydown handler on the sheet alone would never hear it.
  function windowKey(e: KeyboardEvent) {
    if (open && dismissible && e.key === 'Escape' && !e.defaultPrevented && stack.at(-1) === me) {
      e.preventDefault();
      onclose?.();
    }
  }
  /** During the grace period the backdrop must not take focus either (that is what stole it from the sheet). */
  function backdropDown(e: PointerEvent) {
    if (Date.now() - openedAt <= GRACE_MS) e.preventDefault();
  }
</script>

<svelte:window onkeydown={windowKey} />

{#if open}
  <button class="backdrop" type="button" tabindex="-1" aria-label="Close" onpointerdown={backdropDown} onclick={() => dismissible && Date.now() - openedAt > GRACE_MS && onclose?.()}></button>
  <div class="sheet" role="dialog" aria-modal="true" aria-label={title || 'Dialog'} tabindex="-1" bind:this={el} onkeydown={keydown} data-testid={testid}>
    <div class="grab" aria-hidden="true"></div>
    {#if title}<h2>{title}</h2>{/if}
    {@render children()}
  </div>
{/if}

<style>
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: 40;
    border: 0;
    padding: 0;
    background: rgb(48 28 34 / 0.5);
    animation: fade 0.15s ease-out;
  }
  .sheet {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    /* on a wide window (a table game) the sheet stays a phone-width column in the middle */
    max-width: 520px;
    margin: 0 auto;
    z-index: 41;
    max-height: 85dvh;
    overflow-y: auto;
    background: var(--surface);
    border-radius: 28px 28px 0 0;
    padding: 8px 20px calc(20px + var(--sab));
    box-shadow: var(--shadow);
    animation: rise 0.28s cubic-bezier(0.2, 1.2, 0.4, 1);
    outline: none;
  }
  .grab {
    width: 48px;
    height: 5px;
    border-radius: 3px;
    background: var(--border);
    margin: 4px auto 12px;
  }
  h2 {
    margin: 0 0 10px;
    font-size: 1.6rem;
    line-height: 1.15;
  }
  /* a phone on its side: the sheet may use the whole height, so nothing opens below the fold (a card table's done sheet is 250-300 px) */
  @media (orientation: landscape) and (max-height: 480px) and (min-aspect-ratio: 3/2) {
    .sheet {
      max-height: calc(100dvh - 8px);
      padding-bottom: calc(12px + var(--sab));
    }
    .grab {
      margin: 2px auto 6px;
    }
    h2 {
      margin-bottom: 6px;
    }
  }
  @keyframes rise {
    from {
      transform: translateY(24px);
      opacity: 0;
    }
  }
  @keyframes fade {
    from {
      opacity: 0;
    }
  }
</style>
