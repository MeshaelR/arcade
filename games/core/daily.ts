import { hashSeed } from './prng';

/** Seed of the daily puzzle. `day` is YYYY-MM-DD in America/Toronto (computed by the web layer). */
export function dailySeed(gameId: string, day: string): number {
  return hashSeed(`${gameId}:${day}`);
}
