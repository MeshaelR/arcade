import type { Score } from '../../../games/core/types';

export interface SavePayload {
  state: unknown;
  elapsedMs: number;
  done: boolean;
  /** Set with done: whether the puzzle was solved (false = lost/gave up). */
  solved?: boolean;
  genVersion: number;
  variant: string;
  seed: number;
  summary?: string;
  /** ISO, client clock. Last-write-wins key. */
  updatedAt: string;
}

export interface ProgressRow {
  key: string;
  payload: SavePayload;
  updatedAt: string;
  receivedAt: string;
}

export interface ResultOut extends Score {
  id: string;
  player: string;
  game: string;
  mode: 'daily' | 'random';
  variant: string;
  seed: number;
  genVersion: number;
  day: string | null;
  timeMs: number;
  completedAt: string;
}

export interface BoardCell {
  daily: { solved: boolean; timeMs: number; moves: number; hints: number } | null;
  inProgress: boolean;
  streak: number;
  summary?: string;
}
export interface BoardData {
  date: string;
  players: { id: string; name: string; games: Record<string, BoardCell> }[];
}

export type SaveKey = string;
export const dailyKey = (game: string, day: string): SaveKey => `${game}:daily:${day}`;
export const randomKey = (game: string, variant: string, seed: number): SaveKey => `${game}:random:${variant}:${seed}`;
export const sandboxKey = (game: string): SaveKey => `${game}:sandbox`;

/** Key / tile feedback state; colours come from --ok / --near / --miss. */
export type KeyState = 'ok' | 'near' | 'miss' | 'none';
