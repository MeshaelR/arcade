/**
 * Asks for a hint without freezing the table: the search runs in a Web Worker (hint.worker.ts), and where a worker cannot be
 * made or breaks (an old browser, a blocked script) the same search runs on the main thread, after a macrotask so the busy
 * state has been painted first. The caller gets a promise; an answer that was overtaken (a reset or a dispose while it was
 * being worked out) resolves to undefined and must be ignored. The Hinter itself, with its remembered winning line, lives
 * on the other side, so the client only forwards `reset`.
 */
import type { Action, Board } from '../../../../games/spider/rules';

export type HintRequest = { t: 'init'; stock: number[] } | { t: 'reset' } | { t: 'next'; id: number; board: Pick<Board, 'cols' | 'down' | 'stock' | 'found'> };
export type HintReply = { t: 'hint'; id: number; action: Action | null };

/** The part of a Worker the client uses, so a test can stand in for it. */
export interface WorkerLike {
  postMessage(m: HintRequest): void;
  terminate(): void;
  onmessage: ((e: { data: HintReply }) => void) | null;
  onerror: ((e: unknown) => void) | null;
}

export interface HintClient {
  /** The action to suggest, null when there is none, undefined when the answer was overtaken. */
  next(board: Board): Promise<Action | null | undefined>;
  reset(): void;
  dispose(): void;
  /** Where the search runs now (it falls back to the main thread when the worker breaks). */
  readonly mode: 'worker' | 'main';
}

/** The real worker. The URL form is what Vite looks for to bundle it as its own file. */
export function defaultWorker(): WorkerLike {
  return new Worker(new URL('./hint.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}

/** The solver, loaded only if the main thread has to do the search. */
const loadHinter = async (stock: readonly number[]): Promise<{ next(b: Board): Action | null; reset(): void }> => {
  const { Hinter } = await import('../../../../games/spider/solver');
  return new Hinter(stock);
};

export function createHintClient(stock: readonly number[], makeWorker: () => WorkerLike = defaultWorker): HintClient {
  let worker: WorkerLike | null = null;
  let epoch = 0;
  let nextId = 1;
  let local: Promise<{ next(b: Board): Action | null; reset(): void }> | null = null;
  const pending = new Map<number, { epoch: number; board: Board; resolve: (a: Action | null | undefined) => void }>();

  const onMain = (board: Board, at: number): Promise<Action | null | undefined> => {
    local ??= loadHinter(stock);
    // a macrotask first, so the busy state is on the screen before the search starts
    return new Promise<void>((r) => setTimeout(r, 0))
      .then(() => local!)
      .then((h) => (at === epoch ? h.next(board) : undefined));
  };

  const fallBack = (): void => {
    if (!worker) return;
    const w = worker;
    worker = null;
    w.onmessage = null;
    w.onerror = null;
    try {
      w.terminate();
    } catch {
      /* already gone */
    }
    const waiting = [...pending.values()];
    pending.clear();
    for (const p of waiting) void onMain(p.board, p.epoch).then(p.resolve, () => p.resolve(null));
  };

  try {
    worker = makeWorker();
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      p.resolve(p.epoch === epoch ? e.data.action : undefined);
    };
    worker.onerror = fallBack;
    worker.postMessage({ t: 'init', stock: stock.slice() });
  } catch {
    worker = null;
  }

  return {
    get mode() {
      return worker ? 'worker' : 'main';
    },
    next(board) {
      if (!worker) return onMain(board, epoch).catch(() => null);
      const id = nextId++;
      return new Promise((resolve) => {
        pending.set(id, { epoch, board, resolve });
        try {
          worker!.postMessage({ t: 'next', id, board: { cols: board.cols, down: board.down, stock: board.stock, found: board.found } });
        } catch {
          fallBack();
        }
      });
    },
    reset() {
      epoch++;
      for (const [id, p] of pending) {
        pending.delete(id);
        p.resolve(undefined);
      }
      worker?.postMessage({ t: 'reset' });
      void local?.then((h) => h.reset());
    },
    dispose() {
      epoch++;
      for (const [id, p] of pending) {
        pending.delete(id);
        p.resolve(undefined);
      }
      if (worker) {
        worker.onmessage = null;
        worker.onerror = null;
        worker.terminate();
        worker = null;
      }
      local = null;
    },
  };
}
