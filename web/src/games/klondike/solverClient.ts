/**
 * The game's handle on the solver. Requests go to a module Web Worker, so a hint or the Auto-finish check never freezes a
 * drag. If a worker cannot start (an old browser, a blocked script, a failed load) or dies, the same requests are answered
 * on the main thread one macrotask later, so the caller still gets a busy state first and then an answer.
 */
import { HintPlanner } from '../../../../games/klondike/hint';
import type { HintTarget } from '../../../../games/klondike/hint';
import type { KState } from '../../../../games/klondike/rules';
import { answer } from './solverCore';
import type { SolverRequest, SolverResponse } from './solverCore';

export interface PlanAnswer {
  won: boolean;
  plan: number[];
}

export interface Solver {
  hint(state: KState, draw: number): Promise<HintTarget | null>;
  plan(state: KState, draw: number): Promise<PlanAnswer>;
  /** Fire and forget: solve now so the first Hint answers at once. */
  warm(state: KState, draw: number): void;
  /** Where the answers come from: 'worker' or 'main'. */
  readonly mode: 'worker' | 'main';
  dispose(): void;
}

/** Start the module worker, or null when this environment cannot. The literal `new Worker(new URL(...))` is what Vite bundles. */
export function startWorker(): Worker | null {
  try {
    if (typeof Worker === 'undefined') return null;
    return new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    return null;
  }
}

export function createSolver(start: () => Worker | null = startWorker): Solver {
  let worker: Worker | null = start();
  const planner = new HintPlanner(); // the fallback's own memory
  const pending = new Map<number, { req: SolverRequest; resolve: (r: SolverResponse) => void }>();
  let next = 1;
  let disposed = false;

  const onMain = (req: SolverRequest, resolve: (r: SolverResponse) => void): void => {
    setTimeout(() => {
      if (!disposed) resolve(answer(req, planner));
    }, 0);
  };
  /** The worker is gone: whatever it still owed is answered here. */
  const fallBack = (): void => {
    if (worker) {
      worker.terminate();
      worker = null;
    }
    const owed = [...pending.values()];
    pending.clear();
    for (const p of owed) onMain(p.req, p.resolve);
  };

  if (worker) {
    worker.onmessage = (e: MessageEvent<SolverResponse>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      p.resolve(e.data);
    };
    worker.onerror = (e) => {
      e.preventDefault?.();
      fallBack();
    };
    worker.onmessageerror = fallBack;
  }

  function ask(op: 'hint' | 'plan', state: KState, draw: number): Promise<SolverResponse> {
    return new Promise((resolve) => {
      const req: SolverRequest = { id: next++, op, state, draw };
      if (!worker) return onMain(req, resolve);
      pending.set(req.id, { req, resolve });
      try {
        worker.postMessage(req);
      } catch {
        fallBack();
      }
    });
  }

  return {
    get mode() {
      return worker ? 'worker' : 'main';
    },
    async hint(state, draw) {
      const r = await ask('hint', state, draw);
      return r.op === 'hint' ? r.hint : null;
    },
    async plan(state, draw) {
      const r = await ask('plan', state, draw);
      return r.op === 'plan' ? { won: r.won, plan: r.plan } : { won: false, plan: [] };
    },
    warm(state, draw) {
      void ask('hint', state, draw);
    },
    dispose() {
      disposed = true;
      pending.clear();
      worker?.terminate();
      worker = null;
    },
  };
}
