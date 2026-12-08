/** English for clues, the crime line and the epilogue. Variation comes from the seeded rng handed in. */
import type { Rng } from '../core/prng';
import type { Category, Clue, Ref, Suspect } from './types';
import type { SettingDef } from './data';

export interface TextCtx {
  suspects: Suspect[];
  /** cats[c - 1] */
  cats: Category[];
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function hourLabel(h: number): string {
  const x = ((h % 24) + 24) % 24;
  if (x === 0) return 'midnight';
  if (x === 12) return 'noon';
  return x < 12 ? `${x} am` : `${x - 12} pm`;
}

const valueName = (t: TextCtx, r: Ref): string => t.cats[(r >> 3) - 1]!.values[r & 7]!.name;

/** "whoever carried the lantern" (subject position, may be capitalised) or "the person with the lantern". */
function who(t: TextCtx, r: Ref, rng: Rng, allowWhoever: boolean): string {
  const c = r >> 3;
  if (c === 0) return t.suspects[r & 7]!.name;
  const cat = t.cats[c - 1]!;
  const name = valueName(t, r);
  const w = allowWhoever;
  switch (cat.kind) {
    case 'room':
      return w ? rng.pick([`whoever was in the ${name}`, `the person in the ${name}`]) : `the person in the ${name}`;
    case 'item': {
      const i = name.toLowerCase();
      return w ? rng.pick([`whoever carried the ${i}`, `the person with the ${i}`, `whoever had the ${i}`]) : rng.pick([`the person with the ${i}`, `the person carrying the ${i}`]);
    }
    case 'time':
      return w ? rng.pick([`whoever was seen at ${name}`, `the person seen at ${name}`]) : `the person seen at ${name}`;
  }
}

/** What a person with attribute `r` did, positive. "was in the Cellar". */
function does(t: TextCtx, r: Ref, rng: Rng): string {
  const name = valueName(t, r);
  switch (t.cats[(r >> 3) - 1]!.kind) {
    case 'room':
      return rng.pick([`was in the ${name}`, `was seen in the ${name}`, `was found in the ${name}`]);
    case 'item':
      return rng.pick([`carried the ${name.toLowerCase()}`, `had the ${name.toLowerCase()}`, `was holding the ${name.toLowerCase()}`]);
    case 'time':
      return rng.pick([`was seen at ${name}`, `was spotted at ${name}`]);
  }
}

function doesNot(t: TextCtx, r: Ref, rng: Rng): string {
  const name = valueName(t, r);
  switch (t.cats[(r >> 3) - 1]!.kind) {
    case 'room':
      return rng.pick([`was not in the ${name}`, `wasn't in the ${name}`, `was not found in the ${name}`]);
    case 'item':
      return rng.pick([`did not carry the ${name.toLowerCase()}`, `was not holding the ${name.toLowerCase()}`, `didn't have the ${name.toLowerCase()}`]);
    case 'time':
      return rng.pick([`was not seen at ${name}`, `wasn't seen at ${name}`]);
  }
}

/** "the Study held ..." only reads for rooms. */
function roomOf(t: TextCtx, r: Ref): string | null {
  return t.cats[(r >> 3) - 1]!.kind === 'room' ? valueName(t, r) : null;
}

function hours(k: number): string {
  return k === 1 ? 'one hour' : k === 2 ? 'two hours' : `${k} hours`;
}

export function clueText(t: TextCtx, cl: Clue, rng: Rng): string {
  switch (cl.t) {
    case 'eq': {
      if (cl.a >> 3 === 0) {
        const s = t.suspects[cl.a & 7]!.name;
        const p = does(t, cl.b, rng);
        return rng.pick([`${s} ${p}.`, `${s} ${p}.`, `Witnesses agree that ${s} ${p}.`, `It is certain that ${s} ${p}.`]);
      }
      const [x, y] = rng.next() < 0.5 ? [cl.a, cl.b] : [cl.b, cl.a];
      const p = does(t, y, rng);
      if (rng.next() < 0.25) return `The staff confirm that ${who(t, x, rng, false)} ${p}.`;
      return `${cap(who(t, x, rng, true))} ${p}.`;
    }
    case 'ne': {
      if (cl.a >> 3 === 0) {
        const s = t.suspects[cl.a & 7]!.name;
        const p = doesNot(t, cl.b, rng);
        return rng.pick([`${s} ${p}.`, `${s} ${p}.`, `We know that ${s} ${p}.`, `${s} ${p}, which the staff confirmed.`]);
      }
      const [x, y] = rng.next() < 0.5 ? [cl.a, cl.b] : [cl.b, cl.a];
      return `${cap(who(t, x, rng, true))} ${doesNot(t, y, rng)}.`;
    }
    case 'before': {
      const x = who(t, cl.a, rng, true);
      const y = who(t, cl.b, rng, true);
      return rng.pick([
        `${cap(x)} was seen earlier than ${y}.`,
        `${cap(x)} was seen before ${y}.`,
        `${cap(y)} was seen later than ${x}.`,
        `${cap(y)} was seen after ${x}.`,
      ]);
    }
    case 'gap': {
      const x = who(t, cl.a, rng, true);
      const y = who(t, cl.b, rng, true);
      return rng.next() < 0.5 ? `${cap(y)} was seen exactly ${hours(cl.k)} after ${x}.` : `${cap(x)} was seen exactly ${hours(cl.k)} before ${y}.`;
    }
    case 'lt': {
      const h = t.cats[t.cats.findIndex((c) => c.kind === 'time')]!.values[cl.k]!.name;
      return `${cap(who(t, cl.a, rng, true))} was seen ${rng.pick(['before', 'earlier than'])} ${h}.`;
    }
    case 'gt': {
      const h = t.cats[t.cats.findIndex((c) => c.kind === 'time')]!.values[cl.k]!.name;
      return `${cap(who(t, cl.a, rng, true))} was seen ${rng.pick(['after', 'later than'])} ${h}.`;
    }
    case 'either': {
      const b = who(t, cl.b, rng, false);
      const c = who(t, cl.c, rng, false);
      const room = roomOf(t, cl.a);
      const roll = rng.next();
      if (room && roll < 0.35) return `The ${room} held either ${b} or ${c}.`;
      if (roll < 0.7) return `Either ${b} or ${c} ${does(t, cl.a, rng)}.`;
      return `${cap(who(t, cl.a, rng, false))} was either ${b} or ${c}.`;
    }
    case 'nor': {
      const b = who(t, cl.b, rng, false);
      const c = who(t, cl.c, rng, false);
      if (rng.next() < 0.7) return `Neither ${b} nor ${c} ${does(t, cl.a, rng)}.`;
      return `${cap(who(t, cl.a, rng, false))} was neither ${b} nor ${c}.`;
    }
  }
}

/** The crime line. `culprit[c - 1]` is the culprit's value in each clue category. */
export function crimeLine(t: TextCtx, setting: SettingDef, culprit: number[], rng: Rng): string {
  let room = '';
  let time = '';
  let item = '';
  t.cats.forEach((cat, i) => {
    const name = cat.values[culprit[i]!]!.name;
    if (cat.kind === 'room') room = name;
    else if (cat.kind === 'time') time = name;
    else item = name.toLowerCase();
  });
  const loot = cap(setting.loot);
  const where = room ? ` from the ${room}` : '';
  const when = time ? ` at ${time}` : '';
  const verb = room ? rng.pick(['was stolen', 'was taken', 'vanished']) : rng.pick(['was stolen', 'was taken']);
  let line = `${loot} ${verb}${where}${when}.`;
  if (item) line += ' ' + rng.pick([`The thief was seen with the ${item}.`, `Whoever did it was carrying the ${item}.`, `A witness saw the ${item} in the thief's hands.`]);
  return line;
}

export function epilogue(t: TextCtx, setting: SettingDef, culpritSuspect: number, culprit: number[], rng: Rng): string {
  const s = t.suspects[culpritSuspect]!;
  let where = '';
  let when = '';
  let withItem = '';
  t.cats.forEach((cat, i) => {
    const name = cat.values[culprit[i]!]!.name;
    if (cat.kind === 'room') where = ` from the ${name}`;
    else if (cat.kind === 'time') when = ` at ${name}`;
    else withItem = `, the ${name.toLowerCase()} still in hand`;
  });
  const tail = `${where}${when}${withItem}`;
  const first = rng.pick([
    `${s.name}, ever so ${s.trait}, finally confessed to taking ${setting.loot}${tail}.`,
    `It was ${s.name} all along: the ${s.trait} one had slipped ${setting.loot} away${tail}.`,
    `Nobody had suspected ${s.name}, so ${s.trait} all evening, yet ${s.name} had taken ${setting.loot}${tail}.`,
  ]);
  return `${first} ${setting.coda}`;
}
