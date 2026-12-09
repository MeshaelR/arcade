/**
 * Where everything on a card face goes, in px of the card itself (the SVG's viewBox is 0 0 cw ch). Pure, so the rules of
 * the design are unit-tested instead of eyeballed:
 *
 *   INDEX  one row at the top-left: the rank and, right beside it, the suit, both inside a band indexBand(cw) px tall.
 *          Nothing else of the face enters the band, so a fan step as tall as the band shows rank AND suit completely.
 *   BODY   everything under the band.
 *          under FULL_FACE_CW (64 px): one large suit centred (courts: a large serif letter with the suit under it)
 *          from 64 px: number cards get the traditional pips (columns at 28%, 50%, 72% of the width, pips about 20% of
 *          the width, the lower half upside down), the ace one very large pip, courts a framed panel with a big serif
 *          letter and suit marks. A small rotated index sits bottom-right when it collides with nothing.
 */
import { FULL_FACE_CW, RANK_LABEL, cardHeight, indexBand } from './geometry';
import { PIPS } from './pips';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Mark {
  /** Top-left of the square the symbol is drawn in, and its side. */
  x: number;
  y: number;
  s: number;
  /** Stands on its head (rotated 180 degrees about its own centre). */
  flip?: true;
}
export interface FaceLayout {
  w: number;
  h: number;
  band: number;
  full: boolean;
  /** The index: rank text (baseline at y) and the suit beside it. */
  rank: { text: string; x: number; y: number; size: number; /** set for "10": the glyphs are squeezed to this width */ textLength?: number };
  suit: Mark;
  /** The index repeated upside down in the opposite corner (full faces, when nothing is in its way). */
  rotated: boolean;
  /** One big suit (small faces), or the ace's pip (full faces). */
  big?: Mark;
  /** Courts, small faces: a serif letter and the suit under it. */
  letter?: { text: string; x: number; y: number; size: number };
  letterSuit?: Mark;
  /** Number cards, full faces. */
  pips: Mark[];
  /** Courts, full faces: the panel and its inside. */
  frame?: { outer: Box; inner: Box; r: number; letter: { text: string; x: number; y: number; size: number }; marks: Mark[] };
  /** Everything drawn below the band, for tests (and for the rotated index's collision check). */
  body: Box[];
  /** The index's own box. */
  indexBox: Box;
}

/** Em widths of the rank glyphs in a bold sans, close enough to place the suit beside them. */
const EM: Record<string, number> = { A: 0.72, J: 0.56, Q: 0.78, K: 0.72, '10': 0.88 };
const emOf = (label: string): number => EM[label] ?? 0.58;

const hit = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const markBox = (m: Mark): Box => ({ x: m.x, y: m.y, w: m.s, h: m.s });

export function faceLayout(cw: number, rank: number, chIn?: number): FaceLayout {
  const W = cw;
  const H = chIn ?? cardHeight(cw);
  const band = indexBand(cw);
  const label = RANK_LABEL[rank] ?? '?';
  const full = cw >= FULL_FACE_CW;
  const court = rank >= 10;

  // ---- the index
  const size = band * 0.86;
  const x0 = Math.max(1.5, W * 0.06);
  const rankW = emOf(label) * size;
  const s = band * 0.72;
  const suit: Mark = { x: x0 + rankW + band * 0.1, y: (band - s) / 2, s };
  const rankT = { text: label, x: x0, y: band / 2 + size * 0.36, size, ...(label === '10' ? { textLength: rankW } : {}) };
  const indexW = suit.x + s;
  const indexBox: Box = { x: 0, y: 0, w: indexW, h: band };

  const m = Math.max(2, Math.round(H * 0.025));
  const out: FaceLayout = { w: W, h: H, band, full, rank: rankT, suit, rotated: false, pips: [], body: [], indexBox };

  if (!full) {
    const top = band + m;
    const bodyH = H - m - top;
    if (court) {
      const fs = Math.min(W * 0.7, bodyH * 0.5);
      const s2 = Math.min(W * 0.34, bodyH * 0.3);
      const gap = bodyH * 0.03;
      const total = fs * 0.7 + fs * 0.22 + gap + s2;
      const base = top + (bodyH - total) / 2 + fs * 0.7;
      out.letter = { text: label, x: W / 2, y: base, size: fs };
      out.letterSuit = { x: (W - s2) / 2, y: base + fs * 0.22 + gap, s: s2 };
      out.body.push({ x: W / 2 - fs * 0.4, y: base - fs * 0.7, w: fs * 0.8, h: fs * 0.7 }, markBox(out.letterSuit));
    } else {
      const b = Math.min(W * 0.74, bodyH * 0.8);
      out.big = { x: (W - b) / 2, y: top + (bodyH - b) / 2, s: b };
      out.body.push(markBox(out.big));
    }
    return out;
  }

  // ---- full faces
  const top = band + m;
  const colX = [W * 0.28, W * 0.5, W * 0.72];
  // reserve the bottom band for the rotated index when the pips can stay about a fifth of the width with it
  const region = (reserve: boolean): { top: number; h: number; pip: number } => {
    const bottom = reserve ? H - band - m : H - m;
    const h = bottom - top;
    return { top, h, pip: Math.min(W * 0.2, h * 0.235) };
  };
  let reg = region(true);
  let reserved = true;
  if (!court && rank > 0 && reg.pip < W * 0.16) {
    reg = region(false);
    reserved = false;
  }

  if (court) {
    const outer: Box = { x: W * 0.2, y: top, w: W * 0.6, h: reg.h };
    const inset = Math.max(2, W * 0.035);
    const inner: Box = { x: outer.x + inset, y: outer.y + inset, w: outer.w - 2 * inset, h: outer.h - 2 * inset };
    const fs = Math.min(inner.w * 0.82, inner.h * 0.42);
    const ms = Math.min(inner.w * 0.3, inner.h * 0.16);
    const cy = outer.y + outer.h / 2;
    const marks: Mark[] = [
      { x: outer.x + (outer.w - ms) / 2, y: inner.y + inset * 0.6, s: ms },
      { x: outer.x + (outer.w - ms) / 2, y: inner.y + inner.h - inset * 0.6 - ms, s: ms, flip: true },
    ];
    out.frame = { outer, inner, r: Math.max(2, W * 0.04), letter: { text: label, x: W / 2, y: cy + fs * 0.35, size: fs }, marks };
    out.body.push(outer);
  } else if (rank === 0) {
    const b = Math.min(W * 0.66, reg.h * 0.7);
    out.big = { x: (W - b) / 2, y: reg.top + (reg.h - b) / 2, s: b };
    out.body.push(markBox(out.big));
  } else {
    const p = reg.pip;
    for (const pip of PIPS[rank] ?? []) {
      const cx = colX[pip.c]!;
      const cy = reg.top + p / 2 + pip.t * (reg.h - p);
      const mk: Mark = { x: cx - p / 2, y: cy - p / 2, s: p, ...(pip.f ? { flip: true as const } : {}) };
      out.pips.push(mk);
      out.body.push(markBox(mk));
    }
  }

  // the rotated index: bottom-right, only when nothing of the body is in its way
  const rot: Box = { x: W - indexW, y: H - band, w: indexW, h: band };
  out.rotated = reserved ? true : !out.body.some((b) => hit(rot, b));
  if (out.rotated && out.body.some((b) => hit(rot, b))) out.rotated = false;
  return out;
}
