/// <reference lib="webworker" />
/** The Klondike solver off the main thread: a hint or an Auto-finish check can take a fifth of a second or more. */
import { HintPlanner } from '../../../../games/klondike/hint';
import { answer } from './solverCore';
import type { SolverRequest } from './solverCore';

const planner = new HintPlanner();
const scope = self as unknown as DedicatedWorkerGlobalScope;
scope.onmessage = (e: MessageEvent<SolverRequest>) => {
  scope.postMessage(answer(e.data, planner));
};
