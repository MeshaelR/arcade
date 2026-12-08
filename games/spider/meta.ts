import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'spider',
  name: 'Spider',
  icon: '🕷️',
  kind: 'puzzle',
  variants: [
    { id: 's1', label: '1 suit' },
    { id: 's2', label: '2 suits' },
    { id: 's4', label: '4 suits' },
  ],
  dailyVariant: 's2',
  blurb:
    'Spider solitaire with two decks. Build runs down from King to Ace in one suit to clear them; clear all eight to win. Tap a card to move its run to the best column; tap it again for the next choice. Press and hold to pick a run up, then tap a column. Deal needs every column filled. Every deal has a winning line.',
};
