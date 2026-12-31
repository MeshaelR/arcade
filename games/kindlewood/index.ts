import type { GameLogic } from '../core/types';
import { hashSeed, rng } from '../core/prng';
import { meta } from './meta';

// A card id encodes both its find (rank) and its sky symbol (suit).
export const rank = (id: number) => (id % 9) + 1;
export const suit = (id: number) => Math.floor(id / 9);
export const suits = ['leaf', 'drop', 'sun', 'moon.'] as const;
export const finds = ['Fern', 'Acorn', 'Mushroom', 'Berries', 'Pinecone', 'Honey', 'Strawberry', 'Crystal', 'Lantern'];
export const sprites = [6, 2, 0, 1, 4, 3, 5, 7, 8];
export const targets = [250, 620, 860, 1650, 2600, 3600, 5400, 7500];
export const deck = Array.from({ length: 36 }, (_, i) => i);
export const patterns = [
  ['Gather', 'Any cards', 1],
  ['Pair', 'Two equal numbers', 2],
  ['Two pairs', 'Two different pairs', 3],
  ['Trio', 'Three equal numbers', 4],
  ['Trail', 'Four consecutive numbers', 4],
  ['Grove', 'Four of one suit', 4],
  ['Long trail', 'Five consecutive numbers', 6],
  ['Full grove', 'Five of one suit', 6],
  ['Full house', 'A trio and a pair', 7],
  ['Quartet', 'Four equal numbers', 9],
  ['Starfall', 'Five consecutive, one suit', 14],
] as const;
export const charms = [
  ['Pine resin', 'Add 8 to every hand before multiplying.'],
  ['Sweet tooth', 'Each even card adds 5 before multiplying.'],
  ['Foxglove', 'Each odd card adds 5 before multiplying.'],
  ['Moonstone', 'Add 2 to the multiplier for each moon.'],
  ['Sundew', 'Add 2 to the multiplier for each drop.'],
  ['Sun syrup', 'Add 2 to the multiplier for each sun.'],
  ['Wild mint', 'Add 2 to the multiplier for each leaf.'],
  ['Twins', 'Add 3 to the multiplier if any number repeats.'],
  ['Nightlight', 'Double the first hand of each night.'],
  ['Bramble', 'Add 4 to the multiplier for a trail or grove.'],
  ['Firefly', 'Gain one extra hand every night.'],
  ['Tiny giants', 'Numbers 1 through 4 each add 9 before multiplying.'],
  ['Evergreen', 'Add 1 to the multiplier per earlier play of this pattern, up to 6.'],
  ['Gilded crown', 'Each gilded card adds 3 to the multiplier.'],
  ['Firebird', 'Each discard adds one Blaze charge.'],
  ['Last drum', 'Triple the final hand of each night.'],
  ['Mirror lake', 'Double hands with all four suits.'],
  ['Tea for two', 'Double pairs and trios played with just 2 or 3 cards.'],
] as const;

export const trial = (night: number) =>
  night === 3
    ? 'Gale · Play up to 4 cards'
    : night === 6
      ? 'Frost · Repeats score half'
      : night === 8
        ? 'Eclipse · 1 less hand, Blaze ×3'
        : '';
export const blazeFactor = (s: Camp) => (s.night === 8 ? 3 : 2);
export const cardLimit = (s: Camp) => (s.night === 3 ? 4 : 5);
export const rewardSparks = (s: Camp) => 2 + s.hands;
export const gildCost = 3,
  rerollCost = 2;
function embers() {
  return {
    wildfire: false,
    wildWins: 0,
    charge: 0,
    sparks: 0,
    gilded: finds.map(() => 0),
    rerolls: 0,
    history: patterns.map(() => 0),
    lastPattern: -1,
  };
}
export interface Camp extends ReturnType<typeof embers> {
  seed: number;
  run: number;
  night: number;
  warmth: number;
  hands: number;
  discards: number;
  hand: number[];
  pile: number[];
  charms: number[];
  moves: number;
  best: number;
  peak: number;
  total: number;
  wins: number;
  sound: boolean;
  sorted: boolean;
  journal: number[];
  patternsFound: number[];
}
export const handLimit = (s: Camp) => (s.night === 8 ? 3 : 4) + s.charms.filter((c) => c === 10).length;
export const goal = (s: Camp, night = s.night) =>
  Math.round(targets[night - 1]! * (s.wildfire ? (15 + night) / 10 : 1));
