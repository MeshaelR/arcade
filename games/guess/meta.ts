import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'guess',
  name: 'Five',
  icon: '🔤',
  kind: 'puzzle',
  variants: [
    { id: 'normal', label: 'Normal' },
    { id: 'hard', label: 'Hard' },
  ],
  dailyVariant: 'normal',
  blurb: 'Guess the five-letter word in six tries.',
};
