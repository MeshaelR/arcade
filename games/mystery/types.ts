/** Shared types for Alibi. Pure TypeScript, no DOM. */

export type CatKind = 'room' | 'item' | 'time';

/**
 * A reference to "the person who ..." is a number: cat * 8 + val.
 * Category 0 is the suspects (val = suspect index); categories 1..K are the clue categories
 * (val = index of the value in that category).
 */
export type Ref = number;
export const ref = (cat: number, val: number): Ref => cat * 8 + val;
export const refCat = (r: Ref): number => r >> 3;
export const refVal = (r: Ref): number => r & 7;

/**
 * eq/ne: the two refs are / are not the same person.
 * before: time(a) < time(b).  gap: time(b) - time(a) === k.  lt/gt: time(a) < k / time(a) > k.
 * either: person(a) is person(b) or person(c).  nor: person(a) is neither person(b) nor person(c).
 * Fields a clue does not use are -1.
 */
export type ClueType = 'eq' | 'ne' | 'before' | 'gap' | 'lt' | 'gt' | 'either' | 'nor';
export type ClueKind = 'yes' | 'no' | 'linked' | 'linkedNo' | 'order' | 'either' | 'nor';

export interface Clue {
  t: ClueType;
  a: Ref;
  b: Ref;
  c: Ref;
  k: number;
  /** Rendered English. */
  text: string;
}

export interface Suspect {
  name: string;
  emoji: string;
  trait: string;
}

export interface CatValue {
  name: string;
  /** Short column label for the board header (about 9 characters). */
  short: string;
  emoji: string;
  /** Preposition for room values: "in" or "on". Absent for items and times. */
  prep?: 'in' | 'on';
}

export interface Category {
  kind: CatKind;
  /** Block heading, e.g. "Where". */
  label: string;
  values: CatValue[];
}

export interface AlibiPuzzle {
  seed: number;
  variant: string;
  n: number;
  settingId: string;
  title: string;
  emoji: string;
  scene: string;
  /** The crime line the culprit is identified by. It states the culprit's value in each of `crimeCats`. */
  crime: string;
  /** 1-based categories whose culprit values the crime line states. */
  crimeCats: number[];
  /**
   * Facts the crime line gives for free: the stated values belong to one person. The solver treats them as
   * fixed constraints, so no clue repeats them. Never shown as clues.
   */
  given: Clue[];
  suspects: Suspect[];
  /** One entry per clue category (index c - 1). */
  cats: Category[];
  /** Index (1-based, into cats + 1) of the time category, or 0 when this case has none. */
  timeCat: number;
  clues: Clue[];
  /** solution[c-1][suspect] = value index. */
  solution: number[][];
  culprit: number;
  epilogue: string;
}

export interface AlibiState {
  /** One char per cell: '0' blank, '1' cross, '2' tick. Blocks are cats, then suspect rows, then value columns. */
  marks: string;
  /** Capped list of undo entries; each entry is a list of idx * 3 + previousMark. */
  undo: number[][];
  /** Indices of clues struck as used. */
  used: number[];
  moves: number;
  hints: number;
  /** Suspects wrongly accused so far. */
  wrong: number[];
  solved: boolean;
}
