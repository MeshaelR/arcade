import { dailySeed, dailyVariantOk } from '../games/core/daily';
import { getMeta } from '../games/meta';
import type { GameMeta } from '../games/core/types';

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const bad = <T>(error: string): Parsed<T> => ({ ok: false, error });

export const MAX_RESULTS_BATCH = 200;
export const MAX_PROGRESS_BYTES = 256 * 1024; // sandbox saves (body and payload)
export const MAX_DATED_PROGRESS_BYTES = 64 * 1024; // daily/random saves: a puzzle state is small by contract
export const MAX_DATED_SAVES_PER_PLAYER = 300;
export const MAX_RANDOM_RESULTS_PER_PLAYER = 20_000;
export const MAX_SUMMARY = 40;
const DAY_MS = 86_400_000;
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

export const MAX_GEN_VERSION = 1000;

/** `day` within [today - past, today + 2] by the server's UTC clock (Toronto is never more than a day away). */
export function dayInWindow(day: string, now: number, pastDays: number): boolean {
  const t = Date.parse(`${day}T00:00:00Z`);
  return t >= now - pastDays * DAY_MS - DAY_MS && t <= now + 2 * DAY_MS;
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;
export function isIso(v: unknown): v is string {
  return typeof v === 'string' && v.length <= 32 && ISO.test(v) && !Number.isNaN(Date.parse(v));
}

// Invisible characters: format characters (zero-width space and joiners, bidi overrides, BOM), controls,
// line and paragraph separators, and the Hangul fillers that render blank.
const INVISIBLE = /[\p{Cf}\p{Cc}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0<>]/u;
// A name must show something: a letter, a digit or an emoji (children pick emoji names).
const VISIBLE = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

export function normalizeName(raw: unknown): Parsed<{ name: string; key: string }> {
  if (typeof raw !== 'string') return bad('name must be a string');
  const name = raw.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 20) return bad('name must be 1-20 characters');
  if (INVISIBLE.test(name)) return bad('name has invalid characters');
  if (!VISIBLE.test(name)) return bad('name needs a letter or a number');
  // NFKC folds full-width and compatibility forms onto the plain ones, so look-alikes collide on the key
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

export function parseResult(raw: unknown, now = Date.now()): Parsed<ResultIn> {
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
  if (!isInt(genVersion, 1, MAX_GEN_VERSION)) return bad('bad genVersion');
  if (typeof solved !== 'boolean') return bad('bad solved');
  if (!isInt(timeMs, 0, 7 * 86_400_000)) return bad('bad timeMs');
  if (!isInt(moves, 0, 1_000_000)) return bad('bad moves');
  if (!isInt(hints, 0, 1_000_000)) return bad('bad hints');
  if (!isIso(completedAt)) return bad('bad completedAt');
  let dayOut: string | null = null;
  if (mode === 'daily') {
    if (!isDay(day)) return bad('daily results need day');
    if (!dayInWindow(day, now, 400)) return bad('day is outside the accepted window');
    if (!dailyVariantOk(meta, day, variant)) return bad('a daily is played in its daily variant');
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

export interface ParsedKey {
  game: string;
  meta: GameMeta;
  kind: 'daily' | 'random' | 'sandbox';
  day?: string;
  variant?: string;
  seed?: number;
}

const DAILY_KEY = /^([a-z]+):daily:(\d{4}-\d{2}-\d{2})$/;
const RANDOM_KEY = /^([a-z]+):random:([a-z0-9-]{1,24}):(\d{5})$/;
const SANDBOX_KEY = /^([a-z]+):sandbox$/;

/** Validates a save key against the known games/variants. */
export function parseProgressKey(key: unknown): ParsedKey | null {
  if (typeof key !== 'string' || key.length > 80) return null;
  let m = DAILY_KEY.exec(key);
  if (m) {
    const meta = getMeta(m[1]!);
    return meta && meta.kind === 'puzzle' && isDay(m[2]) ? { game: meta.id, meta, kind: 'daily', day: m[2] } : null;
  }
  m = RANDOM_KEY.exec(key);
  if (m) {
    const meta = getMeta(m[1]!);
    return meta && meta.kind === 'puzzle' && meta.variants.some((v) => v.id === m![2])
      ? { game: meta.id, meta, kind: 'random', variant: m[2], seed: Number(m[3]) }
      : null;
  }
  m = SANDBOX_KEY.exec(key);
  const meta = m ? getMeta(m[1]!) : undefined;
  return meta && meta.kind === 'sandbox' ? { game: meta.id, meta, kind: 'sandbox' } : null;
}
export const isProgressKey = (key: unknown): key is string => parseProgressKey(key) !== null;

export interface SavePayloadIn {
  state: unknown;
  elapsedMs: number;
  done: boolean;
  solved?: boolean;
  genVersion: number;
  variant: string;
  seed: number;
  summary?: string;
  updatedAt?: string;
  [k: string]: unknown;
}
export interface ProgressIn {
  player: string;
  payload: SavePayloadIn;
  updatedAt: string;
}

const PAYLOAD_KEYS = new Set(['state', 'elapsedMs', 'done', 'solved', 'genVersion', 'variant', 'seed', 'summary', 'updatedAt']);

/** Strict shape check of a save (see SavePayload in web/src/lib/types.ts), against the key it is stored under. */
export function parseProgressBody(raw: unknown, key: ParsedKey, now = Date.now()): Parsed<ProgressIn> {
  if (!isObj(raw)) return bad('body must be an object');
  const { player, payload, updatedAt } = raw;
  if (typeof player !== 'string' || !/^[a-z0-9]{4,32}$/.test(player)) return bad('bad player');
  if (!isIso(updatedAt)) return bad('bad updatedAt');
  if (Date.parse(updatedAt) > now + DAY_MS) return bad('updatedAt is in the future');
  if (!isObj(payload)) return bad('payload must be an object');
  for (const k of Object.keys(payload)) if (!PAYLOAD_KEYS.has(k)) return bad(`unknown payload field: ${k.slice(0, 20)}`);
  if (!('state' in payload)) return bad('payload.state is required');
  if (!isInt(payload.elapsedMs, 0, 7 * DAY_MS)) return bad('bad elapsedMs');
  if (typeof payload.done !== 'boolean') return bad('bad done');
  if (payload.solved !== undefined && typeof payload.solved !== 'boolean') return bad('bad solved');
  if (!isInt(payload.genVersion, 1, MAX_GEN_VERSION)) return bad('bad genVersion');
  if (typeof payload.variant !== 'string' || !key.meta.variants.some((v) => v.id === payload.variant)) return bad('unknown variant');
  if (!isInt(payload.seed, 0, 0xffffffff)) return bad('bad seed');
  if (payload.summary !== undefined && (typeof payload.summary !== 'string' || payload.summary.length > MAX_SUMMARY)) return bad('bad summary');
  if (payload.updatedAt !== undefined && !isIso(payload.updatedAt)) return bad('bad payload.updatedAt');
  if (key.kind === 'daily') {
    if (!dayInWindow(key.day!, now, 35)) return bad('day is outside the accepted window');
    if (!dailyVariantOk(key.meta, key.day!, payload.variant) || payload.seed !== dailySeed(key.game, key.day!)) return bad('payload does not match the key');
  } else if (key.kind === 'random') {
    if (payload.variant !== key.variant || payload.seed !== key.seed) return bad('payload does not match the key');
  }
  return { ok: true, value: { player, payload: payload as SavePayloadIn, updatedAt } };
}
