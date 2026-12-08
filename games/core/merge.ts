/**
 * Which of two copies of one save wins. Shared by the client SaveStore and the server so both
 * sides agree. Rules, in order:
 *  1. A finished save beats an unfinished one of the same genVersion, whatever the clocks say
 *     (a stale device must never reopen a finished daily or roll it back).
 *  2. Otherwise the newer updatedAt wins (updatedAt moves only on a real move, see GameShell).
 *  3. On an exact tie the larger elapsedMs wins, so timer-only saves still land.
 *  4. Still equal: the stored copy (`cur`) stays.
 */
export interface Mergeable {
  updatedAt: string;
  done: boolean;
  genVersion: number;
  elapsedMs: number;
}

export function incomingWins(cur: Mergeable, inc: Mergeable): boolean {
  if (cur.genVersion === inc.genVersion && cur.done !== inc.done) return inc.done;
  const a = Date.parse(cur.updatedAt);
  const b = Date.parse(inc.updatedAt);
  if (b !== a) return b > a;
  return inc.elapsedMs > cur.elapsedMs;
}
