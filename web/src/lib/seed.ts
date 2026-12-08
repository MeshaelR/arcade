/** Random puzzle seeds: 5 digits (10000-99999), rolled with crypto in the web layer, never inside games/. */
export function rollSeed(): number {
  const range = 90000;
  const limit = Math.floor(0x100000000 / range) * range; // rejection sampling: no modulo bias
  const buf = new Uint32Array(1);
  let x: number;
  do {
    crypto.getRandomValues(buf);
    x = buf[0]!;
  } while (x >= limit);
  return 10000 + (x % range);
}

export function parseSeed(v: string | null): number | null {
  if (v === null || !/^\d{5}$/.test(v)) return null;
  const n = Number(v);
  return n >= 10000 && n <= 99999 ? n : null;
}

export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}
