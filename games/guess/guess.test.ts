import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dailySeed } from '../core/daily';
import { CALENDAR_DAYS, calendarDay, calendarIndex } from './daily';
import game from './index';
import type { GuessPuzzle, GuessState } from './index';
import { answerList, feedback, hardViolation, isWord, keyMarks, setHard, submitGuess } from './rules';
import type { Mark } from './rules';

const fb = (g: string, a: string) => feedback(g, a).join('');
const SEEDS_1000 = Array.from({ length: 1000 }, (_, i) => 10000 + ((i * 7919) % 90000));
const puz = (answer: string): GuessPuzzle => ({ answer, max: 6, forced: false });
const play = (answer: string, words: string[], hard = false): GuessState => {
  let s: GuessState = { guesses: [], hard };
  for (const w of words) {
    const r = submitGuess(puz(answer), s, w);
    if (!r.ok) throw new Error(`${w}: ${r.reason}`);
    s = r.state;
  }
  return s;
};

describe('determinism and validity', () => {
  it('the same seed gives a deep-equal puzzle', () => {
    for (const seed of SEEDS_1000) expect(game.generate(seed, 'normal')).toEqual(game.generate(seed, 'normal'));
  });
  it('1,000 seeds all give a playable answer', () => {
    const seen = new Set<string>();
    for (const seed of SEEDS_1000) {
      const { answer } = game.generate(seed, 'normal');
      expect(answer).toMatch(/^[a-z]{5}$/);
      expect(isWord(answer)).toBe(true);
      expect(answerList()).toContain(answer);
      // a fresh state is playable and the answer solves it
      const s = play(answer, [answer]);
      expect(game.isComplete(game.generate(seed, 'normal'), s)).toBe(true);
      expect(game.score(game.generate(seed, 'normal'), s)).toEqual({ solved: true, moves: 1, hints: 0 });
      seen.add(answer);
    }
    expect(seen.size).toBeGreaterThan(600); // seeds spread over the list
  });
  it('is pinned to genVersion 2 (bump genVersion if this changes)', () => {
    expect(game.genVersion).toBe(2);
    expect([1, 48213, 99999].map((s) => game.generate(s, 'normal').answer)).toEqual(['press', 'flute', 'witty']);
  });
  it('the daily word is a pure function of the day, so two devices agree', () => {
    const word = (day: string) => game.generate(dailySeed('guess', day), 'normal').answer;
    expect(word('2026-12-08')).toBe('think');
    expect(word('2026-12-08')).toBe(word('2026-12-08'));
  });
  it('the daily calendar never repeats a word within a full pass of the answer list', () => {
    const n = answerList().length;
    const words = Array.from({ length: n }, (_, i) => game.generate(dailySeed('guess', calendarDay(i)), 'normal').answer);
    expect(new Set(words).size).toBe(n);
  });
  it('no repeat in the five years from the first day this shipped (or a full pass, if the list is shorter)', () => {
    const start = calendarIndex('2026-12-08');
    const span = Math.min(1825, answerList().length);
    const words = Array.from({ length: span }, (_, i) => game.generate(dailySeed('guess', calendarDay(start + i)), 'normal').answer);
    expect(new Set(words).size).toBe(span);
  });
  it('the calendar has no hash collisions in its whole range', () => {
    const seen = new Set<number>();
    for (let i = 0; i < CALENDAR_DAYS; i++) seen.add(dailySeed('guess', calendarDay(i)));
    expect(seen.size).toBe(CALENDAR_DAYS);
  });
  it('calendar dates round-trip (leap years, month ends)', () => {
    expect(calendarDay(0)).toBe('2026-01-01');
    expect(calendarDay(calendarIndex('2028-02-29'))).toBe('2028-02-29');
    expect(calendarDay(calendarIndex('2026-12-31') + 1)).toBe('2027-01-01');
    expect(calendarDay(CALENDAR_DAYS - 1)).toBe('2040-12-31');
  });
});

