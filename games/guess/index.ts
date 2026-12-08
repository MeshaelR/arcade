import { rng } from '../core/prng';
import type { GameLogic } from '../core/types';
import { meta } from './meta';
import { MAX_GUESSES, answerList, emojiRow, feedback, isOver, isSolved } from './rules';
import type { GuessPuzzle, GuessState } from './rules';

export type { GuessPuzzle, GuessState } from './rules';

const game: GameLogic<GuessPuzzle, GuessState> = {
  ...meta,
  genVersion: 1,
  generate: (seed) => ({ answer: rng(seed).pick(answerList()) }),
  initialState: () => ({ guesses: [], hard: false }),
  validate(puzzle, state): state is GuessState {
    if (typeof state !== 'object' || state === null) return false;
    const s = state as Partial<GuessState>;
    if (typeof s.hard !== 'boolean' || !Array.isArray(s.guesses) || s.guesses.length > MAX_GUESSES) return false;
    // a word never follows the winning guess
    return s.guesses.every((g, i) => typeof g === 'string' && /^[a-z]{5}$/.test(g) && (g !== puzzle.answer || i === s.guesses!.length - 1));
  },
  isComplete: isOver,
  score: (p, s) => ({ solved: isSolved(p, s), moves: s.guesses.length, hints: 0 }),
  share(p, s, ctx) {
    const solved = isSolved(p, s);
    const when = ctx.mode === 'daily' && ctx.day ? ctx.day : `#${ctx.seed}`;
    const head = `Five ${when} ${solved ? s.guesses.length : 'X'}/${MAX_GUESSES}${s.hard ? '*' : ''}`;
    return `${head}\n\n${s.guesses.map((g) => emojiRow(feedback(g, p.answer))).join('\n')}`;
  },
  summary: (p, s) => `${isSolved(p, s) ? s.guesses.length : isOver(p, s) ? 'X' : s.guesses.length}/${MAX_GUESSES}`,
};

export default game;
