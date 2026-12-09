import { describe, expect, it } from 'vitest';
import { dealFor } from '../../../../games/spider/deal';
import { initialState } from '../../../../games/spider/rules';
import type { Action } from '../../../../games/spider/rules';
import { createHintClient } from './hintClient';
import type { HintReply, HintRequest, WorkerLike } from './hintClient';

class FakeWorker implements WorkerLike {
  sent: HintRequest[] = [];
  terminated = false;
  onmessage: ((e: { data: HintReply }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  postMessage(m: HintRequest): void {
    this.sent.push(m);
  }
  terminate(): void {
    this.terminated = true;
  }
  reply(id: number, action: Action | null): void {
    this.onmessage?.({ data: { t: 'hint', id, action } });
  }
  replyProgress(id: number, live: boolean | null): void {
    this.onmessage?.({ data: { t: 'progress', id, live } });
  }
}

const deal = dealFor(4242, 1);
const board = initialState(deal.cols);
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe('hint client', () => {
  it('sends the stock once, asks for a hint with a plain board, and resolves with the worker answer', async () => {
    const w = new FakeWorker();
    const c = createHintClient(deal.stock, () => w);
    expect(c.mode).toBe('worker');
    expect(w.sent[0]).toEqual({ t: 'init', stock: deal.stock });
    const p = c.next(board);
    const ask = w.sent[1] as Extract<HintRequest, { t: 'next' }>;
    expect(ask.t).toBe('next');
    expect(Object.keys(ask.board).sort()).toEqual(['cols', 'down', 'found', 'stock']); // no undo stack, nothing the worker does not need
    w.reply(ask.id, { kind: 'deal' });
    expect(await p).toEqual({ kind: 'deal' });
  });

  it('drops an answer that arrives after a reset (the board it was worked out for is gone)', async () => {
    const w = new FakeWorker();
    const c = createHintClient(deal.stock, () => w);
    const p = c.next(board);
    c.reset();
    expect(w.sent.at(-1)).toEqual({ t: 'reset' });
    expect(await p).toBeUndefined();
    const late = createHintClient(deal.stock, () => w);
    const q = late.next(board);
    const ask = w.sent.at(-1) as Extract<HintRequest, { t: 'next' }>;
    late.dispose();
    w.onmessage = null;
    expect(await q).toBeUndefined();
    expect(ask.t).toBe('next');
    expect(w.terminated).toBe(true);
  });

  it('answers requests in the order of their ids, even when the replies come back swapped', async () => {
    const w = new FakeWorker();
    const c = createHintClient(deal.stock, () => w);
    const a = c.next(board);
    const b = c.next(board);
    const [ia, ib] = [w.sent[1], w.sent[2]].map((m) => (m as Extract<HintRequest, { t: 'next' }>).id) as [number, number];
    w.reply(ib, { kind: 'deal' });
    w.reply(ia, null);
    expect(await a).toBeNull();
    expect(await b).toEqual({ kind: 'deal' });
  });

  it('falls back to the main thread when no worker can be made', async () => {
    const c = createHintClient(deal.stock, () => {
      throw new Error('no workers here');
    });
    expect(c.mode).toBe('main');
    const a = await c.next(board);
    expect(a).not.toBeNull();
    expect(a!.kind === 'deal' || a!.kind === 'move').toBe(true);
  });

  it('falls back, for the requests waiting too, when the worker breaks', async () => {
    const w = new FakeWorker();
    const c = createHintClient(deal.stock, () => w);
    const p = c.next(board);
    w.onerror?.(new Error('script failed to load'));
    expect(c.mode).toBe('main');
    expect(w.terminated).toBe(true);
    const a = await p;
    expect(a).not.toBeNull();
    await tick();
    expect(await c.next(board)).not.toBeNull(); // and later presses keep working
  });

  it('asks the worker whether progress is still possible (the dead-end test never runs on the main thread), and drops an answer overtaken by a reset', async () => {
    const w = new FakeWorker();
    const c = createHintClient(deal.stock, () => w);
    const p = c.progress(board);
    const ask = w.sent.at(-1) as Extract<HintRequest, { t: 'progress' }>;
    expect(ask.t).toBe('progress');
    expect(Object.keys(ask.board).sort()).toEqual(['cols', 'down', 'found', 'stock']);
    w.replyProgress(ask.id, false);
    expect(await p).toBe(false);
    const q = c.progress(board);
    const ask2 = w.sent.at(-1) as Extract<HintRequest, { t: 'progress' }>;
    c.reset();
    w.replyProgress(ask2.id, true);
    expect(await q).toBeUndefined();
  });

  it('works out progress on the main thread when there is no worker', async () => {
    const c = createHintClient(deal.stock, () => {
      throw new Error('no workers here');
    });
    expect(await c.progress(board)).toBe(true); // a fresh deal can always deal
  });
});
