# Crossword data notice

`words.txt` is a selection from `data-src/common-3-5.txt`, which is derived from:

- ENABLE word list (public domain).
- FrequencyWords by Hermit Dave, derived from OpenSubtitles, CC BY-SA 4.0
  (https://creativecommons.org/licenses/by-sa/4.0/). Only the frequency order was
  used, to cut the list; no counts or ranks are shipped in `words.txt`.
- `data-src/blocklist.txt` blocklist (MIT, this project).

The picking rules and hand exclusions are in `tools/pick-words.mjs`, `tools/exclude.txt` and `tools/keep.txt`;
`tools/extra.txt` lists the words added by hand afterwards (plurals and other everyday words the rules drop). A bank of
2,988 words allowed only about 8,000 different grids at 0-4 blocks; the 3,900 now in it allow about 40,000, which is
what keeps the daily puzzle from repeating (the fill space grows roughly with the 8th power of the word count).
Clues (added later) are written for this project.

## Clues

`clues.json` (3,900 words, two clues each: plain and trickier) was written for this project in 2026 by Claude
(Anthropic) from the word list, then edited by hand for ambiguity and tone. The clues are original wording, with no text
taken from any published crossword or dictionary. They are released with the rest of the project. The 5x5 fill
list is exactly the keys of `clues.json`.

`clues-long.json` (833 words of six and seven letters, two clues each) was written for this project by Claude (Anthropic)
on 2026-12-31 for the 7x7 and 9x9 grids. The words are everyday English, chosen by hand and checked against the ENABLE list
(public domain) and the blocklist above. The 5x5 grids do not use them.
