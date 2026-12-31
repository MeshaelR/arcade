import type { GameMeta } from '../core/types';

export const meta: GameMeta = {
  id: 'cove',
  name: 'Coaster Cove',
  icon: '🎢',
  kind: 'sandbox',
  layout: 'table',
  variants: [{ id: 'park', label: 'Park' }],
  dailyVariant: 'park',
  blurb: 'Build a seaside theme park and ride your own coasters.',
  howTo: [
    'Drag to look around, pinch to zoom, twist to turn.',
    'Pick a ride, shop or scenery below, tap the map to place it, then Build.',
    'Rides and shops need a path to the entrance before guests can visit.',
    'Tap a ride to set its price, service it or change its track. Ride cam puts you on board.',
    'The trophy shows your next goal. The park only runs while it is open on your screen.',
  ],
  keys: 'Keys: Space pauses, plus and minus zoom, R turns the view, Escape closes a panel.',
};
