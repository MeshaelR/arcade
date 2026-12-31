import { expect, it } from 'vitest';
import game, { start, play, phase, goal, offers, choose, evaluate, gild, reroll, handLimit } from './index';
import { move, pickCharm } from './testStrategy';

it('scores the strongest matching pattern and includes every selected number', () => {
  const s = start(0);
  for (const [cards, pattern] of [
    [[0], 0],
    [[0, 9], 1],
    [[0, 9, 1, 10], 2],
    [[0, 9, 18], 3],
    [[0, 10, 20, 30], 4],
    [[0, 2, 5, 7], 5],
    [[0, 10, 20, 30, 4], 6],
    [[0, 2, 4, 6, 8], 7],
    [[0, 9, 18, 1, 10], 8],
    [[0, 9, 18, 27, 4], 9],
    [[0, 1, 2, 3, 4], 10],
  ] as const)
    expect(evaluate(s, [...cards]).pattern).toBe(pattern);
  expect(evaluate(s, s.hand.slice(0, 5)).points).toBe(150);
  expect(evaluate({ ...s, charms: [0, 0, 8, 8] }, [0, 9, 3]).points).toBe((6 + 12 + 16) * 2 * 4);
});

it('rejects stale and illegal input, refills from used cards, and preserves eight unique cards', () => {
  const s = start(1);
  expect(play(s, [])).toBe(s);
  expect(play(s, s.hand.slice(0, 6))).toBe(s);
  expect(play(s, [s.pile[0]!])).toBe(s);
  expect(play(s, [s.hand[0]!, s.hand[0]!])).toBe(s);
  expect(game.validate!(1, { ...s, hand: s.hand.map(() => 0) })).toBe(false);
  let current = s;
  for (let i = 0; i < 3; i++) current = play(current, current.hand.slice(0, 5), true);
  expect(current.hands).toBe(4);
  expect(play(current, current.hand.slice(0, 1), true)).toBe(current);
  for (let i = 0; i < 3; i++) {
    current = play({ ...current, warmth: 0 }, current.hand.slice(0, 5));
    expect(game.validate!(1, current)).toBe(true);
  }
  expect(current.pile.length).toBeGreaterThan(10);
  expect(s).toEqual(start(1));
});

it('upgrades old deals without losing progress and keeps sorting across runs', () => {
  const first = start(0);
  const played = play({ ...first, sound: false }, first.hand.slice(0, 5));
  const { sorted, history, ...previous } = played;
  expect(sorted).toBe(false);
  expect(history[6]).toBe(1);
  const restored = { ...played, history: first.history, lastPattern: -1 };
  expect(game.migrate!(0, previous, 1)).toEqual(restored);
  expect(game.migrate!(0, { ...previous, sorted: true }, 2)).toEqual({ ...restored, sorted: true });
  const oldReward = game.migrate!(0, { ...previous, night: 2, sorted: true, charms: [8], warmth: 450 }, 2)!;
  expect(phase(oldReward)).toBe('choose');
  expect(oldReward.warmth).toBe(goal(oldReward));
  expect(game.migrate!(0, { ...previous, hand: [] }, 1)).toBeNull();
  expect(game.migrate!(0, previous, 0)).toBeNull();
  expect(start(0, { ...played, sorted: true })).toMatchObject({ sorted: true, sound: false, best: 150 });
});

it('ends a failed run and retains discoveries on restart', () => {
  let s = start(2);
  for (let i = 0; i < 4; i++) s = play(s, s.hand.slice(0, 1));
  expect(phase(s)).toBe('lost');
  expect(play(s, s.hand.slice(0, 1))).toBe(s);
  expect(start(2, s)).toMatchObject({ run: 2, best: s.best, patternsFound: [0], hands: 4, warmth: 0 });
});

