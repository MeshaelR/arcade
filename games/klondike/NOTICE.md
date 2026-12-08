# Klondike: data and attribution

There is no third-party data in this game.

- `deal-lists.ts` holds deal seeds (plain integers, delta-encoded): 3,418 for Draw 1 and 3,492 for Draw 3.
  Each one was proven winnable by `solver.ts` within 40,000 search nodes. They are written by
  `tools/scan.ts` (see the header of that file for how to rebuild them) and are original to this project.
- Cards, the card back and all glyphs are drawn in CSS from the system font. No images, no copied card art.
- The rules are the standard public rules of Klondike (unlimited passes through the stock).
