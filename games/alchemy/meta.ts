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
  blurb: 'Combine elements to discover new ones.',
};
