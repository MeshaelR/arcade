import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The palette in app.css, checked as numbers: every text/background pair the app uses reads at 4.5:1 or better. */
const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
type Tokens = Record<string, string>;
function block(selector: string): Tokens {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} in app.css`);
  const body = css.slice(at, css.indexOf('}', at));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1]!, m[2]!]));
}
type RGB = [number, number, number];
const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const lum = (c: RGB): number => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: RGB, b: RGB): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const mix = (a: RGB, b: RGB, part: number): RGB => a.map((v, i) => v * part + b[i]! * (1 - part)) as RGB;

const light = block(':root');
const dark = { ...light, ...block(":root[data-theme='dark']") };
const cb = block(":root[data-palette='cb']");
const themes: Record<string, Tokens> = {
  light,
  dark,
  'light, colourblind': { ...light, ...cb },
  'dark, colourblind': { ...dark, ...cb, ...block(":root[data-theme='dark'][data-palette='cb']") },
};
const GAMES = ['guess', 'crossword', 'wordsearch', 'sudoku', 'mystery', 'klondike', 'spider', 'alchemy', 'kindlewood', 'cove'];

describe.each(Object.entries(themes))('palette: %s', (_name, t) => {
  const c = (n: string): RGB => rgb(t[n]!);
  const pairs: [string, string][] = [
    ...['page', 'surface', 'surface-2'].flatMap((bg): [string, string][] => ['text', 'muted', 'accent', 'ok-text', 'danger'].map((fg) => [fg, bg])),
    ['accent-ink', 'accent'],
    ['danger-ink', 'danger'],
    ['ok-ink', 'ok'],
    ['near-ink', 'near'],
    ['miss-ink', 'miss'],
  ];
  it.each(pairs)('%s on %s', (fg, bg) => {
    expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5);
  });
  it.each(GAMES)('text and muted on the ground and the tile of %s', (g) => {
    const tint = c(`t-${g}`);
    const ground = mix(tint, c('page'), 0.4); // GameShell's --bg by day; at night it takes less of the tint, which is easier to read on
    for (const fg of ['text', 'muted']) expect(ratio(c(fg), ground), `${fg} on the ground`).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c('accent'), ground), 'accent on the ground').toBeGreaterThanOrEqual(4.5);
    expect(ratio(c('text'), tint), 'text on the tile').toBeGreaterThanOrEqual(4.5);
  });
});

it('the dark palette is the same under the setting and under the system preference', () => {
  const at = css.indexOf(":root:not([data-theme='light']) {");
  const body = css.slice(at, css.indexOf('}', at));
  const system = Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})\b/gi)].map((m) => [m[1]!, m[2]!]));
  expect(system).toEqual(block(":root[data-theme='dark']"));
});