export const phase = (s: Camp) =>
  s.warmth >= goal(s) ? (s.night === 8 ? 'won' : 'choose') : s.hands ? 'play' : 'lost';
const random = (s: Camp, key: string) => rng(hashSeed([s.seed, s.run, s.night, key].join('/')));

function deal(s: Camp): Camp {
  const shuffled = random(s, 'deck').shuffle(deck);
  // The first camp teaches both a trail and matching finds.
  const opening = [2, 12, 22, 32, 6, 8, 10, 35];
  const cards = s.run === 1 && s.night === 1 ? [...opening, ...shuffled.filter((c) => !opening.includes(c))] : shuffled;
  return {
    ...s,
    lastPattern: -1,
    rerolls: 0,
    hand: cards.slice(0, 8),
    pile: cards.slice(8),
    hands: handLimit(s),
    discards: 3,
    warmth: 0,
  };
}
export function start(seed: number, old?: Camp, keepsake?: number): Camp {
  const starting = keepsake !== undefined && old?.journal.includes(keepsake) ? [keepsake] : [];
  return deal({
    ...embers(),
    seed,
    wildfire: starting.length === 1,
    wildWins: old?.wildWins ?? 0,
    run: (old?.run ?? 0) + 1,
    night: 1,
    warmth: 0,
    hands: 4,
    discards: 3,
    hand: [],
    pile: [],
    charms: starting,
    moves: 0,
    best: old?.best ?? 0,
    peak: 0,
    total: 0,
    wins: old?.wins ?? 0,
    sound: old?.sound ?? true,
    sorted: old?.sorted ?? false,
    journal: old?.journal ?? [],
    patternsFound: old?.patternsFound ?? [],
  });
}
export function offers(s: Camp) {
  // Deal from three separate bags. A reroll always changes all three offers.
  const gen = random(s, 'reward');
  const bags = [
    [0, 1, 2, 11],
    [3, 4, 5, 6, 7, 8, 9, 10],
    [12, 13, 14, 15, 16, 17],
  ];
  return gen.shuffle(bags.map((bag) => gen.shuffle(bag)[s.rerolls % bag.length]!));
}
export function reroll(s: Camp) {
  if (phase(s) !== 'choose' || s.sparks < rerollCost) return s;
  return { ...s, sparks: s.sparks - rerollCost, rerolls: s.rerolls + 1 };
}
export function gild(s: Camp, index: number) {
  if (phase(s) !== 'choose' || s.sparks < gildCost || !Number.isInteger(index) || !(s.gilded[index]! < 3)) return s;
  return { ...s, sparks: s.sparks - gildCost, gilded: s.gilded.map((n, i) => n + Number(i === index)) };
}
export function choose(s: Camp, id: number) {
  if (phase(s) !== 'choose' || !offers(s).includes(id)) return s;
  return deal({ ...s, night: s.night + 1, charms: [...s.charms, id], journal: [...new Set([...s.journal, id])] });
}

