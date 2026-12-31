import type { GameMeta } from '../core/types';

export const meta: GameMeta = {
  id: 'kindlewood',
  name: 'Kindlewood',
  icon: '🔥',
  kind: 'sandbox',
  layout: 'table',
  variants: [{ id: 'camp', label: 'Camp' }],
  dailyVariant: 'camp',
  blurb: 'Play woodland cards to warm the camp. Collect charms and keep your fire alive for eight nights.',
  howTo: [
    'Tap up to five cards, then Play hand. Pairs, runs and matching suits give more warmth.',
    'Reach the warmth goal before you run out of hands. Discard swaps the cards you picked.',
    'Fill Blaze, then tap it to double your next hand.',
    'After each night, pick a charm to keep for the rest of the run.',
    'The book shows every hand. The gear has sound, card order and a fresh run.',
  ],
  keys: 'Keys: 1 to 8 pick cards, Enter plays, D discards, B turns Blaze on, Escape clears.',
};
