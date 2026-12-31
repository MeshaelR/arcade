import { levelsOf } from '../../../games/core/daily';
import type { GameMeta } from '../../../games/core/types';

/** The level each player last chose per game, on this device: { [player]: { [game]: variant } }. */
const KEY = 'arcade.levels';
type Store = Record<string, Record<string, string>>;

function read(): Store {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return typeof v === 'object' && v !== null ? (v as Store) : {};
  } catch {
    return {};
  }
}

/** The level a new random puzzle starts at: the one last chosen, or the daily's. */
export function levelFor(meta: GameMeta, player: string | undefined): string {
  const saved = player ? read()[player]?.[meta.id] : undefined;
  return saved && levelsOf(meta).some((v) => v.id === saved) ? saved : meta.dailyVariant;
}

export function rememberLevel(meta: GameMeta, player: string | undefined, variant: string): void {
  if (!player) return;
  const s = read();
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...s, [player]: { ...s[player], [meta.id]: variant } }));
  } catch {
    /* storage blocked: the daily's level it is */
  }
}
