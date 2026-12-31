import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'sudoku',
  name: 'Sudoku',
  icon: '🔢',
  kind: 'puzzle',
  variants: [
    { id: 'easy', label: 'Easy', note: 'Plenty of numbers to start from.' },
    { id: 'medium', label: 'Medium', note: 'A steady solve.' },
    { id: 'hard', label: 'Hard', note: 'You will want pencil notes.' },
    { id: 'expert', label: 'Expert', note: 'Few numbers, and deep thinking.' },
  ],
  dailyVariant: 'medium',
  blurb: 'Fill the grid so every row, column and box holds 1 to 9.',
  howTo: [
    'Tap a square, then a number.',
    'Notes writes small pencil marks instead.',
    'Turn on Mistakes to see wrong numbers in red.',
  ],
  keys: 'Keys: the arrows move, 1 to 9 fill, Backspace erases, N switches notes.',
};