it('banks a pair, spends Blaze only on play, and pays once for spare hands', () => {
  const first = start(0),
    pair = [8, 35],
    trail = first.hand.slice(0, 5);
  const ready = play(first, pair, false, true);
  expect(ready).toMatchObject({ warmth: 72, hands: 3, charge: 3 });
  expect(play(ready, [10], true, true)).toMatchObject({ hands: 3, charge: 3 });
  expect(play(ready, trail)).toMatchObject({ warmth: 222, charge: 3 });
  const shop = play(ready, trail, false, true);
  expect(shop).toMatchObject({ warmth: 372, hands: 2, charge: 0, sparks: 4 });
  expect(play(shop, [shop.hand[0]!])).toBe(shop);
  expect(gild(first, 0)).toBe(first);
  expect(gild(shop, 9)).toBe(shop);
  const next = gild(shop, 8);
  expect(next.sparks).toBe(1);
  expect(gild(next, 8)).toBe(next);
  expect(reroll(next)).toBe(next);
  expect(evaluate(next, pair).points).toBe(108);
  expect(evaluate({ ...next, charms: [13] }, pair).points).toBe(432);
  const roll = reroll(shop);
  expect(roll.sparks).toBe(2);
  expect(offers(roll).every((id) => !offers(shop).includes(id))).toBe(true);
  expect(choose(roll, offers(shop)[0]!)).toBe(roll);
  expect(choose(next, offers(next)[0]!).gilded[8]).toBe(1);
  expect(start(0, next).gilded[8]).toBe(0);
  expect(gild({ ...shop, gilded: shop.gilded.map(() => 3) }, 0).sparks).toBe(4);
  expect(game.validate!(0, { ...shop, charge: 4 })).toBe(false);
});
it('changes the rules for Gale, Frost and Eclipse', () => {
  const s = start(0),
    cards = s.hand.slice(0, 5);
  const gale = { ...s, night: 3 };
  expect(play(gale, cards)).toBe(gale);
  expect(play(gale, cards, true).discards).toBe(2);
  const frost = play({ ...s, night: 6 }, [8, 35]);
  expect(evaluate(frost, [1, 10]).points).toBe(22);
  expect(evaluate(frost, cards).points).toBe(150);
  expect(play(frost, [10], true).lastPattern).toBe(1);
  const eclipse = { ...s, night: 8, charge: 3 };
  expect(handLimit(eclipse)).toBe(3);
  expect(play(eclipse, cards, false, true).warmth).toBe(450);
});
it('stacks matching builds and counts earlier patterns across nights', () => {
  const s = start(1);
  const pair = [8, 35];
  expect(evaluate({ ...s, charms: [17, 17] }, pair).points).toBe(288);
  expect(evaluate({ ...s, charms: [15, 16], hands: 1 }, s.hand.slice(0, 5)).points).toBe(900);
  const ready = play({ ...s, charms: [14, 14] }, pair, true);
  expect(ready.charge).toBe(2);
  const grow = play({ ...s, charms: [12] }, pair);
  expect(evaluate(grow, pair).points).toBe(108);
  expect(evaluate({ ...grow, history: grow.history.map(() => 20) }, pair).points).toBe(288);
});
it('plays all eight nights from saved states and records the win once', () => {
  let s = start(0);
  for (let i = 0; i < 80 && phase(s) !== 'won'; i++) {
    const back = JSON.parse(JSON.stringify(s));
    expect(game.validate!(0, back)).toBe(true);
    if (phase(s) === 'choose') {
      expect(offers(back)).toEqual(offers(s));
      expect(new Set(offers(s)).size).toBe(3);
      while (s.sparks >= 3) s = gild(s, s.gilded.lastIndexOf(Math.min(...s.gilded)));
      s = choose(s, pickCharm(s));
    } else {
      expect(phase(s)).toBe('play');
      const { picks, discard, ignite } = move(s);
      s = play(back, picks, discard, ignite);
    }
  }
  expect(phase(s)).toBe('won');
  expect(s.wins).toBe(1);
  expect(play(s, s.hand.slice(0, 1))).toBe(s);
  expect(start(0, s)).toMatchObject({ wins: 1, journal: s.journal, charms: [], run: 2 });
});

it('wildfire allows one discovered charm, higher goals and separate wins', () => {
  const prior = { ...start(7), journal: [10, 17], wins: 1 };
  expect(start(7, prior, 8).wildfire).toBe(false);
  const wild = start(7, prior, 10);
  expect(game.validate!(7, wild)).toBe(true);
  expect(wild.hands).toBe(5);
  expect(goal(wild)).toBe(400);
  const late = { ...wild, night: 8, charms: Array(8).fill(10), hands: 1, warmth: goal(wild, 8) - 1 };
  const won = play(late, late.hand.slice(0, 1));
  expect(phase(won)).toBe('won');
  expect(won).toMatchObject({ wildWins: 1, wins: 2 });
  expect(start(7, won)).toMatchObject({ wildfire: false, wildWins: 1, wins: 2, charms: [] });
});