describe('word lists', () => {
  const words = (name: string) => readFileSync(`${import.meta.dirname}/../../data-src/${name}`, 'utf8').split(/\r?\n/).filter(Boolean);
  const enable5 = words('enable1.txt').filter((w) => /^[a-z]{5}$/.test(w));
  const blocked = new Set(words('blocklist.txt').filter((l) => !l.startsWith('#')).map((w) => w.toLowerCase()));
  const answers = answerList();

  it('guesses are exactly the five-letter ENABLE words', () => {
    expect(enable5.length).toBeGreaterThan(8000);
    for (const w of enable5) expect(isWord(w)).toBe(true);
    expect(isWord('zzzzz')).toBe(false);
    expect(isWord('abcde')).toBe(false);
    expect(isWord('house')).toBe(true);
  });
  it('answers: about 1,800 distinct (>= 1,700), sorted, five letters, all valid guesses', () => {
    expect(answers.length).toBeGreaterThan(1700);
    expect(answers.length).toBeLessThan(2100);
    expect(new Set(answers).size).toBe(answers.length);
    expect([...answers].sort()).toEqual(answers);
    for (const w of answers) {
      expect(w).toMatch(/^[a-z]{5}$/);
      expect(isWord(w)).toBe(true);
    }
  });
  it('answers leave out US-only spellings, crude words and proper-noun look-alikes the review removed', () => {
    const out = 'color honor favor armor humor labor rigor rumor savor valor vapor vigor arbor fiber liter saber moldy grope obese noose bigot spook pansy harpy cupid trump homer titan'.split(' ');
    for (const w of out) expect(answers, w).not.toContain(w);
    for (const w of ['color', 'honor', 'fiber', 'liter', 'saber', 'grope', 'obese']) expect(isWord(w), w).toBe(true); // still valid guesses
  });
  it('answers hold no blocked words and no plain -s plurals or -ed past tenses', () => {
    const all = new Set(enable5.concat(words('enable1.txt').filter((w) => w.length === 4)));
    const include = new Set(readFileSync(`${import.meta.dirname}/tools/include.txt`, 'utf8').split(/\s+/));
    for (const w of answers) {
      expect(blocked.has(w), w).toBe(false);
      if (include.has(w)) continue; // reviewed by hand (chaos, yours, greed...)
      if (w.endsWith('s') && !w.endsWith('ss')) expect(all.has(w.slice(0, -1)), `${w} looks like a plural`).toBe(false);
      if (w.endsWith('ed')) expect(all.has(w.slice(0, -1)) || all.has(w.slice(0, -2)), `${w} looks like a past tense`).toBe(false);
    }
  });
});

describe('feedback with repeated letters', () => {
  // 2 = green, 1 = yellow, 0 = grey; each row worked out by hand
  it.each([
    ['crane', 'crane', '22222'],
    ['house', 'crane', '00002'],
    ['speed', 'abide', '00101'], // two e, the answer has one: only the first e is yellow
    ['allay', 'label', '11100'], // the second a finds no spare a
    ['geese', 'elate', '01002'], // the green last e leaves one spare e: only the first of the other two is yellow
    ['sassy', 'glass', '11020'], // the green s is claimed first, one spare s stays for the first s
    ['llama', 'hello', '11000'], // two l in the answer, two yellows
    ['error', 'refer', '11002'],
    ['eerie', 'where', '10102'],
    ['mamma', 'ahead', '01001'],
    ['floor', 'robot', '00121'],
    ['eerie', 'crane', '00102'],
    ['robot', 'floor', '11020'],
  ] as [string, string, string][])('%s vs %s is %s', (guess, answer, expected) => {
    expect(fb(guess, answer)).toBe(expected);
    expect(fb(guess, answer)).toBe(reference(guess, answer));
  });

  it('a green claims its letter before an earlier copy of it can turn yellow', () => {
    // guess "eerie" against "crane": the only e is the green one at the end, so the first two e stay grey
    expect(fb('eerie', 'crane')).toBe('00102');
    expect(fb('speed', 'creep')).toBe(reference('speed', 'creep'));
  });

  it('matches an independent reference implementation on 3,000 random pairs', () => {
    const list = answerList();
    for (let i = 0; i < 3000; i++) {
      const a = list[(i * 131) % list.length]!;
      const g = list[(i * 977 + 13) % list.length]!;
      expect(fb(g, a)).toBe(reference(g, a));
    }
  });
});

/** Independent reference: count-based, not the production algorithm. */
function reference(guess: string, answer: string): string {
  const out: Mark[] = [];
  for (let i = 0; i < 5; i++) {
    const c = guess[i]!;
    if (c === answer[i]) {
      out.push(2);
      continue;
    }
    // yellow iff, among non-green positions, this is among the first N occurrences of c in the guess where N = answer copies of c not green
    const greenCopies = [...answer].filter((x, j) => x === c && guess[j] === c).length;
    const spare = [...answer].filter((x) => x === c).length - greenCopies;
    const earlierNonGreen = [...guess.slice(0, i)].filter((x, j) => x === c && answer[j] !== c).length;
    out.push(earlierNonGreen < spare ? 1 : 0);
  }
  return out.join('');
}

