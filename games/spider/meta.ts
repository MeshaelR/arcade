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
  blurb:
    'Spider solitaire with two decks. Build runs down from King to Ace in one suit and each finished run flies off to the top; clear all eight to win. Drag a card, or the run on top of it, onto another column. Tap a card to send its run to the best column, and tap it again for the next one. Tap the stock to deal a row (every column needs a card first, unless fewer than ten cards are left). Shift-click or right-click selects a run, then click a column. Keys: D deals, U undoes, H gives a hint, the arrows and Enter play. Cards shaded dark are not part of the run that can move. In 2 or 4 suits the four-colour deck (About page) makes the suits easier to tell apart. Every deal has a winning line.',
  // the last run flies off, then the cards fall: the sheet waits for both (about 3.2 s)
  completeDelayMs: 3200,
  layout: 'table',
};
