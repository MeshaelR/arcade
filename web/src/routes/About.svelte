<script lang="ts">
  import AppHeader from '../components/AppHeader.svelte';
  import { profile } from '../lib/profile.svelte';
  import { refreshAll } from '../lib/session.svelte';
  import { settings, updateSettings } from '../lib/settings.svelte';
  import { syncState } from '../lib/sync-state.svelte';
  import { toast } from '../lib/toast.svelte';
  import { ui } from '../lib/ui.svelte';

  async function syncNow() {
    await refreshAll(true);
    toast(syncState.lastError ? 'Could not reach the server' : 'Synced');
  }
</script>

<AppHeader title="Settings" back="/" />
<div class="page">
  <section>
    <h2>Appearance</h2>
    <div class="seg" role="radiogroup" aria-label="Theme">
      {#each [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as [v, l] (v)}
        <button type="button" role="radio" aria-checked={settings.theme === v} class:on={settings.theme === v} onclick={() => updateSettings({ theme: v as 'system' | 'light' | 'dark' })} data-testid={`theme-${v}`}>{l}</button>
      {/each}
    </div>
    <label class="check">
      <input type="checkbox" checked={settings.palette === 'cb'} onchange={(e) => updateSettings({ palette: e.currentTarget.checked ? 'cb' : 'default' })} data-testid="palette-cb" />
      <span>Colourblind-safe colours <small>(blue and orange instead of green and yellow)</small></span>
    </label>
    <label class="check">
      <input type="checkbox" checked={settings.haptics} onchange={(e) => updateSettings({ haptics: e.currentTarget.checked })} />
      <span>Vibration feedback <small>(Android; iPhones have none)</small></span>
    </label>
    <label class="check">
      <input type="checkbox" checked={settings.sound} onchange={(e) => updateSettings({ sound: e.currentTarget.checked })} data-testid="sound-on" />
      <span>Card sounds <small>(soft ticks and chimes in the card games)</small></span>
    </label>
    <label class="check">
      <input type="checkbox" checked={settings.deck === 'four'} onchange={(e) => updateSettings({ deck: e.currentTarget.checked ? 'four' : 'classic' })} data-testid="deck-four" />
      <span>Four-colour deck <small>(clubs green, diamonds blue)</small></span>
    </label>
  </section>

  <section>
    <h2>Saves</h2>
    <p>Playing as <strong>{profile.current?.name}</strong>. Progress is stored on this device and synced to the household server, so a new phone picks up where you left off.</p>
    <p class="muted small">
      {syncState.online ? 'Online' : 'Offline'} · {syncState.lastOkAt ? `last sync ${new Date(syncState.lastOkAt).toLocaleTimeString()}` : 'not synced yet'}
      {#if syncState.persisted === false}· storage may be cleared by the browser{/if}
    </p>
    {#if syncState.rejectedSaves + syncState.rejectedResults > 0}
      <p class="warn" data-testid="rejected-note">
        {syncState.rejectedSaves + syncState.rejectedResults} item(s) could not be synced: the server refused them. They stay on this device.
      </p>
    {/if}
    <button type="button" class="btn" onclick={syncNow} disabled={syncState.syncing}>{syncState.syncing ? 'Syncing…' : 'Sync now'}</button>
    {#if ui.needRefresh}
      <button type="button" class="btn primary" onclick={() => ui.applyUpdate?.()} data-testid="update-now">Update the app now</button>
    {/if}
  </section>

  <section>
    <h2>About</h2>
    <p>Arcade is a small household puzzle app. No accounts, no ads, no tracking. Daily puzzles are the same for everyone and reset at midnight in Toronto.</p>
    <p class="muted small">
      Code is MIT; data files are licensed as listed in the <a href="/NOTICE.txt" data-native data-testid="notice-link">notice file</a>.
      The Five answer list and the crossword word list are selected with FrequencyWords by Hermit Dave (from OpenSubtitles), which is
      <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>, so those two word lists are shared under the same licence.
      Changes: the words were filtered against a dictionary and a blocklist, plurals, past tenses and names were removed, and some words were added or removed by hand.
    </p>
    <p class="muted small">
      <a href="/LICENSE.txt" data-native>Licence</a> · <a href="/THIRD-PARTY-LICENSES.txt" data-native data-testid="third-party-link">Open-source components</a>
    </p>
  </section>
</div>

<style>
  section {
    margin-bottom: 24px;
  }
  h2 {
    font-size: 1.05rem;
    margin: 0 0 10px;
  }
  .seg {
    display: flex;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    margin-bottom: 12px;
  }
  .seg button {
    flex: 1;
    min-height: var(--tap);
    border: 0;
    background: var(--surface);
    font-weight: 600;
  }
  .seg button.on {
    background: var(--accent);
    color: var(--accent-ink);
  }
  .check {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    min-height: var(--tap);
    padding: 6px 0;
  }
  .check input {
    width: 24px;
    height: 24px;
    margin: 0;
    flex: none;
  }
  small {
    color: var(--muted);
  }
  .muted {
    color: var(--muted);
  }
  .warn {
    color: var(--danger);
  }
  .small {
    font-size: 0.85rem;
  }
</style>