export function evaluate(s: Camp, cards: number[], ignite = false) {
  const nums = cards.map(rank);
  const types = cards.map(suit);
  const repetitions = nums.map((n) => nums.filter((k) => k === n).length);
  const longest = Math.max(0, ...repetitions);
  const pairs = repetitions.filter((x) => x === 2).length / 2;
  const flush = Math.max(0, ...types.map((t) => types.filter((k) => t === k).length));
  const trail = Math.max(
    0,
    ...nums.map((n) => {
      let len = 1;
      while (nums.includes(n + len)) len++;
      return len;
    }),
  );
  const pattern =
    trail === 5 && flush === 5
      ? 10
      : longest === 4
        ? 9
        : longest === 3 && pairs
          ? 8
          : flush === 5
            ? 7
            : trail === 5
              ? 6
              : flush === 4
                ? 5
                : trail === 4
                  ? 4
                  : longest === 3
                    ? 3
                    : pairs === 2
                      ? 2
                      : pairs
                        ? 1
                        : 0;
  const spare = pattern ? 5 - cards.length : 0;
  const blazing = ignite && s.charge === 3 && cards.length > 0;
  const chargeGain = blazing ? 0 : Math.min(3 - s.charge, spare);
  const frozen = s.night === 6 && s.lastPattern === pattern;
  const numbers = nums.reduce((a, b) => a + b, 0);
  const gold = nums.reduce((a, b) => a + 9 * s.gilded[b - 1]!, 0);
  let base = numbers + gold + 6 * spare,
    mult: number = patterns[pattern]![2],
    factor = blazing ? blazeFactor(s) : 1;
  const active: number[] = [];
  const bonuses: { id: number; base: number; mult: number; factor: number }[] = [];
  for (const c of s.charms) {
    const prevBase = base,
      prevMult = mult,
      prevFactor = factor;
    if (c === 0) base += 8;
    if (c === 1 || c === 2) base += 5 * nums.filter((n) => n % 2 === c - 1).length;
    if (c >= 3 && c <= 6) mult += 2 * types.filter((t) => t === [3, 1, 2, 0][c - 3]).length;
    if (c === 7 && longest >= 2) mult += 3;
    if (c === 8 && s.hands === handLimit(s)) factor *= 2;
    if (c === 9 && (trail >= 4 || flush >= 4)) mult += 4;
    if (c === 11) base += 9 * nums.filter((n) => n < 5).length;
    if (c === 12) mult += Math.min(6, s.history[pattern]!);
    if (c === 13) mult += 3 * nums.filter((n) => s.gilded[n - 1]).length;
    if (c === 15 && s.hands === 1) factor *= 3;
    if (c === 16 && new Set(types).size === 4) factor *= 2;
    if (c === 17 && pattern && cards.length <= 3) factor *= 2;
    if (prevBase !== base || prevMult !== mult || prevFactor !== factor) {
      active.push(c);
      bonuses.push({ id: c, base: base - prevBase, mult: mult - prevMult, factor: factor / prevFactor });
    }
  }
  mult *= factor;
  const points = cards.length ? Math.floor((base * mult) / (frozen ? 2 : 1)) : 0;
  return {
    numbers,
    gold,
    spare,
    bonuses,
    chargeGain,
    blazing,
    frozen,
    pattern,
    name: patterns[pattern]![0],
    base,
    mult,
    points,
    active,
  };
}

export function play(s: Camp, cards: number[], discard = false, ignite = false): Camp {
  if (
    phase(s) !== 'play' ||
    (discard && !s.discards) ||
    !cards.length ||
    cards.length > (discard ? 5 : cardLimit(s)) ||
    new Set(cards).size !== cards.length ||
    !cards.every((c) => s.hand.includes(c))
  )
    return s;
  const scored = evaluate(s, cards, ignite);
  const points = discard ? 0 : scored.points;
  const next = {
    ...s,
    charge: discard
      ? Math.min(3, s.charge + s.charms.filter((c) => c === 14).length)
      : scored.blazing
        ? 0
        : s.charge + scored.chargeGain,
    lastPattern: discard ? s.lastPattern : scored.pattern,
    history: discard ? s.history : s.history.map((n, i) => n + Number(i === scored.pattern)),
    moves: s.moves + 1,
    warmth: s.warmth + points,
    hands: s.hands - Number(!discard),
    discards: s.discards - Number(discard),
    best: Math.max(s.best, points),
    peak: Math.max(s.peak, points),
    total: s.total + points,
  };
  if (!discard && !s.patternsFound.includes(scored.pattern)) next.patternsFound = [...s.patternsFound, scored.pattern];
  const pile = s.pile.slice();
  if (pile.length < cards.length) {
    pile.push(...random(s, 'refill' + s.moves).shuffle(deck.filter((c) => !s.hand.includes(c) && !pile.includes(c))));
  }
  next.hand = s.hand.map((c) => (cards.includes(c) ? pile.shift()! : c));
  next.pile = pile;
  if (phase(next) === 'choose') next.sparks += rewardSparks(next);
  if (phase(next) === 'won') {
    next.wins++;
    if (next.wildfire) next.wildWins++;
  }
  return next;
}