describe('state and rules', () => {
  const answer = 'crane';
  it('starts empty, normal mode, JSON-safe, and validates', () => {
    const s = game.initialState(puz(answer));
    expect(s).toEqual({ guesses: [], hard: false });
    expect(game.validate!(puz(answer), JSON.parse(JSON.stringify(s)))).toBe(true);
  });
  it('rejects short words, non-words and repeats; accepts real ones', () => {
    const s0 = game.initialState(puz(answer));
    expect(submitGuess(puz(answer), s0, 'cran')).toEqual({ ok: false, reason: 'Not enough letters' });
    expect(submitGuess(puz(answer), s0, 'zzzzz')).toEqual({ ok: false, reason: 'Not in the word list' });
    const s1 = play(answer, ['house']);
    expect(submitGuess(puz(answer), s1, 'house')).toEqual({ ok: false, reason: 'Already guessed' });
    expect(submitGuess(puz(answer), s1, 'plate').ok).toBe(true);
  });
  it('wins on the answer, loses after six wrong guesses, and refuses guesses afterwards', () => {
    const won = play(answer, ['house', 'crane']);
    expect(game.isComplete(puz(answer), won)).toBe(true);
    expect(game.score(puz(answer), won)).toEqual({ solved: true, moves: 2, hints: 0 });
    expect(submitGuess(puz(answer), won, 'plate')).toEqual({ ok: false, reason: 'This game is over' });
    const lost = play(answer, ['house', 'plate', 'ghost', 'mouth', 'light', 'blind']);
    expect(game.isComplete(puz(answer), lost)).toBe(true);
    expect(game.score(puz(answer), lost)).toEqual({ solved: false, moves: 6, hints: 0 });
    expect(submitGuess(puz(answer), lost, 'crane').ok).toBe(false);
    const sixth = play(answer, ['house', 'plate', 'ghost', 'mouth', 'light', 'crane']);
    expect(game.score(puz(answer), sixth)).toEqual({ solved: true, moves: 6, hints: 0 });
    expect(game.isComplete(puz(answer), play(answer, ['house']))).toBe(false);
  });
  it('hard mode can be switched only before the first guess', () => {
    const s0 = game.initialState(puz(answer));
    expect(setHard(s0, true).hard).toBe(true);
    expect(setHard(setHard(s0, true), false).hard).toBe(false);
    const s1 = play(answer, ['house']);
    expect(setHard(s1, true)).toBe(s1);
  });
  it('validate refuses unreadable states', () => {
    const v = (x: unknown) => game.validate!(puz(answer), x);
    expect(v(null)).toBe(false);
    expect(v({})).toBe(false);
    expect(v({ guesses: ['house'], hard: 'yes' })).toBe(false);
    expect(v({ guesses: ['hous'], hard: false })).toBe(false);
    expect(v({ guesses: ['HOUSE'], hard: false })).toBe(false);
    expect(v({ guesses: Array(7).fill('house'), hard: false })).toBe(false);
    expect(v({ guesses: ['crane', 'house'], hard: false })).toBe(false); // a guess after the win
    expect(v({ guesses: ['house', 'crane'], hard: true })).toBe(true);
  });
});

describe('hard mode', () => {
  const answer = 'crane';
  it('greens must stay in place', () => {
    const s = play(answer, ['crowd'], true); // c r green, o w d grey
    expect(submitGuess(puz(answer), s, 'plate')).toEqual({ ok: false, reason: '1st letter must be C' });
    expect(submitGuess(puz(answer), s, 'cheat')).toEqual({ ok: false, reason: '2nd letter must be R' });
    expect(submitGuess(puz(answer), s, 'crane').ok).toBe(true);
  });
  it('yellows must be reused', () => {
    const s = play(answer, ['nasty'], true); // n and a are in CRANE, neither in place
    expect(hardViolation(s.guesses, 'blimp', answer)).toBe('Guess must contain N');
    expect(hardViolation(s.guesses, 'blame', answer)).toBe('Guess must contain N');
    expect(hardViolation(s.guesses, 'ocean', answer)).toBeNull();
    expect(submitGuess(puz(answer), s, 'ocean').ok).toBe(true);
    expect(submitGuess(puz(answer), s, 'blimp')).toEqual({ ok: false, reason: 'Guess must contain N' });
    const t = play(answer, ['train'], true); // r and a are green, n is yellow
    expect(hardViolation(t.guesses, 'blame', answer)).toBe('2nd letter must be R');
    expect(hardViolation(t.guesses, 'crowd', answer)).toBe('3rd letter must be A');
    expect(hardViolation(t.guesses, 'crane', answer)).toBeNull();
  });
  it('needs as many copies of a letter as were revealed', () => {
    // BOBBY against ABBEY: one b green, one yellow, the third grey, so the next guess needs two b
    expect(feedback('bobby', 'abbey').join('')).toBe('10202');
    expect(hardViolation(['bobby'], 'xxbxy', 'abbey')).toBe('Guess must contain 2 Bs');
    expect(hardViolation(['bobby'], 'xxbby', 'abbey')).toBeNull();
    expect(hardViolation(['bobby'], 'abbey', 'abbey')).toBeNull();
    expect(hardViolation(['bobby'], 'plate', 'abbey')).toBe('3rd letter must be B');
  });
  it('normal mode has no such rule', () => {
    const s = play(answer, ['crowd'], false);
    expect(submitGuess(puz(answer), s, 'plate').ok).toBe(true);
  });
});

