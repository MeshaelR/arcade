import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'spider',
  name: 'Spider',
  icon: '🕷️',
  kind: 'puzzle',
  variants: [
    { id: '1suit', label: '1-suit' },
    { id: '2suit', label: '2-suit' },
    { id: '4suit', label: '4-suit' },
  ],
  dailyVariant: '2suit',
  blurb: 'Spider solitaire.',
};
