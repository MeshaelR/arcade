import { hashSeed } from './prng';
import type { GameMeta, Variant } from './types';

/** Seed of the daily puzzle. `day` is YYYY-MM-DD in America/Toronto (computed by the web layer). */
export function dailySeed(gameId: string, day: string): number {
  return hashSeed(`${gameId}:${day}`);
}

/** The level of a game's daily on `day` (see GameMeta.dailyWas). */
export function dailyVariantOn(meta: Pick<GameMeta, 'dailyVariant' | 'dailyWas'>, day: string): string {
  return meta.dailyWas?.find((w) => day < w.before)?.variant ?? meta.dailyVariant;
}

/** May a daily result or save of `day` carry this level? Its own, or an earlier one: a phone still on the old build plays that. */
export function dailyVariantOk(meta: Pick<GameMeta, 'dailyVariant' | 'dailyWas'>, day: string, variant: string): boolean {
  return variant === dailyVariantOn(meta, day) || (meta.dailyWas?.some((w) => w.variant === variant) ?? false);
}

/** The levels on offer, easiest first: the challenge slider's stops. */
export const levelsOf = (meta: Pick<GameMeta, 'variants'>): Variant[] => meta.variants.filter((v) => !v.retired);
