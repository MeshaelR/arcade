/**
 * Alibi generator. Pure and seeded: pick a setting, suspects and category values, draw a random solution,
 * build a pool of TRUE clues, then
 *   1. grow a clue set counterexample-by-counterexample until the solver finds no other solution, and
 *   2. drop every clue whose removal still leaves the solution unique (so none is redundant).
 * A configuration that misses its quality bar is retried with a derived seed (bounded).
 *
 * The crime line is part of the puzzle, not decoration: it states the culprit's value in two categories (both,
 * on easy), which tells the player those two belong to one person. That link is a GIVEN: the solver always
 * includes it, so no clue restates it and minimisation counts it. The quality bar also refuses a case where the
 * crime line plus any one (easy) or any two (normal, hard) clues already name the culprit without a grid.
 */
import { hashSeed, rng } from '../core/prng';
import type { Rng } from '../core/prng';
import { ITEMS, ROOMS, SETTINGS, SUSPECTS } from './data';
import type { PlaceDef } from './data';
import { solve, evalClue, fromSolution, newAssign } from './solver';
import type { Assign, Dims } from './solver';
import { clueText, crimeLine, epilogue, hourLabel, hourShort } from './text';
import type { TextCtx } from './text';
import type { AlibiPuzzle, CatKind, Category, Clue, ClueKind, ClueType, Ref } from './types';
import { ref } from './types';

export interface VariantCfg {
  n: number;
  k: number;
  /** Most direct "X was in the Y" clues allowed. */
  yesCap: number;
  minClues: number;
  maxClues: number;
  /** Share of the final clues that may be plain direct yes/no clues. */
  maxDirect: number;
  /** The crime line plus up to this many clues must leave at least two possible culprits. */
  nameSize: number;
  /** At least this many "X was not ..." clues (direct or linked). */
  negMin: number;
  weight: Record<ClueKind, number>;
}

export const VARIANTS: Record<string, VariantCfg> = {
  easy: { n: 4, k: 2, yesCap: 3, minClues: 4, maxClues: 9, maxDirect: 0.7, nameSize: 1, negMin: 0, weight: { yes: 2, no: 2.4, linked: 1.4, linkedNo: 2.4, order: 1.2, either: 1, nor: 1 } },
  normal: { n: 4, k: 3, yesCap: 1, minClues: 6, maxClues: 13, maxDirect: 0.45, nameSize: 2, negMin: 1, weight: { yes: 1, no: 2.4, linked: 2, linkedNo: 3, order: 2, either: 1.6, nor: 1.4 } },
  hard: { n: 5, k: 3, yesCap: 1, minClues: 9, maxClues: 19, maxDirect: 0.4, nameSize: 2, negMin: 1, weight: { yes: 1, no: 2.2, linked: 2, linkedNo: 3, order: 2, either: 1.6, nor: 1.4 } },
  // nobody is simply placed: every clue ties two unknowns together, rules things out or gives an order
  expert: { n: 5, k: 3, yesCap: 0, minClues: 8, maxClues: 19, maxDirect: 0.2, nameSize: 2, negMin: 1, weight: { yes: 0, no: 0.35, linked: 0.9, linkedNo: 3, order: 2.4, either: 2.4, nor: 2.2 } },
};

const CAT_LABEL: Record<CatKind, string> = { room: 'Where', item: 'Carrying', time: 'Seen at' };
const MAX_ATTEMPTS = 12;
/** Expert turns down about two cases in three, so it gets more goes before the quality bar is waived. */
const EXPERT_ATTEMPTS = 48;

export function clueKind(c: Clue): ClueKind {
  switch (c.t) {
    case 'eq':
      return c.a >> 3 === 0 ? 'yes' : 'linked';
    case 'ne':
      return c.a >> 3 === 0 ? 'no' : 'linkedNo';
    case 'either':
      return 'either';
    case 'nor':
      return 'nor';
    default:
      return 'order';
  }
}

const mk = (t: ClueType, a: Ref, b = -1, c = -1, k = -1): Clue => ({ t, a, b, c, k, text: '' });

