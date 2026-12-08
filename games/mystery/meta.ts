import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'mystery',
  name: 'Alibi',
  icon: '🕵️',
  kind: 'puzzle',
  variants: [
    { id: 'easy', label: 'Easy' },
    { id: 'normal', label: 'Normal' },
    { id: 'hard', label: 'Hard' },
  ],
  dailyVariant: 'normal',
  blurb: 'Work out who did it from the clues.',
};
