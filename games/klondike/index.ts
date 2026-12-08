import { hashSeed } from '../core/prng';
import type { GameLogic } from '../core/types';
import { dealFrom } from './deal';
import { dealList } from './deals';
import { meta } from './meta';
import { foundTotal, initialKState, isWon, wellFormed } from './rules';
import type { KPuzzle, KState } from './rules';

const label = (variant: string): string => meta.variants.find((v) => v.id === variant)?.label ?? variant;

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
    const v = variant === 'draw3' ? 'draw3' : 'draw1';
    const list = dealList(v);
    const deal = list[hashSeed(`klondike:${v}:${seed}`) % list.length]!;
    return dealFrom(deal, v === 'draw3' ? 3 : 1, seed, v);
  },
  initialState: initialKState,
  validate: (p, s): s is KState => wellFormed(p, s),
  isComplete: (_p, s) => isWon(s),
  score: (_p, s) => ({ solved: isWon(s), moves: s.moves, hints: s.hints }),
  share: (p, s, ctx) => `Klondike ${label(p.variant)} ${ctx.mode === 'daily' ? ctx.day : `#${ctx.seed}`} — ${clock(ctx.timeMs)}, ${s.moves} moves`,
  summary: (_p, s) => `${foundTotal(s)}/52`,
};

export default logic;
