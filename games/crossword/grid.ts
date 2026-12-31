/** Grid geometry: the fixed block patterns, slot extraction and clue numbering. Pure, no data imports. */

/** The mini's side; the bigger grids say theirs (CwPuzzle.size). */
export const SIZE = 5;
export const CELLS = SIZE * SIZE;

/**
 * Every 180-degree-symmetric 5x5 pattern whose white runs are all >= 3 letters, whose letters are all checked
 * both ways and that is connected. '#' is a block. Black squares can only sit in the corners (anywhere else
 * leaves a 1-2 letter run), so only 12 such patterns exist at all, and the brief's "at least 12 with 0 to 4
 * blocks" cannot be met: there are 8 with 0 to 4 blocks. tools/ and the tests re-derive this list.
 *
 * PRIMARY (2 and 4 blocks) are the everyday rotation. The open grid is not used: it never fills with this
 * vocabulary (a 5x5 word square needs ten mutually consistent 5-letter words). EXTENDED (6 and 8 blocks) are
 * the deterministic last resort when several derived seeds failed on every primary pattern.
 */
export const PRIMARY: readonly string[] = [
  '#..../...../...../...../....#',
  '....#/...../...../...../#....',
  '##.../...../...../...../...##',
  '#...#/...../...../...../#...#',
  '...##/...../...../...../##...',
  '#..../#..../...../....#/....#',
  '....#/....#/...../#..../#....',
].map(flat);

export const EXTENDED: readonly string[] = [
  '##.../#..../...../....#/...##',
  '...##/....#/...../#..../##...',
  '##.../##.../...../...##/...##',
  '...##/...##/...../##.../##...',
].map(flat);

export const OPEN_GRID = '.'.repeat(CELLS);

export const PATTERNS: readonly string[] = [...PRIMARY, ...EXTENDED];

/**
 * The bigger grids: a hand-picked rotation out of all symmetric patterns (347 at 7x7, 4,551 at 9x9 with entries of 3 to 7),
 * chosen for how often they fill with this vocabulary and for having long entries across the middle.
 */
const RINGS = '...#.../...#.../......./##...##/......./...#.../...#...';
const STAIRS = '###..../###..../##...../...#.../.....##/....###/....###';
const STAIRS_BACK = '....###/....###/.....##/...#.../##...../###..../###....';
/** A pattern listed more than once comes up more often: those are the ones with thousands of possible fills, so the dailies
 * rarely repeat (about two a year in a simulation). */
export const MIDI: readonly string[] = [
  RINGS,
  STAIRS,
  '####.../###..../##...../......./.....##/....###/...####',
  '###...#/##...../##...../...#.../.....##/.....##/#...###',
  RINGS,
  '###..../###..../##...../#.....#/.....##/....###/....###',
  '#...###/#...###/......./...#.../......./###...#/###...#',
  STAIRS_BACK,
  '####.../###..../###..../......./....###/....###/...####',
  RINGS,
  '###...#/###..../#....../...#.../......#/....###/#...###',
  '##...##/.....##/.....##/...#.../##...../##...../##...##',
  STAIRS,
  '###..../###..../##...../##...##/.....##/....###/....###',
  RINGS,
  '####.../###..../#....../#.....#/......#/....###/...####',
  STAIRS_BACK,
  '###..../##...../##...../...#.../.....##/.....##/....###',
].map(flat);

export const MAXI: readonly string[] = [
  '...###.../....#..../....#..../##.....##/###...###/##.....##/....#..../....#..../...###...',
  '...###.../....##.../....#..../#.......#/###...###/#.......#/....#..../...##..../...###...',
  '...###.../...##..../...#...../#.......#/###...###/#.......#/.....#.../....##.../...###...',
  '...###.../....##.../.....#.../##......#/###...###/#......##/...#...../...##..../...###...',
  '...###.../...##..../....#..../##......#/###...###/#......##/....#..../....##.../...###...',
  '...###.../....##.../....##.../##......./###...###/.......##/...##..../...##..../...###...',
  '...###.../...##..../...##..../.......##/###...###/##......./....##.../....##.../...###...',
  '....##.../....##.../....#..../###....##/##.....##/##....###/....#..../...##..../...##....',
  '...###.../....#..../....#..../#.....###/###...###/###.....#/....#..../....#..../...###...',
  '...###.../...##..../...#...../......###/###...###/###....../.....#.../....##.../...###...',
  '...###.../....##.../....##.../###....../##.....##/......###/...##..../...##..../...###...',
  '....##.../....##.../....#..../###.....#/###...###/#.....###/....#..../...##..../...##....',
].map(flat);

function flat(p: string): string {
  return p.replaceAll('/', '');
}

export interface Slot {
  /** 0 across, 1 down */
  dir: 0 | 1;
  start: number;
  len: number;
  cells: number[];
}

/** Maximal white runs of length >= 2, across then down (row-major order). Runs of 1 are not slots. */
export function slotsOf(pattern: string, SIZE = Math.round(Math.sqrt(pattern.length))): Slot[] {
  const out: Slot[] = [];
  for (const dir of [0, 1] as const) {
    for (let a = 0; a < SIZE; a++) {
      let run: number[] = [];
      for (let b = 0; b <= SIZE; b++) {
        const i = dir === 0 ? a * SIZE + b : b * SIZE + a;
        if (b < SIZE && pattern[i] !== '#') run.push(i);
        else {
          if (run.length >= 2) out.push({ dir, start: run[0] as number, len: run.length, cells: run });
          run = [];
        }
      }
    }
  }
  return out;
}

/** Why a pattern is not a valid mini grid, or null when it is. */
export function patternProblem(pattern: string, SIZE = 5): string | null {
  const CELLS = SIZE * SIZE;
  if (pattern.length !== CELLS || /[^#.]/.test(pattern)) return `not ${CELLS} cells of # and .`;
  for (let i = 0; i < CELLS; i++) if ((pattern[i] === '#') !== (pattern[CELLS - 1 - i] === '#')) return 'not symmetric';
  const white = [...pattern].flatMap((c, i) => (c === '#' ? [] : [i]));
  if (white.length === 0) return 'no letters';
  const cover = new Array<number>(CELLS).fill(0);
  const slots = slotsOf(pattern);
  for (const s of slots) {
    if (s.len < 3) return 'entry shorter than 3';
    for (const c of s.cells) cover[c] = (cover[c] as number) + 1;
  }
  // a lone white cell between blocks is a run of 1: slotsOf skips it, so catch it by coverage
  for (const c of white) if (cover[c] !== 2) return 'unchecked letter';
  const seen = new Set<number>([white[0] as number]);
  const stack = [white[0] as number];
  while (stack.length) {
    const c = stack.pop() as number;
    const r = Math.floor(c / SIZE);
    const k = c % SIZE;
    for (const [dr, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nr = r + dr;
      const nk = k + dk;
      if (nr < 0 || nr >= SIZE || nk < 0 || nk >= SIZE) continue;
      const n = nr * SIZE + nk;
      if (pattern[n] !== '#' && !seen.has(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return seen.size === white.length ? null : 'not connected';
}

/** Clue numbers: a cell that starts an entry gets the next number in reading order, others 0. */
export function numbering(slots: readonly Slot[], cells = CELLS): number[] {
  const starts = new Set(slots.map((s) => s.start));
  const nums = new Array<number>(cells).fill(0);
  let n = 0;
  for (let i = 0; i < cells; i++) if (starts.has(i)) nums[i] = ++n;
  return nums;
}