/** Every true clue of the supported shapes, in a deterministic order (the either/or pairs get their sides shuffled). */
export function buildPool(d: Dims, truth: Assign, r: Rng): Clue[] {
  const { n, k, time } = d;
  const refs: Ref[] = [];
  for (let c = 0; c <= k; c++) for (let v = 0; v < n; v++) refs.push(ref(c, v));
  const person = (x: Ref): number => (x >> 3 === 0 ? x & 7 : truth.inv[(x >> 3) * n + (x & 7)]!);
  const tm = (x: Ref): number => (x >> 3 === time ? x & 7 : truth.val[time * n + person(x)]!);
  const out: Clue[] = [];

  for (let i = 0; i < refs.length; i++) {
    for (let j = i + 1; j < refs.length; j++) {
      const x = refs[i]!;
      const y = refs[j]!;
      if (x >> 3 === y >> 3) continue;
      out.push(mk(person(x) === person(y) ? 'eq' : 'ne', x, y));
    }
  }
  if (time) {
    const nt = refs.filter((x) => x >> 3 !== time);
    for (const x of nt) {
      // "before the first-but-one hour" and "after the last-but-one" pin one slot: that is a direct clue in disguise
      for (let kk = 2; kk <= n - 1; kk++) {
        if (tm(x) < kk) out.push(mk('lt', x, -1, -1, kk));
      }
      for (let kk = 0; kk <= n - 3; kk++) {
        if (tm(x) > kk) out.push(mk('gt', x, -1, -1, kk));
      }
      for (const y of nt) {
        if (x === y || person(x) === person(y)) continue;
        const diff = tm(y) - tm(x);
        if (diff > 0) out.push(mk('before', x, y));
        if (diff === 1 || diff === 2) out.push(mk('gap', x, y, -1, diff));
      }
    }
  }
  for (const a of refs) {
    const ca = a >> 3;
    if (ca === 0) continue;
    const pa = person(a);
    const others = refs.filter((x) => x >> 3 !== ca);
    for (const x of others) {
      if (person(x) === pa) {
        for (const y of others) {
          if (y === x || person(y) === pa) continue;
          const [b, c] = r.next() < 0.5 ? [x, y] : [y, x];
          out.push(mk('either', a, b, c));
        }
      } else {
        for (const y of others) {
          if (y <= x || person(y) === pa || person(y) === person(x)) continue;
          out.push(mk('nor', a, x, y));
        }
      }
    }
  }
  return out;
}

function randomAssign(d: Dims, r: Rng): Assign {
  const a = newAssign(d);
  for (let c = 1; c <= d.k; c++) {
    const perm = r.shuffle(Array.from({ length: d.n }, (_, i) => i));
    for (let s = 0; s < d.n; s++) {
      a.val[c * d.n + s] = perm[s]!;
      a.inv[c * d.n + perm[s]!] = s;
    }
  }
  return a;
}

const sameAssign = (a: Assign, b: Assign): boolean => a.val.every((v, i) => v === b.val[i]);

/**
 * Could the crime line plus these clues alone (no grid work) point at just one suspect? True when every
 * other suspect is impossible as the culprit, i.e. nobody else can hold the crime line's values.
 */
export function namesCulprit(d: Dims, given: Clue[], subset: Clue[], culprit: number): boolean {
  const crimeRef = given[0]!.a;
  for (let s = 0; s < d.n; s++) {
    if (s === culprit) continue;
    const res = solve(d, [...given, ...subset, mk('eq', ref(0, s), crimeRef)], 1, undefined, 60_000);
    if (!res.complete || res.count > 0) return false;
  }
  return true;
}

/** True when some set of at most `size` clues (1 or 2) names the culprit together with the crime line. */
export function namedTooSoon(d: Dims, given: Clue[], clues: Clue[], culprit: number, size: number): boolean {
  for (let i = 0; i < clues.length; i++) {
    if (namesCulprit(d, given, [clues[i]!], culprit)) return true;
    if (size < 2) continue;
    for (let j = i + 1; j < clues.length; j++) if (namesCulprit(d, given, [clues[i]!, clues[j]!], culprit)) return true;
  }
  return false;
}

