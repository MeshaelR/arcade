import type { GameMeta } from '../core/types';

/** The shell's own fixture game: hidden from Home and the board, reachable at /play/demo. Owned by nobody. */
export const meta: GameMeta = {
  id: 'demo',
  name: 'Demo',
  icon: '🧪',
  kind: 'puzzle',
  variants: [
    { id: 'a', label: 'Variant A' },
    { id: 'b', label: 'Variant B' },
  ],
  dailyVariant: 'a',
  blurb: 'A fixture game the shell tests drive.',
  hidden: true,
};
