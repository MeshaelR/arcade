import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'wordsearch',
  name: 'Word Search',
  icon: '🔎',
  kind: 'puzzle',
  variants: [
    { id: 'easy', label: 'Easy' },
    { id: 'normal', label: 'Normal' },
    { id: 'hard', label: 'Hard' },
  ],
  dailyVariant: 'normal',
  blurb: 'Find every hidden word in the grid.',
  howTo: [
    'Drag across the letters from one end of the word to the other.',
    'Easy words run across and down. Normal adds diagonals, and Hard adds backwards.',
    'Hint circles the first letter of a word you still need.',
  ],
};
