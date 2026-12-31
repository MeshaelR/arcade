import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'wordsearch',
  name: 'Word Search',
  icon: '🔎',
  kind: 'puzzle',
  variants: [
    { id: 'easy', label: 'Easy', note: '10 by 10, 8 words, across and down.' },
    { id: 'normal', label: 'Medium', note: '12 by 12, 10 words, with diagonals.' },
    { id: 'hard', label: 'Small and backwards', retired: true },
    { id: 'big', label: 'Hard', note: '15 by 15, 18 words, in all eight directions.' },
    { id: 'huge', label: 'Expert', note: '18 by 18, 22 words, mostly backwards and diagonal, with decoys.' },
    { id: 'giant', label: 'Fiendish', note: '20 by 20, 25 words, and decoys everywhere.' },
  ],
  dailyVariant: 'big',
  dailyWas: [{ variant: 'normal', before: '2027-01-01' }],
  blurb: 'Find every hidden word in the grid.',
  howTo: [
    'Drag across the letters from one end of the word to the other.',
    'Or tap its first letter, then its last.',
    'From Hard up, words run in all eight directions, backwards included.',
    'On a big grid, pinch or use + and − to zoom, and move it with two fingers.',
    'Hint circles the first letter of a word you still need.',
  ],
};
