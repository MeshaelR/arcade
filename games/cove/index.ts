import type { GameLogic } from '../core/types';
import { meta } from './meta';

export const size = 21;
export const tile = (x: number, z: number) => x + z * size;
export const X = (i: number) => i % size;
export const Z = (i: number) => Math.floor(i / size);
export const gate = tile(10, 20);
export const dayLength = 120;
export const clamp = (n: number, max: number, min = 0) => Math.max(min, Math.min(max, n));
export const money = (n: number) => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US');
export const colors = ['#ef3051', '#147aec', '#993ddb', '#ff8d09', '#089980'];

// Width, depth and ticket value are also used by the construction preview.
function item(name: string, cost: number, w = 1, d = 1, fare = 0, thrill = 0, upkeep = 0) {
  return { name, cost, w, d, fare, thrill, upkeep };
}
export const catalog = {
  coaster: item('Coaster', 1650, 7, 5, 9, 6, 84),
  wheel: item('Sky wheel', 1050, 3, 3, 5, 2, 45),
  tower: item('Freefall', 900, 1, 1, 6, 9, 40),
  swing: item('Star swings', 920, 3, 3, 5, 5, 40),
  carousel: item('Carousel', 750, 3, 3, 4, 2, 32),
  cups: item('Tea cups', 620, 3, 3, 4, 4, 30),
  burger: item('Burger bar', 320, 1, 1, 5, 0, 20),
  ice: item('Ice cream', 240, 1, 1, 3, 0, 14),
  balloon: item('Balloons', 185, 1, 1, 3, 0, 10),
  grove: item('Pines', 45),
  flowers: item('Flowers', 30),
  fountain: item('Fountain', 150),
  lamp: item('Lantern', 25),
  path: item('Path', 10),
};
export type Kind = keyof typeof catalog;
export type Node = [number, number, number]; // x, z, elevation in metres
export const designs: Record<string, Node[]> = {
  Riptide: [
    [3, 4, 3],
    [1, 4, 4],
    [0, 3, 9],
    [0, 1, 19],
    [1, 0, 22],
    [3, 0, 5],
    [5, 0, 14],
    [6, 1, 12],
    [6, 3, 4],
    [5, 4, 6],
  ],
  Lagoon: [
    [3, 4, 3],
    [1, 4, 3],
    [0, 3, 5],
    [0, 1, 9],
    [1, 0, 10],
    [2, 1, 7],
    [3, 2, 4],
    [4, 1, 7],
    [5, 0, 9],
    [6, 1, 6],
    [6, 3, 4],
    [5, 4, 3],
  ],
  Wildfire: [
    [3, 4, 3],
    [1, 4, 3],
    [0, 3, 7],
    [1, 2, 19],
    [0, 1, 27],
    [1, 0, 25],
    [3, 0, 4],
    [5, 0, 21],
    [6, 1, 20],
    [5, 2, 7],
    [6, 3, 12],
    [5, 4, 4],
  ],
};
function cross(a: Node, b: Node, c: Node) {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}
function touches(a: Node, b: Node, c: Node, d: Node) {
  return (
    [0, 1].every(
      (i) => Math.max(a[i]!, b[i]!) >= Math.min(c[i]!, d[i]!) && Math.max(c[i]!, d[i]!) >= Math.min(a[i]!, b[i]!),
    ) &&
    cross(a, b, c) * cross(a, b, d) <= 0 &&
    cross(c, d, a) * cross(c, d, b) <= 0
  );
}
export function trackError(nodes: Node[]) {
  const n = nodes.length;
  if (n < 5) return 'Add at least five points.';
  if (new Set(nodes.map(([x, z]) => x + z * 7)).size !== n) return 'Each point needs its own tile.';
  for (let i = 0; i < n; i++) {
    const a = nodes[i]!,
      b = nodes[(i + 1) % n]!,
      c = nodes[(i + 2) % n]!;
    if ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0)
      return 'Widen the turn at point ' + (((i + 1) % n) + 1) + '.';
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (touches(a, b, nodes[j]!, nodes[(j + 1) % n]!)) return 'Avoid crossing the track.';
    }
  }
  return '';
}
export function stats(nodes: Node[], roll = false) {
  let length = 0,
    drop = 0,
    steep = 0;
  for (const [i, [x, z, y]] of nodes.entries()) {
    const [u, v, h] = nodes[(i + 1) % nodes.length]!;
    const span = Math.hypot(x - u, z - v) * 8;
    length += Math.hypot(span, y - h);
    drop = Math.max(drop, y - h);
    steep = Math.max(steep, (y - h) / span);
  }
  const height = Math.max(...nodes.map((p) => p[2]));
  const thrill = clamp(Math.round(1 + height / 8 + drop / 6 + steep + (roll ? 2 : 0)), 10, 1);
  return {
    length: Math.round(length),
    height,
    drop,
    thrill,
    cost: Math.round(110 + length / 2 + height * 1.6) * 10 + (roll ? 240 : 0),
  };
}
export interface Lot {
  id: number;
  k: Kind;
  at: number;
  turn: number;
  price: number;
  open: boolean;
  wear: number;
  served: number;
  earned: number;
  name: string;
  color: number;
  track: Node[];
  roll?: boolean;
}
export interface Guest {
  id: number;
  at: number;
  from: number;
  target: number;
  last: number;
  wait: number;
  age: number;
  mood: number;
  hunger: number;
  spent: number;
  thought: string;
  gift: boolean;
}
export interface Park {
  lots: Lot[];
  paths: number[];
  guests: Guest[];
  cash: number;
  tick: number;
  serial: number;
  visits: number;
  income: number;
  expenses: number;
  profit: number;
  entry: number;
  crew: number;
  goal: number;
  creative: boolean;
  built: number;
}
export function make(k: Kind, at: number, id = 0): Lot {
  return {
    id,
    k,
    at,
    turn: 0,
    price: catalog[k].fare,
    open: true,
    wear: 0,
    served: 0,
    earned: 0,
    name: k === 'coaster' ? 'Riptide' : catalog[k].name,
    color: 0,
    track: k === 'coaster' ? designs.Riptide! : [],
  };
}
export function cost(l: Lot) {
  return l.k === 'coaster' ? stats(l.track, l.roll).cost : catalog[l.k].cost;
}
export function footprint(l: Lot) {
  const c = catalog[l.k],
    w = l.turn % 2 ? c.d : c.w,
    d = l.turn % 2 ? c.w : c.d;
  const cells: number[] = [];
  if (X(l.at) < w / 2 - 0.5 || X(l.at) > size - (w + 1) / 2 || Z(l.at) < d / 2 - 0.5 || Z(l.at) > size - (d + 1) / 2)
    return cells;
  for (let x = 0; x < w; x++) for (let z = 0; z < d; z++) cells.push(l.at + tile(x - (w - 1) / 2, z - (d - 1) / 2));
  return cells;
}
function adjacent(i: number) {
  return [i + 1, i - 1, i + size, i - size].filter((j) => j >= 0 && j < size * size && Math.abs(X(i) - X(j)) <= 1);
}
export function obstruction(p: Park, l: Lot) {
  const cells = footprint(l);
  if (!cells.length) return 'Stay inside the park';
  if (cells.some((i) => p.paths.includes(i))) return 'Path in the way';
  if (p.lots.some((b) => footprint(b).some((i) => cells.includes(i)))) return 'Space occupied';
  if (l.k !== 'path' && p.lots.length >= 110) return 'Park full';
  if (!p.creative && cost(l) > p.cash) return 'Need ' + money(cost(l) - p.cash) + ' more';
  return '';
}
export function build(p: Park, l: Lot): Park {
  if (obstruction(p, l) || (l.k === 'coaster' && trackError(l.track))) return p;
  const next = { ...p, cash: p.cash - (p.creative ? 0 : cost(l)), built: p.built + 1 };
  if (l.k === 'path') next.paths = [...p.paths, l.at];
  else {
    next.lots = [...p.lots, { ...l, id: p.serial }];
    next.serial++;
  }
  return next;
}
export function remove(p: Park, i: number): Park {
  if (i === gate) return p;
  const l = p.lots.find((b) => footprint(b).includes(i));
  if (!l && !p.paths.includes(i)) return p;
  return {
    ...p,
    paths: p.paths.filter((j) => j !== i),
    lots: p.lots.filter((b) => b !== l),
    cash: p.cash + (p.creative ? 0 : Math.floor((l ? cost(l) : 10) * 0.6)),
  };
}
// Breadth-first distances let every visitor sharing a destination use the same route.
function distances(paths: Set<number>, start: number) {
  const q = [start],
    dist = new Map([[start, 0]]);
  for (const i of q)
    for (const j of adjacent(i))
      if (paths.has(j) && !dist.has(j)) {
        dist.set(j, dist.get(i)! + 1);
        q.push(j);
      }
  return dist;
}
export function network(p: Park) {
  const access = distances(new Set(p.paths), gate);
  function door(l: Lot) {
    const cells = footprint(l);
    const sides = [
      [0, 1],
      [1, 0],
      [0, -1],
      [-1, 0],
    ][l.turn]!;
    const dx = sides[0]!,
      dz = sides[1]!;
    return cells
      .flatMap(adjacent)
      .filter((i) => access.has(i))
      .sort((a, b) => {
        const weight = (i: number) => Math.hypot(X(i) - X(l.at) - dx * 3, Z(i) - Z(l.at) - dz * 3);
        return weight(a) - weight(b);
      })[0];
  }
  const doors = new Map(p.lots.map((l) => [l.id, door(l)]));
  const live = p.lots.filter((l) => catalog[l.k].fare && doors.get(l.id) !== undefined && l.open && l.wear < 100);
  return { access, doors, live };
}
// Route to the nearest connected path without cutting through a ride or another lot.
export function link(p: Park, l: Lot) {
  const blocked = new Set([...p.lots, l].flatMap(footprint)),
    roads = new Set(p.paths);
  const { access } = network(p);
  const queue = footprint(l),
    prev = new Map<number, number>();
  for (const i of queue)
    for (const j of adjacent(i)) {
      if (blocked.has(j) || prev.has(j)) continue;
      if (access.has(j)) {
        const path: number[] = [];
        let k = i;
        while (prev.has(k)) {
          if (!roads.has(k)) path.push(k);
          k = prev.get(k)!;
        }
        return path;
      }
      prev.set(j, i);
      queue.push(j);
    }
  return null;
}
export function rating(p: Park) {
  return p.guests.length ? Math.round(p.guests.reduce((s, g) => s + g.mood, 0) / p.guests.length) : 0;
}
export const upkeep = (p: Park) => p.lots.reduce((n, l) => n + (l.open ? catalog[l.k].upkeep : 0), p.crew * 125);
export function goals(p: Park, live = network(p).live) {
  const rides = live.filter((l) => catalog[l.k].thrill);
  return [
    { label: 'Open a fifth ride', value: rides.length, max: 5, bonus: 600 },
    {
      label: 'Serve hungry guests',
      value: p.lots.reduce((n, l) => n + (['burger', 'ice'].includes(l.k) ? l.served : 0), 0),
      max: 25,
      bonus: 750,
    },
    { label: 'Run two coasters', value: rides.filter((l) => l.k === 'coaster').length, max: 2, bonus: 900 },
    { label: 'Welcome 200 guests', value: p.visits, max: 200, bonus: 1000 },
    { label: 'Make 60 guests happy', value: p.guests.filter((g) => g.mood >= 85).length, max: 60, bonus: 1200 },
    { label: 'Open six different rides', value: new Set(rides.map((l) => l.k)).size, max: 6, bonus: 2500 },
  ];
}
function guest(id: number, at = gate): Guest {
  return {
    id,
    at,
    from: at,
    target: 0,
    last: 0,
    wait: 0,
    age: 0,
    mood: 76,
    hunger: id % 35,
    spent: 0,
    thought: 'Where should I go first?',
    gift: false,
  };
}
export function start(creative = false): Park {
  const paths = new Set([gate]);
  for (let z = 11; z <= 20; z++) paths.add(tile(10, z));
  if (!creative)
    for (let i = 4; i <= 16; i++) {
      paths.add(tile(i, 11));
      paths.add(tile(i, 15));
      if (i >= 11 && i < 15) {
        paths.add(tile(4, i));
        paths.add(tile(16, i));
      }
    }
  const lots: Lot[] = [];
  function add(k: Kind, x: number, z: number) {
    lots.push(make(k, tile(x, z), lots.length + 1));
  }
  if (!creative) {
    add('coaster', 6, 8);
    add('wheel', 13, 9);
    add('carousel', 7, 13);
    add('swing', 13, 13);
    add('burger', 8, 16);
    add('balloon', 12, 16);
    add('fountain', 11, 13);
    for (const x of [9, 11]) {
      add('flowers', x, 16);
      add('lamp', x, 17);
      add('grove', x, 18);
    }
    for (const x of [3, 17]) for (const z of [10, 12, 14, 16]) add(z === 14 ? 'flowers' : 'grove', x, z);
    add('grove', 15, 10);
    add('grove', 11, 9);
    add('lamp', 9, 12);
    add('lamp', 9, 14);
  }
  const guests = Array.from({ length: creative ? 0 : 36 }, (_, i) =>
    guest(i + 1, [...paths][(i * 17 + 2) % paths.size]),
  );
  return {
    lots,
    paths: [...paths],
    guests,
    cash: 5800,
    tick: 0,
    serial: lots.length + 1,
    visits: guests.length,
    income: 0,
    expenses: 0,
    profit: 0,
    entry: 6,
    crew: 0,
    goal: 0,
    creative,
    built: 0,
  };
}
export const preference = (id: number) => ['Gentle', 'Family', 'Thrill'][id % 3]!;
export function step(p: Park): Park {
  const s: Park = { ...p, tick: p.tick + 1, lots: p.lots.map((l) => ({ ...l })), guests: [] };
  const { live, access, doors } = network(s);
  const paths = new Set(access.keys()),
    routes = new Map<number, Map<number, number>>();
  const queues = new Map<number, number>();
  const decor = s.lots.filter((l) => !catalog[l.k].fare && doors.has(l.id) && doors.get(l.id) !== undefined).length;
  const rides = live.filter((l) => catalog[l.k].thrill);
  const capacity = !rides.length
    ? 0
    : clamp(
        Math.floor(
          (rides.length * 10 + Math.min(20, decor) + new Set(rides.map((l) => l.k)).size * 4) *
            (0.5 + rating(p) / 160) *
            clamp(1 - (s.entry - 6) * 0.07, 1.3),
        ),
        100,
      );
  function collect(amount: number) {
    s.income += amount;
    if (!s.creative) s.cash += amount;
  }
  if (s.tick % 2 === 0 && p.guests.length < capacity) {
    const arrival = guest(++s.visits);
    arrival.spent = s.entry;
    collect(s.entry);
    s.guests.push(arrival);
  }
  const fares = new Map(
    live.map((l) => {
      const thrill = l.k === 'coaster' ? stats(l.track, l.roll).thrill : catalog[l.k].thrill;
      return [l.id, { thrill, fair: catalog[l.k].fare + (l.k === 'coaster' ? thrill - 6 : 0) }];
    }),
  );
  for (const visitor of p.guests) {
    const g = { ...visitor };
    g.from = g.at;
    g.age++;
    g.hunger++;
    if (!paths.has(g.at)) {
      g.at = g.from = gate;
      g.target = 0;
      g.mood -= 8;
    }
    if (g.hunger > 75 && s.tick % 4 === 0) {
      g.mood -= 3;
      g.thought = 'I need something to eat.';
    }
    if (g.age > 145 + (g.id % 49) || g.mood < 22 || !live.length) g.target = -1;
    let dest = live.find((l) => l.id === g.target);
    if (!dest && g.target !== -1) {
      g.wait = 0;
      const hungry = g.hunger > 48;
      let best = -Infinity;
      for (const l of live) {
        const { thrill, fair } = fares.get(l.id)!;
        const food = l.k === 'ice' || l.k === 'burger';
        if ((food && !hungry) || (l.k === 'balloon' && g.gift)) continue;
        const appeal =
          (food ? 15 : thrill ? 9 - Math.abs(3 + (g.id % 3) * 3 - thrill) : 3) +
          ((g.id * 137 + s.tick * 53 + l.id * 97) % 109) / 15 -
          (l.id === g.last ? 10 : 0) -
          Math.max(0, l.price - fair) * 2;
        if (appeal > best) {
          best = appeal;
          dest = l;
        }
      }
      g.target = dest?.id ?? -1;
      if (dest && !g.last) g.thought = 'Off to ' + dest.name + '!';
    }
    const end = dest ? doors.get(dest.id)! : gate;
    if (g.at !== end) {
      if (!routes.has(end)) routes.set(end, distances(paths, end));
      const route = routes.get(end)!;
      g.at = adjacent(g.at).find((i) => route.get(i) === route.get(g.at)! - 1) ?? gate;
    } else if (!dest) continue;
    else {
      const { thrill, fair } = fares.get(dest.id)!;
      const batch = queues.get(dest.id) ?? 0;
      if (dest.price > fair + (g.id % 4)) {
        g.mood -= 9;
        g.thought = dest.name + ' costs too much!';
      } else if (thrill > 5 + (g.id % 3) * 3) {
        g.mood -= 4;
        g.thought = dest.name + ' looks too scary!';
      } else if (thrill && ((s.tick + dest.id) % 7 || batch >= 6) && g.wait < 16) {
        g.wait++;
        g.thought = 'In line for ' + dest.name;
        s.guests.push(g);
        continue;
      } else if (g.wait >= 16) {
        g.mood -= 12;
        g.thought = 'That line was too long.';
      } else {
        queues.set(dest.id, batch + 1);
        collect(dest.price);
        dest.earned += dest.price;
        dest.served++;
        g.spent += dest.price;
        if (dest.k === 'balloon') g.gift = true;
        else if (!thrill) g.hunger = 0;
        g.mood += 3 + Math.min(4, Math.floor(decor / 5)) - Math.max(0, dest.price - fair);
        g.thought = thrill
          ? 'I loved ' + dest.name + '!'
          : g.gift && dest.k === 'balloon'
            ? 'Look at my balloon!'
            : 'That hit the spot!';
      }
      g.last = dest.id;
      g.target = 0;
      g.wait = 0;
    }
    g.mood = clamp(g.mood, 100);
    s.guests.push(g);
  }
  if (s.tick % 10 === 0) {
    for (const l of rides)
      l.wear = clamp(l.wear + 1 + (l.served > 0 && (l.k === 'coaster' || (s.tick / 10 + l.id) % 3 === 0) ? 1 : 0), 100);
    for (const l of s.lots
      .filter((l) => l.wear > 0)
      .sort((a, b) => b.wear - a.wear)
      .slice(0, s.crew))
      l.wear = clamp(l.wear - 14, 100);
    const bill = Math.ceil(upkeep(s) / 12);
    s.expenses += bill;
    if (!s.creative) s.cash -= bill;
  }
  if (s.tick % dayLength === 0) {
    s.profit = s.income - s.expenses;
    s.income = s.expenses = 0;
  }
  const goal = goals(s, live)[s.goal];
  if (!s.creative && goal && goal.value >= goal.max) {
    s.cash += goal.bonus;
    s.goal++;
  }
  return s;
}
const int = (n: number) => Number.isSafeInteger(n) && n >= 0;
const cell = (n: number) => int(n) && n < size * size;
export function valid(data: unknown): data is Park {
  const p = data as Park;
  return (
    !!p &&
    [p.tick, p.serial, p.visits, p.entry, p.crew, p.built, p.goal, p.income, p.expenses].every(int) &&
    Number.isSafeInteger(p.cash) &&
    Number.isSafeInteger(p.profit) &&
    typeof p.creative === 'boolean' &&
    Array.isArray(p.paths) &&
    p.paths.includes(gate) &&
    p.paths.every(cell) &&
    p.paths.length <= size * size &&
    Array.isArray(p.lots) &&
    p.lots.length <= 110 &&
    p.lots.every(
      (l) =>
        l &&
        Object.hasOwn(catalog, l.k) &&
        cell(l.at) &&
        [l.id, l.color, l.turn, l.served, l.price, l.wear, l.earned].every(int) &&
        l.color < colors.length &&
        l.turn < 4 &&
        typeof l.name === 'string' &&
        l.name.length <= 20 &&
        (l.roll === undefined || typeof l.roll === 'boolean') &&
        typeof l.open === 'boolean' &&
        footprint(l).length > 0 &&
        Array.isArray(l.track) &&
        (l.k !== 'coaster' ||
          (l.track.length <= 35 &&
            l.track.every(
              (n) =>
                Array.isArray(n) && n.length === 3 && n.every(int) && n[0] <= 6 && n[1] <= 4 && n[2] >= 3 && n[2] <= 30,
            ) &&
            !trackError(l.track))),
    ) &&
    Array.isArray(p.guests) &&
    p.guests.length <= 100 &&
    p.guests.every(
      (g) =>
        g &&
        cell(g.at) &&
        cell(g.from) &&
        [g.id, g.age, g.hunger, g.wait, g.spent, g.last].every(int) &&
        Number.isSafeInteger(g.target) &&
        Number.isSafeInteger(g.mood) &&
        typeof g.thought === 'string' &&
        typeof g.gift === 'boolean',
    )
  );
}
const game: GameLogic<number, Park> = {
  ...meta,
  genVersion: 1,
  generate: () => 0,
  initialState: () => start(),
  validate: (_, s): s is Park => valid(s),
  isComplete: () => false,
  score: (_, p) => ({ moves: p.built, hints: 0, solved: false }),
  summary: (_, p) => p.guests.length + ' guests',
  share: (_, p) => 'Coaster Cove · ' + p.visits + ' visits · ' + rating(p) + '% happy',
};
export default game;
