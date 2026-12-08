import type { GameLogic, ShareCtx } from '../core/types';
import { generate } from './generate';
import { SIZE } from './grid';
import { meta } from './meta';
import { initialState, isComplete, progress, validState } from './play';
import type { CwPuzzle, CwState } from './types';

/** Bump when a seed's grid or clues change (the word list, patterns, fill budget, clue pick) or CwState changes shape. */
const GEN_VERSION = 1;

function clock(ms: number): string {
  const t = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

const game: GameLogic<CwPuzzle, CwState> = {
  ...meta,
  genVersion: GEN_VERSION,
  generate,
  initialState,
  validate: (p, s): s is CwState => validState(p, s),
  isComplete,
  score: (p, s) => ({ solved: isComplete(p, s), moves: s.moves, hints: s.hints }),
  share(p, s, ctx: ShareCtx) {
    const when = ctx.mode === 'daily' ? ctx.day : `#${ctx.seed}`;
    const hints = s.hints === 0 ? 'No hints' : s.hints === 1 ? '1 hint' : `${s.hints} hints`;
    const rows: string[] = [];
    for (let r = 0; r < SIZE; r++) {
      let line = '';
      for (let c = 0; c < SIZE; c++) {
        const i = r * SIZE + c;
        line += p.solution[i] === '#' ? '⬛' : s.f[i] === 'r' ? '🟨' : '🟩';
      }
      rows.push(line);
    }
    return `${meta.name} ${when} — ${clock(ctx.timeMs)}\n${hints}${isComplete(p, s) ? `\n${rows.join('\n')}` : ''}`;
  },
  summary(p, s) {
    const { right, total } = progress(p, s);
    return `${right}/${total}`;
  },
};

export default game;
