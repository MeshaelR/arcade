import type { GameLogic, ShareCtx } from '../core/types';
import { closedUnsolved, freshState, MAX_WRONG, ticks, UNDO_CAP } from './board';
import { generate } from './generate';
import { meta } from './meta';
import type { AlibiPuzzle, AlibiState } from './types';

export type { AlibiPuzzle, AlibiState } from './types';

function fmt(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0;

function validate(p: AlibiPuzzle, state: unknown): state is AlibiState {
  if (typeof state !== 'object' || state === null) return false;
  const s = state as Record<string, unknown>;
  if (typeof s.marks !== 'string' || s.marks.length !== p.cats.length * p.n * p.n || !/^[012]*$/.test(s.marks)) return false;
  if (!Array.isArray(s.undo) || s.undo.length > UNDO_CAP) return false;
  const cells = s.marks.length;
  for (const e of s.undo) {
    if (!Array.isArray(e) || e.length > 2 * p.n) return false;
    for (const x of e) if (!isInt(x) || x >= cells * 3) return false;
  }
  if (!Array.isArray(s.used) || !s.used.every((x) => isInt(x) && x < p.clues.length)) return false;
  if (!isInt(s.moves) || !isInt(s.hints)) return false;
  if (!Array.isArray(s.wrong) || s.wrong.length > MAX_WRONG || !s.wrong.every((x) => isInt(x) && x < p.n)) return false;
  return typeof s.solved === 'boolean';
}

const game: GameLogic<AlibiPuzzle, AlibiState> = {
  ...meta,
  genVersion: 2,
  generate,
  initialState: freshState,
  validate,
  isComplete: (_p, s) => s.solved || s.wrong.length >= MAX_WRONG,
  score: (_p, s) => ({ solved: s.solved, moves: s.moves, hints: s.hints + s.wrong.length }),
  share(p, s, ctx: ShareCtx) {
    const when = ctx.mode === 'daily' && ctx.day ? ctx.day : `#${ctx.seed}`;
    const head = `Alibi ${ctx.variant} ${when}`;
    const w = s.wrong.length;
    const wrong = `${w} wrong accusation${w === 1 ? '' : 's'}`;
    const hints = s.hints > 0 ? `, ${s.hints} hint${s.hints === 1 ? '' : 's'}` : '';
    if (s.solved) return `${head} — solved in ${fmt(ctx.timeMs)}, ${wrong}${hints}`;
    if (closedUnsolved(s)) return `${head} — case closed unsolved, ${wrong}${hints}`;
    return `${head} — still investigating after ${fmt(ctx.timeMs)}, ${wrong}${hints}`;
  },
  summary: (p, s) => (s.solved ? 'solved' : closedUnsolved(s) ? 'unsolved' : `${ticks(s)}/${p.n * p.cats.length}`),
};

export default game;
