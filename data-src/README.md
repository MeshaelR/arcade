# data-src

Source word data for the games. **Not bundled** into the web app or the Docker
runtime image (see `.dockerignore`; the Vite root is `web/`, so nothing here is
imported unless a game imports it). Games derive their own lists from these
files at build/authoring time and ship only the result.

| File | What | Source | Licence |
| --- | --- | --- | --- |
| `enable1.txt` | ENABLE word list, 172,823 lowercase words, one per line | https://raw.githubusercontent.com/dolph/dictionary/master/enable1.txt (ENABLE2K by Alan Beale et al.) | Public domain |
| `freq.txt` | Top 60,000 English words by frequency, `word<TAB>count`, most frequent first | https://github.com/hermitdave/FrequencyWords, `content/2018/en/en_full.txt` (first 60,000 lines; built from OpenSubtitles 2018) | **CC BY-SA 4.0** (content; the repo's code is MIT) |
| `blocklist.txt` | Words the generators must never produce by accident (slurs, profanity, sexual and drug terms, words unpleasant in a family game, and a few words better kept out of random letter noise), with inflections (482 entries). Being listed does not mean a word is offensive; see the header of the file. | Written for this project | MIT, like the code |
| `common-3-5.txt` | Derived: `word<TAB>frequency rank` | `node data-src/derive.mjs` | Derived from the above; the frequency ranks come from CC BY-SA data (see below) |

## Licence note on freq.txt (CC BY-SA)

No permissively licensed (public domain, MIT, CC BY) frequency list of 60,000
words was reachable with a verifiable licence. Checked and rejected:

- Leipzig Corpora Collection: its terms page says CC BY-NC (non-commercial).
- Peter Norvig's `count_1w.txt`: the MIT grant on his page covers the code; the
  data's licence (Google Web Trillion Word Corpus) is not stated.
- `orgtre/google-books-ngram-frequency`: no licence file, and only 10,000 words.

So `freq.txt` and anything copied out of it (including the rank column of
`common-3-5.txt`) is CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/
Attribution: "FrequencyWords by Hermit Dave, derived from OpenSubtitles". If a
game ships ranks or counts, that shipped data must stay CC BY-SA 4.0 and keep
this attribution (see NOTICE). A game that ships only a word list with no
frequency information, or uses the order only to cut a list, should still
credit it. Replace this file with a permissive source if one turns up.

The count column in `freq.txt` is the OpenSubtitles occurrence count. Entries
are not filtered: it contains names, contractions and non-words, which
`derive.mjs` drops by intersecting with ENABLE.

## How common-3-5.txt is derived

`derive.mjs` takes the first 25,000 rows of `freq.txt` (rank = line number),
keeps words of 3 to 5 letters that are in `enable1.txt` and not in
`blocklist.txt`, and writes `word<TAB>rank`. Run `node data-src/derive.mjs` to
regenerate it (Node 24, no dependencies).
