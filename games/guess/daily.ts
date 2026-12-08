import { hashSeed, rng } from '../core/prng';
import { dailySeed } from '../core/daily';
import { answerList } from './rules';

// The shared contract hands generate() only the hashed daily seed, and independent picks per day repeat words
// (birthday effect: 118 repeats in two years). So the game keeps its own calendar: it hashes every day in a
// fixed range with the shared dailySeed, and a seed that matches a day gets that day's slot in a fixed shuffle
// of the answer list. Every answer is used once before any repeats. Pure and deterministic (no Date), so two
// devices agree. Seeds outside the table (random puzzles) still pick freely.

/** First day of the calendar. */
export const CALENDAR_START = '2026-01-01';
/** Days in the table (to 2040-12-31): after the answer list is used up the order simply starts again. */
export const CALENDAR_DAYS = 5479;

const pad = (n: number): string => String(n).padStart(2, '0');

/** Days since 1970-01-01 for a civil date (proleptic Gregorian). */
function dayNumber(y: number, m: number, d: number): number {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}
/** Civil date of a day number (inverse of dayNumber). */
function civil(z0: number): [number, number, number] {
  const z = z0 + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  return [yoe + era * 400 + (m <= 2 ? 1 : 0), m, d];
}
const START = dayNumber(2026, 1, 1);

let table: Map<number, number> | undefined;
let order: string[] | undefined;

/** day string -> index into the calendar, for every day in range. */
export function calendarDay(index: number): string {
  const [y, m, d] = civil(START + index);
  return `${y}-${pad(m)}-${pad(d)}`;
}

function seedTable(): Map<number, number> {
  if (!table) {
    table = new Map();
    for (let i = 0; i < CALENDAR_DAYS; i++) table.set(dailySeed('guess', calendarDay(i)), i);
  }
  return table;
}

/** The answers in the calendar's fixed order. */
export function shuffledAnswers(): string[] {
  return (order ??= rng(hashSeed('guess:calendar:1')).shuffle(answerList()));
}

/** The answer for a seed: the day's calendar slot if the seed is a daily seed in range, otherwise a free pick. */
export function answerForSeed(seed: number): string {
  const day = seedTable().get(seed);
  if (day === undefined) return rng(seed).pick(answerList());
  const o = shuffledAnswers();
  return o[day % o.length]!;
}

/** Index of a YYYY-MM-DD day in the calendar (negative before CALENDAR_START). */
export function calendarIndex(day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return dayNumber(y, m, d) - START;
}
