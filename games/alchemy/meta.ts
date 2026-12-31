import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'alchemy',
  name: 'Alchemy',
  icon: '⚗️',
  kind: 'sandbox',
  variants: [
    { id: 'sandbox', label: 'Sandbox' },
  ],
  dailyVariant: 'sandbox',
  blurb: 'Combine elements to discover new ones. There are 120 to find.',
  howTo: [
    'Tap two elements to mix them.',
    'A faded element has nothing new left to make.',
    'Your collection is saved as you go, so come back any time.',
  ],
};
