/**
 * The contract every game implements. This file is shared and frozen:
 * game agents do not edit it. Pure TypeScript: no DOM, no Date, no Math.random.
 */

export interface Variant {
  id: string;
  label: string;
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
  blurb: string;
}

export interface GameLogic<P = unknown, S = unknown> {
  id: string;
  name: string;
  /** Bump when generate() output (or its data) changes for an existing seed. Saves and results carry it. */
  genVersion: number;
  /** 'sandbox' has no daily/random: one persistent save, seed 0. */
  kind: GameKind;
  /** At least one. */
  variants: Variant[];
  dailyVariant: string;
  /** Pure + deterministic: no Math.random, no Date, no DOM. */
  generate(seed: number, variant: string): P;
  /** S must be JSON-serializable. */
  initialState(puzzle: P): S;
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
}
