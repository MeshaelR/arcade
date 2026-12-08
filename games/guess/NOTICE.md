# Five: data notice

One line per data file shipped in this folder (format from the root NOTICE).

games/guess/words.ts (GUESSES) - ENABLE word list (ENABLE2K, Alan Beale et al.), via data-src/enable1.txt, https://raw.githubusercontent.com/dolph/dictionary/master/enable1.txt - public domain - the 8,636 five-letter words, concatenated
games/guess/words.ts (ANSWERS) - the five-letter ENABLE words that appear in data-src/freq.txt (FrequencyWords by Hermit Dave, derived from OpenSubtitles, https://github.com/hermitdave/FrequencyWords, CC BY-SA 4.0), minus data-src/offensive.txt - CC BY-SA 4.0 for the selection; the file carries no counts or ranks and is sorted A-Z - plurals in -s/-es/-ies and past tenses in -ed removed by script, names, slang, crude and obscure words removed by eye (tools/exclude.txt), a few common words added back by eye (tools/include.txt)
games/guess/tools/exclude.txt, games/guess/tools/include.txt - written for this project - MIT - the hand review of the answer list

Attribution: "FrequencyWords by Hermit Dave, derived from OpenSubtitles", licensed CC BY-SA 4.0 (https://creativecommons.org/licenses/by-sa/4.0/).
The answer list is NOT the New York Times list and was not built from it or from any list of it.
Regenerate with `node games/guess/tools/build-words.mjs` (and `--candidates` to review). Any change to words.ts that alters the
daily word for an existing seed must bump `genVersion` in games/guess/index.ts.
