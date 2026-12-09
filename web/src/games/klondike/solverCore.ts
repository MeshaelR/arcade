/**
 * What the solver is asked and answers, as plain data so it can cross a Web Worker boundary, and the one function that
 * answers it. The worker (solver.worker.ts) and the main-thread fallback (solverClient.ts) both run `answer`.
 */
import { HintPlanner } from '../../../../games/klondike/hint';
import type { HintTarget } from '../../../../games/klondike/hint';
import type { KState } from '../../../../games/klondike/rules';
import { solve } from '../../../../games/klondike/solver';

/** Search nodes the Auto-finish check may spend (the hint's own budget is the solver's default). */
export const PLAN_BUDGET = 30000;

export type SolverRequest = { id: number; op: 'hint'; state: KState; draw: number } | { id: number; op: 'plan'; state: KState; draw: number };
export type SolverResponse = { id: number; op: 'hint'; hint: HintTarget | null } | { id: number; op: 'plan'; won: boolean; plan: number[] };

/** Answer one request. `planner` carries the hint line from one call to the next, so Hint follows the same plan. */
export function answer(req: SolverRequest, planner: HintPlanner): SolverResponse {
  if (req.op === 'hint') return { id: req.id, op: 'hint', hint: planner.hint(req.state, req.draw) };
  const r = solve(req.state, req.draw, PLAN_BUDGET);
  return { id: req.id, op: 'plan', won: r.won, plan: r.won ? r.plan : [] };
}