export interface BuildStats {
  attempts: number;
  clues: number;
  fallback: boolean;
}

function tryBuild(seed: number, variant: string, last: boolean): { puzzle: AlibiPuzzle; fallback: boolean } | null {
  const cfg = VARIANTS[variant] ?? VARIANTS.normal!;
  const { n, k } = cfg;
  const r = rng(seed);

  const setting = r.pick(SETTINGS);
  const suspects = r.shuffle(SUSPECTS).slice(0, n).map((s) => ({ name: s.name, emoji: s.emoji, trait: s.trait }));
  let kinds: CatKind[] = ['room', 'item', 'time'];
  if (k === 2) kinds = r.shuffle(kinds).slice(0, 2).sort((x, y) => (['room', 'item', 'time'].indexOf(x) - ['room', 'item', 'time'].indexOf(y)));
  const rooms = ROOMS.filter((x) => !setting.noRooms.includes(x.name));
  const hour0 = r.pick(setting.hours);
  const cats: Category[] = kinds.map((kind) => {
    const place = (p: PlaceDef) => ({ name: p.name, short: p.short, emoji: p.emoji, ...(p.prep ? { prep: p.prep } : {}) });
    if (kind === 'room') return { kind, label: CAT_LABEL.room, values: r.shuffle(rooms).slice(0, n).map(place) };
    if (kind === 'item') return { kind, label: CAT_LABEL.item, values: r.shuffle(ITEMS).slice(0, n).map(place) };
    const values = Array.from({ length: n }, (_, i) => {
      return { name: hourLabel(hour0 + i), short: hourShort(hour0 + i), emoji: '🕒' };
    });
    return { kind, label: CAT_LABEL.time, values };
  });
  const timeCat = kinds.indexOf('time') + 1;
  const d: Dims = { n, k, time: timeCat };

  const truth = randomAssign(d, r);
  const solution: number[][] = [];
  for (let c = 1; c <= k; c++) solution.push(Array.from({ length: n }, (_, s) => truth.val[c * n + s]!));
  const culprit = r.int(n);
  // The crime line states the culprit's values in two categories (both when there are only two); that link is a given.
  let crimeCats = Array.from({ length: k }, (_, i) => i + 1);
  if (k === 3) {
    const drop = r.int(3) + 1;
    crimeCats = crimeCats.filter((c) => c !== drop);
  }
  const culpritRef = (c: number): Ref => ref(c, solution[c - 1]![culprit]!);
  const given: Clue[] = [mk('eq', culpritRef(crimeCats[0]!), culpritRef(crimeCats[1]!))];

  const pool = buildPool(d, truth, r);
  const yesCount = (cs: Clue[]) => cs.filter((c) => clueKind(c) === 'yes').length;
  let fallback = false;
  let chosen: Clue[] = [];

  // --- 1. counterexample-guided growth ---
  const sample: Assign[] = [];
  for (let i = 0; i < 24; i++) {
    const a = randomAssign(d, r);
    if (!sameAssign(a, truth)) sample.push(a);
  }
  const counts: Record<string, number> = {};
  const yesChosen = () => chosen.filter((c) => clueKind(c) === 'yes').length;
  /** Variety key: the order clues count by sub-type so "exactly two hours" cannot flood a case. */
  const shape = (c: Clue): string => (clueKind(c) === 'order' ? c.t : clueKind(c));
  const sub = (c: Clue): number => (c.t === 'gap' ? 0.55 : 1);
  let done = false;
  for (let iter = 0; iter < 90 && !done; iter++) {
    const res = solve(d, [...given, ...chosen], 1, truth.val);
    if (!res.complete) return null;
    if (res.count === 0) {
      done = true;
      break;
    }
    const alt = res.solutions[0]!;
    sample.push(alt);
    let best: Clue | null = null;
    let bestScore = -1;
    const killers = pool.filter((cl) => evalClue(d, cl, alt) === 0 && !(clueKind(cl) === 'yes' && yesChosen() >= cfg.yesCap));
    // look at a random handful of killers, not all of them
    const look = r.shuffle(killers).slice(0, 140);
    for (const cl of look) {
      let kills = 0;
      for (const s of sample) if (evalClue(d, cl, s) === 0) kills++;
      const score = (Math.pow(kills, 0.8) * cfg.weight[clueKind(cl)] * sub(cl) * (0.6 + 0.8 * r.next())) / (1 + 0.45 * (counts[shape(cl)] ?? 0));
      if (score > bestScore) {
        bestScore = score;
        best = cl;
      }
    }
    if (!best) return null; // cannot happen: a direct "no" always kills a counterexample
    counts[shape(best)] = (counts[shape(best)] ?? 0) + 1;
    chosen.push(best);
  }
  if (!done) return null;

  // --- 2. minimise: every clue is tried for removal, in random order ---
  for (const cl of r.shuffle(chosen)) {
    const rest = chosen.filter((c) => c !== cl);
    const res = solve(d, [...given, ...rest], 1, truth.val);
    if (!res.complete) return null;
    if (res.count === 0) chosen = rest;
  }

  // --- quality bar ---
  const direct = chosen.filter((c) => clueKind(c) === 'yes' || clueKind(c) === 'no').length;
  const ok =
    chosen.length >= cfg.minClues &&
    chosen.length <= cfg.maxClues &&
    direct <= Math.ceil(chosen.length * cfg.maxDirect) &&
    yesCount(chosen) <= cfg.yesCap &&
    chosen.filter((c) => clueKind(c) === 'no' || clueKind(c) === 'linkedNo').length >= cfg.negMin &&
    !namedTooSoon(d, given, chosen, culprit, cfg.nameSize);
  if (!ok && !last) return null;
  if (!ok) fallback = true;

  // --- words ---
  const tctx: TextCtx = { suspects, cats };
  const tr = rng(hashSeed(`alibi-text:${seed}`));
  const clues = r.shuffle(chosen).map((cl) => ({ ...cl, text: clueText(tctx, cl, tr) }));
  const culpritVals = solution.map((row) => row[culprit]!);
  const crime = crimeLine(tctx, setting, culpritVals, crimeCats, tr);
  const epi = epilogue(tctx, setting, culprit, culpritVals, tr);
  const puzzle: AlibiPuzzle = {
    seed: 0,
    variant,
    n,
    settingId: setting.id,
    title: setting.title,
    emoji: setting.emoji,
    scene: setting.scene,
    crime,
    crimeCats,
    given,
    suspects,
    cats,
    timeCat,
    clues,
    solution,
    culprit,
    epilogue: epi,
  };
  return { puzzle, fallback };
}

