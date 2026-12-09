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
  blurb: 'Classic solitaire: build the four suits up from ace to king. Every deal here can be won. Drag a card, or the run on top of it, where you want it; tap a card to send it to its best spot and tap again for the next one. Tap the stock to draw. Restart replays the deal.',
  completeDelayMs: 2600,
  layout: 'table',
};
