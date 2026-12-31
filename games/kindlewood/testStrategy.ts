import { type Camp, cardLimit, evaluate, goal, offers } from './index';

// A test player with no knowledge of future draws.
export function pickCharm(s: Camp) {
  return [16, 12, 15, 13, 11, 10, 8, 7, 9, 1, 2, 6, 4, 5, 3, 17, 14, 0].find((id) => offers(s).includes(id))!;
}
export function move(s: Camp, style = 'build') {
  const ignite = style !== 'plain' && s.charge === 3;
  let best = 0,
    cards: number[] = [];
  const remaining = goal(s) - s.warmth;
  for (let mask = 1; mask < 256; mask++) {
    const pick = s.hand.filter((_, i) => mask & (1 << i));
    if (pick.length > cardLimit(s) || pick.length < 2 || (style === 'plain' && pick.length !== cardLimit(s))) continue;
    const score = evaluate(s, pick, ignite);
    const value =
      score.points >= remaining || s.hands === 1 || style !== 'build'
        ? score.points
        : Math.min(remaining - 0.1, score.points + ((score.chargeGain * remaining) / s.hands) * 0.18);
    if (value > best) {
      cards = pick;
      best = value;
    }
  }
  const points = evaluate(s, cards, ignite).points;
  const discard = s.discards > 0 && best * s.hands < remaining * 0.95;
  return {
    picks: discard ? s.hand.filter((id) => !cards.includes(id)).slice(0, 5) : cards,
    discard,
    ignite: ignite && !discard,
    points,
  };
}
