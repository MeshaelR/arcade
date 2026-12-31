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
  howTo: [
    'Tap a square to write in it. Tap it again to switch between across and down.',
    'The arrows beside the clue move to the next one. All clues shows the whole list.',
    'Stuck? Check marks wrong letters, Reveal fills them in. Both count as hints.',
  ],
};
