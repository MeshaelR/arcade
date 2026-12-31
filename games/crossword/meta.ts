import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'crossword',
  name: 'Crossword',
  icon: '✏️',
  kind: 'puzzle',
  variants: [
    { id: 'mini', label: 'Mini', note: '5 by 5. Quick and friendly.' },
    { id: 'midi', label: 'Classic', note: '7 by 7, with longer words and some sly clues.' },
    { id: 'maxi', label: 'Tricky', note: '9 by 9, and every clue is the sly one.' },
  ],
  dailyVariant: 'midi',
  dailyWas: [{ variant: 'mini', before: '2027-01-01' }],
  blurb: 'Fill the grid from the clues.',
  howTo: [
    'Tap a square to write in it. Tap it again to switch between across and down.',
    'The arrows beside the clue move to the next one. All clues shows the whole list.',
    'Stuck? Check marks wrong letters, Reveal fills them in. Both count as hints.',
  ],
};
