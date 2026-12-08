import { dailySeed } from '../games/core/daily';
import { getMeta } from '../games/meta';

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = <T>(error: string): Parsed<T> => ({ ok: false, error });

export const MAX_RESULTS_BATCH = 200;
export const MAX_PROGRESS_BYTES = 256 * 1024;
export const MAX_RESULTS_BYTES = 128 * 1024;
export const MAX_PLAYERS = 12;

export function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isInt(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
export function isIso(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 32 && ISO.test(v) && !Number.isNaN(Date.parse(v));
}

export function normalizeName(raw: unknown): Parsed<{ name: string; key: string }> {
  if (typeof raw !== 'string') return bad('name must be a string');
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 20) return bad('name must be 1-20 characters');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>]/.test(name)) return bad('name has invalid characters');
  return { ok: true, value: { name, key: name.normalize('NFKC').toLowerCase() } };
}

export interface ResultIn {
  id: string;
  player: string;
  game: string;
  mode: 'daily' | 'random';
  variant: string;
  seed: number;
  genVersion: number;
  day: string | null;
  solved: boolean;
  timeMs: number;
  moves: number;
  hints: number;
  completedAt: string;
}

export function parseResult(raw: unknown): Parsed<ResultIn> {
  if (!isObj(raw)) return bad('result must be an object');
  const { id, player, game, mode, variant, seed, genVersion, day, solved, timeMs, moves, hints, completedAt } = raw;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) return bad('bad id');
  if (typeof player !== 'string' || !/^[a-z0-9]{4,32}$/.test(player)) return bad('bad player');
  if (typeof game !== 'string') return bad('bad game');
  const meta = getMeta(game);
  if (!meta) return bad('unknown game');
  if (meta.kind === 'sandbox') return bad('sandbox games have no results');
  if (mode !== 'daily' && mode !== 'random') return bad('bad mode');
  if (typeof variant !== 'string' || !meta.variants.some((v) => v.id === variant)) return bad('unknown variant');
  if (!isInt(genVersion, 1, 1_000_000)) return bad('bad genVersion');
  if (typeof solved !== 'boolean') return bad('bad solved');
  if (!isInt(timeMs, 0, 7 * 86_400_000)) return bad('bad timeMs');
  if (!isInt(moves, 0, 1_000_000)) return bad('bad moves');
  if (!isInt(hints, 0, 1_000_000)) return bad('bad hints');
  if (!isIso(completedAt)) return bad('bad completedAt');
  let dayOut: string | null = null;
  if (mode === 'daily') {
    if (!isDay(day)) return bad('daily results need day');
    if (!isInt(seed, 0, 0xffffffff) || seed !== dailySeed(game, day)) return bad('seed does not match the daily');
    dayOut = day;
  } else {
    if (day !== undefined && day !== null) return bad('random results have no day');
    if (!isInt(seed, 10000, 99999)) return bad('random seed must be 5 digits');
  }
  return {
    ok: true,
    value: { id, player, game, mode, variant, seed, genVersion, day: dayOut, solved, timeMs, moves, hints, completedAt },
  };
}

const DAILY_KEY = /^([a-z]+):daily:(\d{4}-\d{2}-\d{2})$/;
const RANDOM_KEY = /^([a-z]+):random:([a-z0-9-]{1,24}):(\d{5})$/;
const SANDBOX_KEY = /^([a-z]+):sandbox$/;

/** Validates a save key against the known games/variants. */
export function isProgressKey(key: unknown): key is string {
  if (typeof key !== 'string' || key.length > 80) return false;
  let m = DAILY_KEY.exec(key);
  if (m) return !!getMeta(m[1]!) && getMeta(m[1]!)!.kind === 'puzzle' && isDay(m[2]);
  m = RANDOM_KEY.exec(key);
  if (m) {
    const meta = getMeta(m[1]!);
    return !!meta && meta.kind === 'puzzle' && meta.variants.some((v) => v.id === m![2]);
  }
  m = SANDBOX_KEY.exec(key);
  return !!m && getMeta(m[1]!)?.kind === 'sandbox';
}

export interface ProgressIn {
  player: string;
  payload: Record<string, unknown>;
  updatedAt: string;
}

export function parseProgressBody(raw: unknown, now = Date.now()): Parsed<ProgressIn> {
  if (!isObj(raw)) return bad('body must be an object');
  const { player, payload, updatedAt } = raw;
  if (typeof player !== 'string' || !/^[a-z0-9]{4,32}$/.test(player)) return bad('bad player');
  if (!isObj(payload)) return bad('payload must be an object');
  if (!isIso(updatedAt)) return bad('bad updatedAt');
  if (Date.parse(updatedAt) > now + 86_400_000) return bad('updatedAt is in the future');
  return { ok: true, value: { player, payload, updatedAt } };
}
