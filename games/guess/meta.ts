import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'guess',
  name: 'Five',
  icon: '🔤',
  kind: 'puzzle',
  // One variant: hard mode is a switch stored in the game state (it can only be flipped before the first guess).
  variants: [{ id: 'normal', label: 'Standard' }],
  dailyVariant: 'normal',
  // the last row takes about 1.1 s to flip, and a win bounces after that
  completeDelayMs: 1700,
  blurb: 'Guess the five-letter word in six tries. Green is right, yellow is in the word elsewhere, grey is not in it.',
};
