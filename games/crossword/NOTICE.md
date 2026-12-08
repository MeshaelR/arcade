# Crossword data notice

`words.txt` is a selection from `data-src/common-3-5.txt`, which is derived from:

- ENABLE word list (public domain).
- FrequencyWords by Hermit Dave, derived from OpenSubtitles, CC BY-SA 4.0
  (https://creativecommons.org/licenses/by-sa/4.0/). Only the frequency order was
  used, to cut the list; no counts or ranks are shipped in `words.txt`.
- `data-src/offensive.txt` blocklist (MIT, this project).

The picking rules and hand exclusions are in `tools/pick-words.mjs`, `tools/exclude.txt` and `tools/keep.txt`.
Clues (added later) are written for this project.
