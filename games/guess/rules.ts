import { ANSWERS, GUESSES } from './words';

export const WORD_LEN = 5;
export const MAX_GUESSES = 6;

/** 2 = right letter, right place; 1 = in the word, elsewhere; 0 = not in the word (or already accounted for). */
export type Mark = 0 | 1 | 2;
export type KeyMark = 'ok' | 'near' | 'miss';

export interface GuessPuzzle {
  answer: string;
  /** Tries allowed. */
  max: number;
  /** The level insists on hard mode: the switch is on and stays on. */
  forced: boolean;
}
export interface GuessState {
  /** Submitted guesses, lower case, oldest first. */
  guesses: string[];
  /** Hard mode: every revealed hint must be used. Can only be changed while `guesses` is empty. */
  hard: boolean;
}

const split = (s: string): string[] => {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += WORD_LEN) out.push(s.slice(i, i + WORD_LEN));
  return out;
};

let answers: string[] | undefined;
let valid: Set<string> | undefined;
/** The answer list: ~1,800 common words (a fixed shuffle of it is the daily calendar, daily.ts), sorted A-Z. The daily word is a pure function of the seed over this list. */
export const answerList = (): string[] => (answers ??= split(ANSWERS));
/** Every word accepted as a guess (all five-letter ENABLE words, answers included). */
export const isWord = (w: string): boolean => (valid ??= new Set(split(GUESSES))).has(w);

/**
 * Standard two-pass feedback with correct repeated letters: greens are claimed first, then each remaining guess
 * letter turns yellow only while an unclaimed copy of it is left in the answer.
 */
export function feedback(guess: string, answer: string): Mark[] {
  const marks: Mark[] = [0, 0, 0, 0, 0];
  const left: Record<string, number> = {};
  for (let i = 0; i < WORD_LEN; i++) {
    if (guess[i] === answer[i]) marks[i] = 2;
    else left[answer[i]!] = (left[answer[i]!] ?? 0) + 1;
  }
  for (let i = 0; i < WORD_LEN; i++) {
    if (marks[i] === 2) continue;
    const c = guess[i]!;
    if ((left[c] ?? 0) > 0) {
      marks[i] = 1;
      left[c]!--;
    }
  }
  return marks;
}

const ORD = ['1st', '2nd', '3rd', '4th', '5th'];

/** Why `next` breaks hard mode after `guesses`, or null when it is allowed. */
export function hardViolation(guesses: readonly string[], next: string, answer: string): string | null {
  for (const g of guesses) {
    const m = feedback(g, answer);
    for (let i = 0; i < WORD_LEN; i++) {
      if (m[i] === 2 && next[i] !== g[i]) return `${ORD[i]} letter must be ${g[i]!.toUpperCase()}`;
    }
  }
  for (const g of guesses) {
    const m = feedback(g, answer);
    for (let i = 0; i < WORD_LEN; i++) {
      if (m[i] === 0) continue;
      const c = g[i]!;
      let need = 0;
      for (let j = 0; j < WORD_LEN; j++) if (g[j] === c && m[j]! > 0) need++;
      let have = 0;
      for (let j = 0; j < WORD_LEN; j++) if (next[j] === c) have++;
      if (have < need) return need > 1 ? `Guess must contain ${need} ${c.toUpperCase()}s` : `Guess must contain ${c.toUpperCase()}`;
    }
  }
  return null;
}

export const isSolved = (p: GuessPuzzle, s: GuessState): boolean => s.guesses[s.guesses.length - 1] === p.answer;
export const isOver = (p: GuessPuzzle, s: GuessState): boolean => isSolved(p, s) || s.guesses.length >= p.max;

export type Submit = { ok: true; state: GuessState } | { ok: false; reason: string };

/** Try a guess. The reason is a short message for the player. */
export function submitGuess(p: GuessPuzzle, s: GuessState, word: string): Submit {
  if (isOver(p, s)) return { ok: false, reason: 'This game is over' };
  if (!/^[a-z]{5}$/.test(word)) return { ok: false, reason: 'Not enough letters' };
  if (!isWord(word)) return { ok: false, reason: 'Not in the word list' };
  if (s.guesses.includes(word)) return { ok: false, reason: 'Already guessed' };
  if (s.hard) {
    const why = hardViolation(s.guesses, word, p.answer);
    if (why) return { ok: false, reason: why };
  }
  return { ok: true, state: { ...s, guesses: [...s.guesses, word] } };
}

/** Switch hard mode on or off. Refused once a guess has been made. */
export function setHard(s: GuessState, hard: boolean): GuessState {
  return s.guesses.length > 0 ? s : { ...s, hard };
}

/** Best known mark per letter, for colouring the keyboard. */
export function keyMarks(answer: string, guesses: readonly string[]): Record<string, KeyMark> {
  const out: Record<string, KeyMark> = {};
  const rank = { miss: 0, near: 1, ok: 2 } as const;
  for (const g of guesses) {
    const m = feedback(g, answer);
    for (let i = 0; i < WORD_LEN; i++) {
      const k: KeyMark = m[i] === 2 ? 'ok' : m[i] === 1 ? 'near' : 'miss';
      const c = g[i]!;
      if (out[c] === undefined || rank[k] > rank[out[c]!]) out[c] = k;
    }
  }
  return out;
}

const EMOJI = ['⬛', '🟨', '🟩'] as const;
export const emojiRow = (m: readonly Mark[]): string => m.map((x) => EMOJI[x]).join('');
