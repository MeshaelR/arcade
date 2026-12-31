import { hashSeed } from '../core/prng';
import type { GameLogic } from '../core/types';
import { dealFrom } from './deal';
import { dealList } from './deals';
import { meta } from './meta';
import { foundTotal, initialKState, isWon, wellFormed } from './rules';
import type { KPuzzle, KState } from './rules';

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

const logic: GameLogic<KPuzzle, KState> = {
  ...meta,
  genVersion: 1,
  /**
   * The puzzle seed picks one of the listed, solver-verified winnable deals (deals.json), and that deal seed
   * is shuffled with the shared PRNG. So every daily and every random puzzle can be won.
   */
  generate(seed, variant) {
    const strict = variant === 'strict3';
    // the strict level deals from the Draw 3 list, but not the deal Draw 3 gives for the same number
    const v = strict || variant === 'draw3' ? 'draw3' : 'draw1';
    const list = dealList(v);
    const deal = list[hashSeed(`klondike:${strict ? 'strict3' : v}:${seed}`) % list.length]!;
    const p = dealFrom(deal, v === 'draw3' ? 3 : 1, seed, strict ? 'strict3' : v);
    return strict ? { ...p, strict } : p;
  },
  initialState: initialKState,
  validate: (p, s): s is KState => wellFormed(p, s),
  isComplete: (_p, s) => isWon(s),
  score: (_p, s) => ({ solved: isWon(s), moves: s.moves, hints: s.hints }),
  share: (_p, s, ctx) => `${clock(ctx.timeMs)}, ${s.moves} moves`,
  summary: (_p, s) => `${foundTotal(s)}/52`,
};

export default logic;
