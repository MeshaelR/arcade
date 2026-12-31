import { dailySeed, dailyVariantOn } from '../../../games/core/daily';
import type { GameMeta, PlayMode } from '../../../games/core/types';
import { getMeta } from '../../../games/meta';
import { dailyKey, randomKey, sandboxKey } from './types';

/** Everything the shell needs to know about WHICH puzzle is being played. */
export interface Plan {
  meta: GameMeta;
  game: string;
  mode: PlayMode;
  day?: string;
  seed: number;
  variant: string;
  /** Save key. */
  key: string;
}

/** URL -> puzzle. `today` is the Toronto day. Returns null for an unknown game. */
export function resolvePlan(game: string, seedParam: number | null, variantParam: string | null, today: string): Plan | null {
  const meta = getMeta(game);
  if (!meta) return null;
  if (meta.kind === 'sandbox') {
    return { meta, game, mode: 'sandbox', seed: 0, variant: meta.dailyVariant, key: sandboxKey(game) };
  }
  if (seedParam !== null) {
    const variant = variantParam && meta.variants.some((v) => v.id === variantParam) ? variantParam : meta.dailyVariant;
    return { meta, game, mode: 'random', seed: seedParam, variant, key: randomKey(game, variant, seedParam) };
  }
  return { meta, game, mode: 'daily', day: today, seed: dailySeed(game, today), variant: dailyVariantOn(meta, today), key: dailyKey(game, today) };
}
