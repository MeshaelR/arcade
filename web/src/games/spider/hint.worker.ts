/**
 * The Hint search, off the main thread. The solver can think for a second or two (more on a phone), and for that time a
 * search on the main thread paints nothing and swallows every tap; here it only keeps this worker busy. Messages are plain
 * JSON (see hintClient.ts): init with the stock row, next with a board, progress with a board (the "no useful moves left" test), reset to forget the remembered winning line.
 */
import { Hinter } from '../../../../games/spider/solver';
import { canProgress, hasAnyMove } from '../../../../games/spider/rules';
import type { Action, Board } from '../../../../games/spider/rules';
import type { HintRequest, HintReply } from './hintClient';

const scope = self as unknown as { onmessage: ((e: { data: HintRequest }) => void) | null; postMessage(m: HintReply): void };
let hinter: Hinter | null = null;

scope.onmessage = (e) => {
  const m = e.data;
  if (m.t === 'init') hinter = new Hinter(m.stock);
  else if (m.t === 'reset') hinter?.reset();
  else if (m.t === 'progress') {
    let live: boolean | null = null;
    try {
      live = hasAnyMove(m.board as Board) ? canProgress(m.board as Board) : false;
    } catch {
      live = null;
    }
    scope.postMessage({ t: 'progress', id: m.id, live });
  } else if (m.t === 'next') {
    let action: Action | null = null;
    try {
      action = hinter ? hinter.next(m.board as Board) : null;
    } catch {
      action = null;
    }
    scope.postMessage({ t: 'hint', id: m.id, action });
  }
};
