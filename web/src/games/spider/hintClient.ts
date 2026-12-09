/**
 * Asks for a hint without freezing the table: the search runs in a Web Worker (hint.worker.ts), and where a worker cannot be
 * made or breaks (an old browser, a blocked script) the same search runs on the main thread, after a macrotask so the busy
 * state has been painted first. The caller gets a promise; an answer that was overtaken (a reset or a dispose while it was
 * being worked out) resolves to undefined and must be ignored. The Hinter itself, with its remembered winning line, lives
 * on the other side, so the client only forwards `reset`.
 */
import type { Action, Board } from '../../../../games/spider/rules';

type PlainBoard = Pick<Board, 'cols' | 'down' | 'stock' | 'found'>;
export type HintRequest = { t: 'init'; stock: number[] } | { t: 'reset' } | { t: 'next'; id: number; board: PlainBoard } | { t: 'progress'; id: number; board: PlainBoard };
/** `live` is canProgress' verdict: true, false, or null when the search gave up (unknown, to be treated as live). */
export type HintReply = { t: 'hint'; id: number; action: Action | null } | { t: 'progress'; id: number; live: boolean | null };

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
  /**
   * Can the player still change anything by moves alone (the "no useful moves left" test)? true / false, or null when the
   * search gave up. Run off the main thread; undefined when the answer was overtaken.
   */
  progress(board: Board): Promise<boolean | null | undefined>;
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
  type Answer = Action | boolean | null | undefined;
  const pending = new Map<number, { epoch: number; board: Board; kind: 'hint' | 'progress'; resolve: (a: Answer) => void }>();

  const onMain = (board: Board, at: number): Promise<Action | null | undefined> => {
    local ??= loadHinter(stock);
    // a macrotask first, so the busy state is on the screen before the search starts
    return new Promise<void>((r) => setTimeout(r, 0))
      .then(() => local!)
      .then((h) => (at === epoch ? h.next(board) : undefined));
  };
  /** Without a worker the verdict is worked out here, with a smaller budget than the worker's (it must not freeze a drag). */
  const MAIN_PROGRESS_CAP = 800;
  const progressOnMain = async (board: Board, at: number): Promise<boolean | null | undefined> => {
    await new Promise<void>((r) => setTimeout(r, 0));
    if (at !== epoch) return undefined;
    const { canProgress, hasAnyMove } = await import('../../../../games/spider/rules');
    return hasAnyMove(board) ? canProgress(board, MAIN_PROGRESS_CAP) : false;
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
    for (const p of waiting) {
      if (p.kind === 'hint') void onMain(p.board, p.epoch).then(p.resolve, () => p.resolve(null));
      else void progressOnMain(p.board, p.epoch).then(p.resolve, () => p.resolve(null));
    }
  };

  try {
    worker = makeWorker();
    worker.onmessage = (e) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      p.resolve(p.epoch !== epoch ? undefined : e.data.t === 'hint' ? e.data.action : e.data.live);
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
        pending.set(id, { epoch, board, kind: 'hint', resolve: resolve as (a: Answer) => void });
        try {
          worker!.postMessage({ t: 'next', id, board: { cols: board.cols, down: board.down, stock: board.stock, found: board.found } });
        } catch {
          fallBack();
        }
      });
    },
    progress(board) {
      if (!worker) return progressOnMain(board, epoch).catch(() => null);
      const id = nextId++;
      return new Promise((resolve) => {
        pending.set(id, { epoch, board, kind: 'progress', resolve: resolve as (a: Answer) => void });
        try {
          worker!.postMessage({ t: 'progress', id, board: { cols: board.cols, down: board.down, stock: board.stock, found: board.found } });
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
