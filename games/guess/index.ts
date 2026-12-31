import type { GameLogic } from '../core/types';
import { answerForSeed } from './daily';
import { meta } from './meta';
import { MAX_GUESSES, emojiRow, feedback, isOver, isSolved } from './rules';
import type { GuessPuzzle, GuessState } from './rules';

export type { GuessPuzzle, GuessState } from './rules';

const game: GameLogic<GuessPuzzle, GuessState> = {
  ...meta,
  genVersion: 2,
  generate: (seed, variant) => ({ answer: answerForSeed(seed), max: variant === 'expert' ? 5 : MAX_GUESSES, forced: variant === 'hard' || variant === 'expert' }),
  initialState: (p) => ({ guesses: [], hard: p.forced }),
  validate(puzzle, state): state is GuessState {
    if (typeof state !== 'object' || state === null) return false;
    const s = state as Partial<GuessState>;
    if (typeof s.hard !== 'boolean' || !Array.isArray(s.guesses) || s.guesses.length > puzzle.max || (puzzle.forced && !s.hard)) return false;
    // a word never follows the winning guess
    return s.guesses.every((g, i) => typeof g === 'string' && /^[a-z]{5}$/.test(g) && (g !== puzzle.answer || i === s.guesses!.length - 1));
  },
  isComplete: isOver,
  score: (p, s) => ({ solved: isSolved(p, s), moves: s.guesses.length, hints: 0 }),
  share(p, s) {
    const solved = isSolved(p, s);
    // the shell writes the first line (icon, name, day or seed) and the link
    const head = `${solved ? s.guesses.length : 'X'}/${p.max}${s.hard ? '*' : ''}`;
    return `${head}\n\n${s.guesses.map((g) => emojiRow(feedback(g, p.answer))).join('\n')}`;
  },
  summary: (p, s) => `${isSolved(p, s) ? s.guesses.length : isOver(p, s) ? 'X' : s.guesses.length}/${p.max}`,
};

export default game;
