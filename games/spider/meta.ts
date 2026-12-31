import type { GameMeta } from '../core/types';

/** Static metadata only: NO heavy imports (the home screen loads this without loading game code). */
export const meta: GameMeta = {
  id: 'spider',
  name: 'Spider',
  icon: '🕷️',
  kind: 'puzzle',
  variants: [
    { id: 's1', label: '1 suit' },
    { id: 's2', label: '2 suits' },
    { id: 's4', label: '4 suits' },
  ],
  dailyVariant: 's2',
  blurb: 'Solitaire with two decks: build runs from King down to Ace in one suit. Clear all eight to win. Every deal has a winning line.',
  howTo: [
    'Drag a card, or the run on top of it, onto another column.',
    'Or tap a card: its run goes to the best column. Tap again for the next one.',
    'Tap the stock to deal a row. Every column needs a card first, unless fewer than ten cards are left.',
    'Cards shaded dark are not part of the run that can move.',
    'A four-colour deck, which makes the suits easier to tell apart, is in Settings.',
  ],
  keys: 'Keys: the arrows and Enter play, D deals, U undoes, H gives a hint. Shift-click or right-click selects a run, then click a column.',
  // the last run flies off, then the cards fall: the sheet waits for both (about 3.2 s)
  completeDelayMs: 3200,
  layout: 'table',
};
