import { describe, expect, it } from 'vitest';
import { dealFrom } from '../../../../games/klondike/deal';
import { HintPlanner } from '../../../../games/klondike/hint';
import { initialKState, play } from '../../../../games/klondike/rules';
import { answer } from './solverCore';
import { createSolver } from './solverClient';
import { FRESH_FACE_MS, drawLockMs, flippedCards, preferHint, tooFresh } from './taps';
import { options } from '../../../../games/klondike/rules';
import type { Option } from '../../../../games/klondike/rules';

const state = () => initialKState(dealFrom(7, 1));

/** A worker that answers on the next tick, the way a real one answers after the main thread went on. */
function fakeWorker(opts: { fail?: 'start' | 'error' | 'throw' } = {}): () => Worker | null {
  return () => {
    if (opts.fail === 'start') return null;
    const planner = new HintPlanner();
    const w = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null as ((e: ErrorEvent) => void) | null,
      onmessageerror: null as (() => void) | null,
      terminated: false,
      postMessage(req: never) {
        if (opts.fail === 'throw') throw new Error('DataCloneError');
        if (opts.fail === 'error') return void setTimeout(() => w.onerror?.({ preventDefault() {} } as ErrorEvent), 0);
        setTimeout(() => w.onmessage?.({ data: answer(req, planner) } as MessageEvent), 0);
      },
      terminate() {
        w.terminated = true;
      },
    };
    return w as unknown as Worker;
  };
}

describe('the solver client', () => {
  it('answers a hint and an Auto-finish plan through the worker, off the caller\'s stack', async () => {
    const s = createSolver(fakeWorker());
    expect(s.mode).toBe('worker');
    let sync = true;
    const p = s.hint(state(), 1);
    sync = false;
    const h = await p;
    expect(sync).toBe(false);
    expect(h).not.toBeNull();
    expect(play(state(), h!.move, 1)).not.toBeNull();
    const plan = await s.plan(state(), 1);
    expect(plan.won).toBe(true);
    let cur = state();
    for (const m of plan.plan) cur = play(cur, m, 1)!;
    expect(cur.found).toEqual([13, 13, 13, 13]);
    s.dispose();
  });

  it('answers on the main thread when no worker can start', async () => {
    const s = createSolver(fakeWorker({ fail: 'start' }));
    expect(s.mode).toBe('main');
    expect(await s.hint(state(), 1)).not.toBeNull();
    expect((await s.plan(state(), 1)).won).toBe(true);
  });

  it('answers on the main thread, and keeps answering, when the worker dies or cannot be sent to', async () => {
    for (const fail of ['error', 'throw'] as const) {
      const s = createSolver(fakeWorker({ fail }));
      const h = await s.hint(state(), 1);
      expect(h, fail).not.toBeNull();
      expect(s.mode).toBe('main');
      expect(await s.hint(state(), 1)).not.toBeNull();
    }
  });

  it('this environment has no Worker: the default start gives the main-thread fallback', async () => {
    const s = createSolver();
    expect(s.mode).toBe('main');
    expect((await s.plan(state(), 1)).won).toBe(true);
  });
});

describe('taps', () => {
  const opt = (move: number): Option => ({ move, dest: { k: 'f' }, score: 0 }) as Option;
  it('preferHint puts the hinted option first and keeps the rest in order', () => {
    const o = [opt(1), opt(2), opt(3)];
    expect(preferHint(o, 3).map((x) => x.move)).toEqual([3, 1, 2]);
    expect(preferHint(o, 1)).toBe(o);
    expect(preferHint(o, 99)).toBe(o);
    expect(preferHint(o, null)).toBe(o);
  });

  it('works on real options: the hinted move of a card with two destinations comes first', () => {
    const s = state();
    for (let c = 0; c < 7; c++) {
      const src = { k: 't' as const, col: c, idx: s.tab[c]!.length - 1 };
      const o = options(s, src);
      if (o.length > 1) expect(preferHint(o, o[1]!.move)[0]).toBe(o[1]);
    }
  });

  it('flippedCards names the cards a move turned up', () => {
    expect(flippedCards([0, 1, 2], [0, 0, 2], [[], [5], [1, 2, 3]])).toEqual([5]);
    expect(flippedCards([0, 1, 2], [0, 1, 2], [[], [5], [1, 2, 3]])).toEqual([]);
    expect(flippedCards([0, 0, 3], [0, 0, 1], [[], [], [7, 8, 9]])).toEqual([8, 9]);
    expect(flippedCards([0, 0, 1], [0, 0, 2], [[], [], [7, 8, 9]])).toEqual([]); // an undo turns cards down, not up
  });

  it('a card is too fresh to tap for 300 ms after it turned up', () => {
    expect(tooFresh(undefined, 1000)).toBe(false);
    expect(tooFresh(1000, 1000 + FRESH_FACE_MS - 1)).toBe(true);
    expect(tooFresh(1000, 1000 + FRESH_FACE_MS)).toBe(false);
  });

  it('the stock stays shut while the last draw is flying, and not at all under reduced motion', () => {
    expect(drawLockMs(140, 200, false)).toBe(340);
    expect(drawLockMs(0, 200, false)).toBe(200);
    expect(drawLockMs(140, 200, true)).toBe(0);
  });
});
