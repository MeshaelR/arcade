import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'klondike',
  name: 'Klondike',
  icon: '🃏',
  kind: 'puzzle',
  variants: [
    { id: 'draw1', label: 'Draw 1', note: 'One card at a time from the stock.' },
    { id: 'draw3', label: 'Draw 3', note: 'Three at a time, and only the top one plays.' },
    { id: 'strict3', label: 'No undo', note: 'Draw 3 with no undo and no hints. Every move counts.' },
  ],
  dailyVariant: 'draw1',
  blurb: 'Classic solitaire: build the four suits up from ace to king. Every deal here can be won.',
  howTo: [
    'Drag a card, or the run on top of it, where you want it.',
    'Or tap a card: it goes to its best spot. Tap again for the next one.',
    'Tap the stock to draw. When it is empty, tap it to turn the waste back over.',
    'Once every card is face up, Auto-finish plays out the rest.',
    'Card sounds and a four-colour deck are in Settings.',
  ],
  keys: 'Keys: D or Space draws, 1 to 7 plays a column (with Shift, the whole run), W the waste, U undoes, H gives a hint, F auto-finishes.',
  completeDelayMs: 2600,
  layout: 'table',
};
