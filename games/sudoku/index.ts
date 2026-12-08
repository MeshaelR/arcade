import type { GameLogic } from '../core/types';
import { generatePuzzle } from './generate';
import type { SudokuPuzzle } from './generate';
import { meta } from './meta';
import { initialState, isComplete, validState } from './rules';
import type { SudokuState } from './rules';

export type { SudokuPuzzle } from './generate';
export type { SudokuState } from './rules';

/** m:ss, or h:mm:ss from an hour up. */
export function fmtClock(ms: number): string {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const logic: GameLogic<SudokuPuzzle, SudokuState> = {
  ...meta,
  // v1: first release. Bump when generate() output for a seed or the shape of SudokuState changes.
  genVersion: 1,
  generate: (seed, variant) => generatePuzzle(seed, variant),
  initialState,
  validate: (p, s): s is SudokuState => validState(p, s),
  isComplete,
  score: (p, s) => ({ solved: isComplete(p, s), moves: s.m, hints: s.h + s.x }),
  share: (p, s, ctx) => {
    const label = meta.variants.find((v) => v.id === p.variant)?.label ?? p.variant;
    const which = ctx.mode === 'daily' && ctx.day ? ctx.day : `#${ctx.seed}`;
    const hints = s.h + s.x;
    return `Sudoku ${label} ${which} — ${fmtClock(ctx.timeMs)}${hints > 0 ? ` · ${hints} ${hints === 1 ? 'hint' : 'hints'}` : ''}`;
  },
  summary: (p, s) => {
    let open = 0;
    let total = 0;
    for (let i = 0; i < 81; i++) {
      if (p.givens.charCodeAt(i) !== 48) continue;
      total++;
      if (s.g.charCodeAt(i) !== 48) open++;
    }
    return `${open}/${total}`;
  },
};

export default logic;
