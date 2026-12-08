import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'crossword',
  name: 'Mini Crossword',
  icon: '✏️',
  kind: 'puzzle',
  variants: [
    { id: 'mini', label: 'Mini' },
  ],
  dailyVariant: 'mini',
  blurb: 'A quick five-by-five crossword.',
};
