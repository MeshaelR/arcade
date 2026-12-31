import { describe, it, expect } from 'vitest';
import {
  start,
  step,
  make,
  build,
  remove,
  valid,
  stats,
  obstruction,
  footprint,
  designs,
  trackError,
  link,
  network,
  tile,
  gate,
  rating,
  dayLength,
  type Park,
} from './index';

function run(p: Park, seconds: number) {
  for (let i = 0; i < seconds; i++) p = step(p);
  return p;
}

describe('Coaster Cove', () => {
  it('checks track geometry, intensity, cost and rejected designs', () => {
    for (const track of Object.values(designs)) expect(trackError(track)).toBe('');
    expect(stats(designs.Wildfire!).thrill).toBeGreaterThan(stats(designs.Lagoon!).thrill);
    expect(stats(designs.Wildfire!).cost).toBeGreaterThan(stats(designs.Lagoon!).cost);
    expect(
      trackError([
        [3, 4, 3],
        [2, 4, 8],
        [0, 0, 11],
        [6, 0, 15],
        [1, 4, 8],
      ]),
    ).toBeTruthy();
    const s = start();
    expect(valid({ ...s, lots: [{ ...s.lots[0], track: [[3, 4, 3]] }] })).toBe(false);
  });
  it('uses connected paths and respects rotation, boundaries, collision and cash', () => {
    const p = start();
    const c = make('coaster', tile(14, 4));
    expect(footprint(c)).toHaveLength(35);
    expect(obstruction(p, c)).toBe('');
    expect(obstruction(p, { ...c, at: gate })).toBeTruthy();
    expect(obstruction(p, { ...c, at: tile(10, 12) })).toBeTruthy();
    expect(obstruction(p, { ...c, at: tile(6, 8) })).toBeTruthy();
    expect(obstruction({ ...p, cash: 0 }, c)).toBeTruthy();
    expect(obstruction(p, { ...c, turn: 1, at: tile(13, 2) })).toBeTruthy();
    const path = link(p, c)!;
    expect(path.length).toBeGreaterThan(0);
    const next = build(p, c);
    expect(network(next).live).toHaveLength(6);
    const connected = path.reduce((park, at) => build(park, make('path', at)), next);
    expect(network(connected).live).toHaveLength(7);
    expect(step(connected).goal).toBe(1);
    expect(connected.cash).toBe(p.cash - stats(c.track).cost - path.length * 10);
    expect(network(remove(connected, path[0]!)).live).toHaveLength(6);
    expect(remove(p, gate)).toBe(p);
    expect(remove(next, c.at).lots).toEqual(p.lots);
  });
  it('simulates ticket income, changing demand, hunger, wear and maintenance without mutating the save', () => {
    const p = start(),
      snapshot = JSON.stringify(p);
    const after = run(p, dayLength);
    expect(after.visits).toBeGreaterThan(p.visits);
    expect(after.profit).toBeGreaterThan(0);
    expect(after.lots[0]!.served).toBeGreaterThan(0);
    expect(after.lots.find((l) => l.k === 'burger')!.served).toBeGreaterThan(0);
    expect(rating(after)).toBeGreaterThan(75);
    expect(run({ ...p, entry: 20 }, dayLength).visits).toBeLessThan(after.visits);
    expect(JSON.stringify(p)).toBe(snapshot);
    expect(valid(JSON.parse(JSON.stringify(after)))).toBe(true);
    const broken = { ...p, lots: p.lots.map((l) => (l.id === 1 ? { ...l, wear: 100 } : l)) };
    expect(network(broken).live).toHaveLength(5);
    expect(network(run({ ...broken, crew: 1 }, 10)).live).toHaveLength(6);
  });
  it('can open a blank park on unlimited funds', () => {
    const p = start(true);
    expect(p.lots).toHaveLength(0);
    const s = run(build(p, make('tower', tile(9, 12))), 60);
    expect(s.cash).toBe(p.cash);
    expect(s.guests.length).toBeGreaterThan(0);
    expect(valid(s)).toBe(true);
  });
});
