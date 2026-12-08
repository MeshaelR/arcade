import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'sudoku',
  name: 'Sudoku',
  icon: '🔢',
  kind: 'puzzle',
  variants: [
    { id: 'easy', label: 'Easy' },
    { id: 'medium', label: 'Medium' },
    { id: 'hard', label: 'Hard' },
    { id: 'expert', label: 'Expert' },
  ],
  dailyVariant: 'medium',
  blurb: 'Fill the grid so every row, column and box holds 1 to 9.',
};
