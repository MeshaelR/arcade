import { describe, expect, it } from 'vitest';
import { faceLayout } from './faceLayout';
import type { Box } from './faceLayout';
import { FULL_FACE_CW, RANK_LABEL, cardHeight, indexBand } from './geometry';
import { PIPS } from './pips';

const WIDTHS = [30, 36, 50, 63, 64, 100, 150];
const inside = (b: Box, w: number, h: number): boolean => b.x >= -0.01 && b.y >= -0.01 && b.x + b.w <= w + 0.01 && b.y + b.h <= h + 0.01;
const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;

describe('faceLayout', () => {
  it('the index is inside its band and the card, for every rank and size, "10" included', () => {
    for (const cw of WIDTHS) {
      for (let rank = 0; rank < 13; rank++) {
        const L = faceLayout(cw, rank);
        const where = `cw ${cw} rank ${RANK_LABEL[rank]}`;
        expect(L.band, where).toBe(indexBand(cw));
        expect(L.indexBox.h, where).toBe(L.band);
        expect(L.indexBox.w, where).toBeLessThan(cw * 0.9);
        // the suit sits to the right of the rank, both inside the band
        expect(L.suit.x, where).toBeGreaterThan(L.rank.x);
        expect(L.suit.y, where).toBeGreaterThanOrEqual(0);
        expect(L.suit.y + L.suit.s, where).toBeLessThanOrEqual(L.band);
        expect(L.rank.y, where).toBeLessThanOrEqual(L.band);
        expect(L.rank.y - L.rank.size * 0.72, where).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it('nothing but the index enters the band', () => {
    for (const cw of WIDTHS) {
      for (let rank = 0; rank < 13; rank++) {
        const L = faceLayout(cw, rank);
        for (const b of L.body) expect(b.y, `cw ${cw} rank ${rank}`).toBeGreaterThanOrEqual(L.band);
      }
    }
  });

  it('everything stays on the card', () => {
    for (const cw of WIDTHS) {
      for (let rank = 0; rank < 13; rank++) {
        const L = faceLayout(cw, rank);
        for (const b of L.body) expect(inside(b, L.w, L.h), `cw ${cw} rank ${rank}`).toBe(true);
      }
    }
  });

  it('under 64 px a card is one large suit (courts: a letter with the suit under it)', () => {
    for (const cw of WIDTHS.filter((w) => w < FULL_FACE_CW)) {
      for (let rank = 0; rank < 13; rank++) {
        const L = faceLayout(cw, rank);
        expect(L.full).toBe(false);
        expect(L.pips).toHaveLength(0);
        expect(L.rotated).toBe(false);
        if (rank >= 10) {
          expect(L.letter).toBeTruthy();
          expect(L.letterSuit!.y, `cw ${cw}`).toBeGreaterThanOrEqual(L.letter!.y); // under the letter's baseline
        } else {
          expect(L.big).toBeTruthy();
          expect(L.big!.s).toBeGreaterThan(cw * 0.4);
          expect(Math.abs(L.big!.x + L.big!.s / 2 - cw / 2)).toBeLessThan(0.01); // centred
        }
      }
    }
  });

  it('from 64 px the number cards have their pips, 20% of the width, in columns at 28%, 50%, 72%', () => {
    for (const cw of WIDTHS.filter((w) => w >= FULL_FACE_CW)) {
      for (let rank = 1; rank < 10; rank++) {
        const L = faceLayout(cw, rank);
        expect(L.pips, `cw ${cw} rank ${rank + 1}`).toHaveLength(rank + 1);
        for (const p of L.pips) {
          expect(p.s, `cw ${cw}`).toBeGreaterThanOrEqual(cw * 0.155);
          expect(p.s).toBeLessThanOrEqual(cw * 0.2 + 0.01);
          const cx = (p.x + p.s / 2) / cw;
          expect([0.28, 0.5, 0.72].some((c) => Math.abs(c - cx) < 0.002), `column ${cx}`).toBe(true);
        }
        // the lower half is upside down, the upper not
        PIPS[rank]!.forEach((pip, i) => expect(!!L.pips[i]!.flip).toBe(!!pip.f));
        // pips do not overlap each other
        for (let i = 0; i < L.pips.length; i++)
          for (let j = i + 1; j < L.pips.length; j++)
            expect(hit({ ...L.pips[i]!, w: L.pips[i]!.s, h: L.pips[i]!.s }, { ...L.pips[j]!, w: L.pips[j]!.s, h: L.pips[j]!.s }), `cw ${cw} rank ${rank + 1} pips ${i},${j}`).toBe(false);
      }
    }
  });

  it('the ace is one very large pip', () => {
    for (const cw of [64, 100, 150]) {
      const L = faceLayout(cw, 0);
      expect(L.big!.s).toBeGreaterThan(cw * 0.5);
    }
  });

  it('courts get a framed panel, clear of the band, with the big letter inside it', () => {
    for (const cw of [64, 100, 150]) {
      for (const rank of [10, 11, 12]) {
        const L = faceLayout(cw, rank);
        const f = L.frame!;
        expect(f, `cw ${cw}`).toBeTruthy();
        expect(f.outer.y).toBeGreaterThanOrEqual(L.band);
        expect(inside(f.outer, L.w, L.h)).toBe(true);
        expect(f.letter.size).toBeGreaterThan(f.inner.w * 0.5);
        // the letter's body (cap height about 0.7 em) is inside the inner frame
        expect(f.letter.y - f.letter.size * 0.72).toBeGreaterThan(f.inner.y);
        expect(f.letter.y).toBeLessThan(f.inner.y + f.inner.h);
      }
    }
  });

  it('the rotated index never collides with the body', () => {
    for (const cw of WIDTHS.filter((w) => w >= FULL_FACE_CW)) {
      for (let rank = 0; rank < 13; rank++) {
        const L = faceLayout(cw, rank);
        if (!L.rotated) continue;
        const rot: Box = { x: L.w - L.indexBox.w, y: L.h - L.band, w: L.indexBox.w, h: L.band };
        for (const b of L.body) expect(hit(rot, b), `cw ${cw} rank ${rank}`).toBe(false);
      }
    }
  });

  it('it is shown on every full face of the sizes the games use', () => {
    for (const cw of [100, 150]) for (let rank = 0; rank < 13; rank++) expect(faceLayout(cw, rank).rotated, `cw ${cw} rank ${rank}`).toBe(true);
  });

  it('a card as wide as the fan step shows rank and suit: the index height equals the band', () => {
    for (const cw of WIDTHS) expect(faceLayout(cw, 9).indexBox.h).toBe(indexBand(cw));
    expect(cardHeight(30)).toBe(42);
  });
});
