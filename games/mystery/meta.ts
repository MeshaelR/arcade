import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'mystery',
  name: 'Alibi',
  icon: '🕵️',
  kind: 'puzzle',
  variants: [
    { id: 'easy', label: 'Easy', note: 'Four suspects, two things to work out.' },
    { id: 'normal', label: 'Normal', note: 'Four suspects, three things to work out.' },
    { id: 'hard', label: 'Hard', note: 'Five suspects, and longer chains of clues.' },
    { id: 'expert', label: 'Mastermind', note: 'Five suspects, and hardly a straight answer among them.' },
  ],
  dailyVariant: 'normal',
  blurb: 'Work out who did it from the clues.',
  howTo: [
    'Tap a square once for ✕ (ruled out), again for ✓ (certain).',
    'A ✓ crosses out the rest of its row and column for you.',
    'Tap a clue to strike it off once you have used it.',
    'Ready? Accuse. You get three chances.',
  ],
};