export const lastBuild: BuildStats = { attempts: 0, clues: 0, fallback: false };

export function generate(seed: number, variant: string): AlibiPuzzle {
  const v = VARIANTS[variant] ? variant : 'normal';
  const tries = v === 'expert' ? EXPERT_ATTEMPTS : MAX_ATTEMPTS;
  for (let attempt = 0; attempt < tries; attempt++) {
    const s = attempt === 0 ? seed : hashSeed(`alibi:${seed}:${attempt}`);
    const last = attempt === tries - 1;
    const res = tryBuild(s, v, last);
    if (res) {
      lastBuild.attempts = attempt + 1;
      lastBuild.clues = res.puzzle.clues.length;
      lastBuild.fallback = res.fallback;
      return { ...res.puzzle, seed, variant: v };
    }
  }
  // Unreachable in practice (the last attempt only fails on a solver budget overrun): a trivially unique case.
  return directCase(seed, v);
}

/** Last resort: one direct "yes" clue per cell. Always unique, never expected. */
function directCase(seed: number, variant: string): AlibiPuzzle {
  const cfg = VARIANTS[variant]!;
  for (let a = 0; a < 64; a++) {
    // search for a seed whose last attempt works with the quality bar waived; bounded by 64 derived seeds
    const res = tryBuild(hashSeed(`alibi-direct:${seed}:${a}`), variant, true);
    if (res) return { ...res.puzzle, seed, variant };
  }
  throw new Error(`alibi: could not build a case for seed ${seed} (${cfg.n} suspects)`);
}