describe('keyboard colours', () => {
  it('keeps the best mark per letter', () => {
    const m = keyMarks('crane', ['house', 'train', 'abbey']);
    expect(m.e).toBe('ok'); // yellow nowhere, green in house
    expect(m.r).toBe('ok');
    expect(m.a).toBe('ok'); // yellow in abbey, green in train
    expect(m.n).toBe('near');
    expect(m.i).toBe('miss');
    expect(m.h).toBe('miss');
    expect(m.z).toBeUndefined();
  });
  it('never downgrades a green', () => {
    expect(keyMarks('crane', ['crowd', 'ocean']).c).toBe('ok');
  });
});

describe('share text', () => {
  const ctx = { mode: 'daily' as const, day: '2026-12-08', seed: 1, variant: 'normal', timeMs: 5000 };
  it('shows the day, n/6, and the emoji grid', () => {
    const p = puz('crane');
    const s = play('crane', ['house', 'train', 'crane']);
    expect(game.share(p, s, ctx)).toBe(`3/6

${emoji('house', 'crane')}
${emoji('train', 'crane')}
🟩🟩🟩🟩🟩`);
  });
  it('marks hard mode with a star, uses #seed for random puzzles, and X/6 for a loss', () => {
    const p = puz('crane');
    const lost: GuessState = { guesses: ['house', 'plate', 'ghost', 'mouth', 'light', 'blind'], hard: true };
    const text = game.share(p, lost, { ...ctx, mode: 'random', day: undefined, seed: 48213 });
    expect(text.split('\n')[0]).toBe('X/6*');
    expect(text.split('\n').length).toBe(2 + 6);
    const win = play('crane', ['crane'], true);
    expect(game.share(p, win, ctx).split('\n')[0]).toBe('1/6*');
  });
  it('summary reads n/6, X/6 after a loss', () => {
    const p = puz('crane');
    expect(game.summary!(p, play('crane', ['house']))).toBe('1/6');
    expect(game.summary!(p, play('crane', ['house', 'crane']))).toBe('2/6');
    expect(game.summary!(p, play('crane', ['house', 'plate', 'ghost', 'mouth', 'light', 'blind']))).toBe('X/6');
  });
});

function emoji(guess: string, answer: string): string {
  return feedback(guess, answer)
    .map((m) => ['⬛', '🟨', '🟩'][m])
    .join('');
}

describe('levels', () => {
  it('hard forces hard mode, expert also takes one guess away, and the answer is the same at every level', () => {
    for (const seed of SEEDS_1000.slice(0, 50)) {
      const { answer } = game.generate(seed, 'normal');
      expect(game.generate(seed, 'normal')).toEqual({ answer, max: 6, forced: false });
      expect(game.generate(seed, 'hard')).toEqual({ answer, max: 6, forced: true });
      expect(game.generate(seed, 'expert')).toEqual({ answer, max: 5, forced: true });
    }
    expect(game.initialState(game.generate(12345, 'normal')).hard).toBe(false);
    expect(game.initialState(game.generate(12345, 'expert')).hard).toBe(true);
  });
  it('expert is lost after five', () => {
    const p: GuessPuzzle = { answer: 'crane', max: 5, forced: true };
    let s = game.initialState(p);
    for (const w of ['house', 'plate']) s = { ...s, guesses: [...s.guesses, w] };
    expect(game.isComplete(p, s)).toBe(false);
    s = { ...s, guesses: ['house', 'house', 'house', 'house', 'house'] };
    expect(game.isComplete(p, s)).toBe(true);
    expect(game.score(p, s).solved).toBe(false);
    expect(game.summary!(p, s)).toBe('X/5');
  });
});