function valid(_: number, v: unknown): v is Camp {
  if (!v || typeof v !== 'object') return false;
  const s = v as Camp;
  const nat = (n: number) => Number.isSafeInteger(n) && n >= 0;
  if (
    ![s.seed, s.run, s.night, s.warmth, s.hands, s.discards, s.moves, s.best, s.peak, s.total, s.wins].every(nat) ||
    typeof s.wildfire !== 'boolean' ||
    !nat(s.wildWins) ||
    s.wildWins > s.wins ||
    ![s.charge, s.sparks, s.rerolls].every(nat) ||
    s.charge > 3 ||
    !Array.isArray(s.gilded) ||
    s.gilded.length !== finds.length ||
    !s.gilded.every((n) => nat(n) && n <= 3) ||
    !Array.isArray(s.history) ||
    s.history.length !== patterns.length ||
    !s.history.every(nat) ||
    !(s.lastPattern === -1 || (nat(s.lastPattern) && s.lastPattern < patterns.length)) ||
    s.night < 1 ||
    s.night > 8 ||
    !s.run ||
    s.discards > 3 ||
    typeof s.sound !== 'boolean' ||
    typeof s.sorted !== 'boolean'
  )
    return false;
  if (
    !Array.isArray(s.hand) ||
    !Array.isArray(s.pile) ||
    s.hand.length !== 8 ||
    s.pile.length > 28 ||
    !Array.isArray(s.charms) ||
    s.charms.length !== s.night - 1 + Number(s.wildfire) ||
    !s.charms.every((c) => nat(c) && c < charms.length)
  )
    return false;
  const collection = (a: number[], max: number) =>
    Array.isArray(a) && a.length <= max && a.every((i) => nat(i) && i < max) && new Set(a).size === a.length;
  if (!collection(s.journal, charms.length) || !collection(s.patternsFound, patterns.length)) return false;
  const cards = [...s.hand, ...s.pile];
  return cards.every((n) => deck.includes(n)) && new Set(cards).size === cards.length && s.hands <= handLimit(s);
}

const game: GameLogic<number, Camp> = {
  ...meta,
  genVersion: 3,
  generate: (seed) => seed,
  initialState: (seed) => start(seed),
  validate: valid,
  migrate(seed, value, version) {
    if ((version !== 1 && version !== 2) || !value || typeof value !== 'object') return null;
    const upgraded = { ...value, ...embers(), sorted: version === 1 ? false : (value as Camp).sorted } as Camp;
    if (!Array.isArray(upgraded.charms) || !Number.isInteger(upgraded.hands) || !Number.isInteger(upgraded.warmth))
      return null;
    // Keep earned intermissions and victories when upgrading an existing camp.
    const oldGoal = [250, 450, 700, 1000, 1350, 1750, 2250, 3000][upgraded.night - 1]!;
    if (upgraded.warmth >= oldGoal) upgraded.warmth = Math.max(upgraded.warmth, goal(upgraded));
    upgraded.hands = Math.min(handLimit(upgraded), upgraded.hands);
    upgraded.sparks = (upgraded.night - 1) * 2 + (phase(upgraded) === 'choose' ? rewardSparks(upgraded) : 0);
    return valid(seed, upgraded) ? upgraded : null;
  },
  isComplete: () => false,
  score: (_, s) => ({ solved: phase(s) === 'won', moves: s.moves, hints: 0 }),
  summary: (_, s) =>
    (s.wildfire ? 'Wildfire · ' : '') +
    (phase(s) === 'won' ? '8 nights cleared' : phase(s) === 'lost' ? 'Camp ended' : 'Night ' + s.night + '/8'),
  share: (_, s) => 'Kindlewood ? Night ' + s.night + '/8 ? ' + s.total + ' warmth',
};
export default game;
