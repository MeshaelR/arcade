import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'klondike',
  name: 'Klondike',
  icon: '🃏',
  kind: 'puzzle',
  variants: [
    { id: 'draw1', label: 'Draw 1' },
    { id: 'draw3', label: 'Draw 3' },
  ],
  dailyVariant: 'draw1',
  blurb:
    'Classic solitaire: build the four suits up from ace to king. Every deal here can be won, and Restart replays the deal you are in. Drag a card, or the run on top of it, where you want it. Tap a card to send it to its best spot, and tap it again for the next one. Tap the stock to draw (Draw 3 turns over three cards at a time) and tap the empty stock to turn the waste back over. Once every card is face up, Auto-finish plays out the rest. The table uses the whole window on a computer and fills the screen when a phone is turned on its side. Keys: D or Space draws, 1 to 7 plays a column (with Shift, the whole run), W the waste, U undoes, H gives a hint, F auto-finishes. Card sounds and a four-colour deck are on the About page.',
  completeDelayMs: 2600,
  layout: 'table',
};
