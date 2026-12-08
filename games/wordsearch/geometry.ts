/** Pure grid geometry shared by the generator and the play surface. Cells are indexed row * size + col. */

/** The 8 directions as [dRow, dCol]. 0-3 read forwards (right, down, down-right, up-right); 4-7 are their reverses. */
export const DIRS: readonly (readonly [number, number])[] = [
  [0, 1],
  [1, 0],
  [1, 1],
  [-1, 1],
  [0, -1],
  [-1, 0],
  [-1, -1],
  [1, -1],
];

/** The cells of a straight line from a to b (inclusive), or null when a and b are not on one of the 8 lines. */
export function lineBetween(size: number, a: number, b: number): number[] | null {
  const r0 = Math.floor(a / size);
  const c0 = a % size;
  const dr = Math.floor(b / size) - r0;
  const dc = (b % size) - c0;
  if (dr !== 0 && dc !== 0 && Math.abs(dr) !== Math.abs(dc)) return null;
  const steps = Math.max(Math.abs(dr), Math.abs(dc));
  const sr = Math.sign(dr);
  const sc = Math.sign(dc);
  const out: number[] = [];
  for (let k = 0; k <= steps; k++) out.push((r0 + sr * k) * size + c0 + sc * k);
  return out;
}

/**
 * Snap a drag to one of the 8 directions. (vx, vy) is the pointer's offset from the CENTRE of the start
 * cell, in cell units (x right, y down). Inside half a cell the selection is just the start cell. Otherwise
 * the direction is the nearest 45 degree sector and the length is the pointer's projection on it, clipped to
 * the grid.
 */
export function snapPath(size: number, start: number, vx: number, vy: number): number[] {
  const r0 = Math.floor(start / size);
  const c0 = start % size;
  if (Math.hypot(vx, vy) < 0.6) return [start];
  const oct = Math.round(Math.atan2(vy, vx) / (Math.PI / 4)); // -4..4, 0 = right
  const dc = Math.round(Math.cos((oct * Math.PI) / 4));
  const dr = Math.round(Math.sin((oct * Math.PI) / 4));
  let steps = Math.round((vx * dc + vy * dr) / (dc * dc + dr * dr));
  steps = Math.max(0, steps);
  while (steps > 0) {
    const r = r0 + dr * steps;
    const c = c0 + dc * steps;
    if (r >= 0 && r < size && c >= 0 && c < size) break;
    steps--;
  }
  const out: number[] = [];
  for (let k = 0; k <= steps; k++) out.push((r0 + dr * k) * size + c0 + dc * k);
  return out;
}
