/**
 * Which of two copies of one save wins. Shared by the client SaveStore and the server so both
 * sides agree. Rules, in order:
 *  1. A higher genVersion beats a lower one, whatever the clocks say: a phone still on the previous build
 *     (it discards a save it cannot read and the player makes one move) must never overwrite or reopen a
 *     save written by the newer build, and two devices on different builds is the normal state for hours
 *     after any deploy that bumps a genVersion.
 *  2. Same genVersion: a finished save beats an unfinished one, whatever the clocks say
 *     (a stale device must never reopen a finished daily or roll it back).
 *  3. Otherwise the newer updatedAt wins (updatedAt moves only on a real move, see GameShell).
 *  4. On an exact tie the larger elapsedMs wins, so timer-only saves still land.
 *  5. Still equal: the stored copy (`cur`) stays.
 */
export interface Mergeable {
  updatedAt: string;
  done: boolean;
  genVersion: number;
  elapsedMs: number;
}

export function incomingWins(cur: Mergeable, inc: Mergeable): boolean {
  if (cur.genVersion !== inc.genVersion) return inc.genVersion > cur.genVersion;
  if (cur.done !== inc.done) return inc.done;
  const a = Date.parse(cur.updatedAt);
  const b = Date.parse(inc.updatedAt);
  if (b !== a) return b > a;
  return inc.elapsedMs > cur.elapsedMs;
}
