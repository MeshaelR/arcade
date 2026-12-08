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
  blurb: 'Classic solitaire: build the four suits up from ace to king. Every deal here can be won. Tap a card to move it; tap it again for its other spot. Drag for full control.',
};
