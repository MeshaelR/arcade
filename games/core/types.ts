/**
 * The contract every game implements. This file is shared and frozen:
 * game agents do not edit it. Pure TypeScript: no DOM, no Date, no Math.random.
 */

/** One level of a game. A game lists them easiest first: that order is the challenge slider. */
export interface Variant {
  id: string;
  label: string;
  /** Optional. One short line under the slider: what this level is like. */
  note?: string;
  /**
   * A level no longer offered (the slider skips it). It stays listed so saves, results and links made with it still
   * open; never delete a variant that has been released.
   */
  retired?: boolean;
}

export interface Score {
  solved: boolean;
  moves: number;
  hints: number;
}

export type PlayMode = 'daily' | 'random' | 'sandbox';

export interface ShareCtx {
  mode: PlayMode;
  /** YYYY-MM-DD (America/Toronto) for daily mode. */
  day?: string;
  seed: number;
  variant: string;
  /** Elapsed play time, owned and measured by the shell. */
  timeMs: number;
}

export type GameKind = 'puzzle' | 'sandbox';

/** Static metadata. Lives in games/<id>/meta.ts, imported by games/meta.ts. No logic imports. */
export interface GameMeta {
  id: string;
  name: string;
  /** One emoji. */
  icon: string;
  kind: GameKind;
  variants: Variant[];
  dailyVariant: string;
  /**
   * Optional. What the daily's level used to be: days before `before` (YYYY-MM-DD) were played at `variant`. Put the
   * changeover at a coming midnight, so a daily somebody has begun never changes under them. Oldest first.
   */
  dailyWas?: { variant: string; before: string }[];
  blurb: string;
  /** Optional. How to play, one short sentence per line: the info sheet shows it as a list under the blurb. */
  howTo?: string[];
  /** Optional. Keyboard shortcuts, one line: shown only where there is a mouse, so probably a keyboard. */
  keys?: string;
  /**
   * Optional. Milliseconds the shell waits after the final move before it opens the completion sheet, so a
   * closing animation (the last row flipping over) is seen first. The game is read-only and the result is
   * recorded at once; only the sheet is late. Skipped under prefers-reduced-motion. Keep it under about 2500.
   */
  completeDelayMs?: number;
  /**
   * Optional. 'phone' (the default) plays in the 520 px phone column and asks for a phone on its side to be turned upright.
   * 'table' games (the card games) use the whole window, and may be played with a phone on its side: the shell then folds
   * its header, the random-puzzle bar and the result bar into one compact row so the table gets the height.
   */
  layout?: 'phone' | 'table';
  /**
   * Fixture games (the shell's own test game) set this: Home and the board skip them, while the
   * server still accepts their saves and results. Real games never set it.
   */
  hidden?: boolean;
}

export interface GameLogic<P = unknown, S = unknown> {
  id: string;
  name: string;
  /**
   * Bump when generate() output (or its data) changes for an existing seed, AND whenever the shape of
   * the state S changes: a saved state is reused only when its genVersion matches. Saves and results carry it.
   */
  genVersion: number;
  /** 'sandbox' has no daily/random: one persistent save, seed 0. */
  kind: GameKind;
  /** At least one. */
  variants: Variant[];
  dailyVariant: string;
  /** Pure + deterministic: no Math.random, no Date, no DOM. */
  generate(seed: number, variant: string): P;
  /**
   * S must be JSON-serializable and SMALL: it is written to IndexedDB and PUT to the server on every move.
   * Keep it under about 50 KB even late in a long game (the pagehide flush skips bodies over 60 KB and the
   * server refuses 64 KB for dated puzzles). Store undo history as a short capped list of compact moves,
   * never as snapshots of the whole board.
   */
  initialState(puzzle: P): S;
  /**
   * Optional. True when `state` (read from a save, so untrusted: older shape, other device) is something this
   * code can render. When it returns false, or isComplete/score throw on it, the shell starts the puzzle over.
   */
  validate?(puzzle: P, state: unknown): state is S;
  /**
   * Optional. Turn a saved state written under an older genVersion into the current shape, or return null to discard it.
   * The shell calls it only for saves whose genVersion is lower than the current one.
   */
  migrate?(puzzle: P, state: unknown, fromGenVersion: number): S | null;
  /**
   * Optional, for sandbox games whose saves only grow (alchemy's discoveries). When two devices both changed
   * a save, the shell stores merge(a, b) instead of letting the newer copy overwrite the other. Must be
   * commutative, associative and idempotent (a set union is). Puzzle games leave it out: last write wins.
   */
  merge?(puzzle: P, a: S, b: S): S;
  isComplete(puzzle: P, state: S): boolean;
  /** Time is owned by the shell. */
  score(puzzle: P, state: S): Score;
  share(puzzle: P, state: S, ctx: ShareCtx): string;
  /** Short status for the board and Home tile, e.g. "64/120" (sandbox). */
  summary?(puzzle: P, state: S): string;
}

export type HapticKind = 'tap' | 'ok' | 'err' | 'win';

/** Props handed to web/src/games/<id>/Game.svelte (Svelte 5 $props). */
export interface GameProps<P = unknown, S = unknown> {
  puzzle: P;
  state: S;
  /** Call on every move with the NEXT state (never mutate `state`). Ignored when ctx.done. */
  update(next: S): void;
  ctx: GameCtx;
}

export interface GameCtx {
  mode: PlayMode;
  day?: string;
  seed: number;
  variant: string;
  /** True once solved/finished: render read-only. */
  done: boolean;
  /** Tell the shell a hint was used (state.hints in score() is what counts). */
  hint(): void;
  haptic(kind: HapticKind): void;
  /** Leave this puzzle for a new random one of the same variant (the shell's own "New random puzzle"). Absent in the sandbox, which has no such thing. */
  newRandom?(): void;
}
