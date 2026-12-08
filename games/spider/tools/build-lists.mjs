// Builds games/spider/winnable.json: deal seeds the solver (games/spider/solver.ts) can win, per variant.
//
//   bun games/spider/tools/build-lists.mjs [--s1 1500] [--s2 1500] [--s4 1500] [--workers 12]
//
// Deal seeds are tried in order 1, 2, 3, ... and kept when the solver wins them at some effort tier
// (the tier is stored, so tests can replay the win cheaply). The result depends only on the solver and
// the deal code, so rerunning it gives the same file. Any change to the solver, the evaluation, the deal
// layout or the list file means a new genVersion for the game.
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { writeFileSync } from 'node:fs';
import { dealFor } from '../deal.ts';
import { solveDeal } from '../solver.ts';

const MAX_TIER = { s1: 1, s2: 2, s4: 2 };
const SUITS = { s1: 1, s2: 2, s4: 4 };

if (!isMainThread) {
  parentPort.on('message', ({ variant, seed }) => {
    const d = dealFor(seed, SUITS[variant]);
    const r = solveDeal(d.cols, d.stock, MAX_TIER[variant]);
    parentPort.postMessage({ variant, seed, tier: r ? r.tier : -1 });
  });
} else {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? Number(args[i + 1]) : dflt;
  };
  const target = { s1: opt('s1', 1500), s2: opt('s2', 1500), s4: opt('s4', 1500) };
  const nWorkers = opt('workers', 12);
  const out = {};
  const t0 = Date.now();
  for (const variant of ['s1', 's2', 's4']) {
    const results = new Map(); // seed -> tier
    let next = 1;
    let prefix = 0; // every seed <= prefix has a result
    let wins = 0;
    let stopAt = Infinity;
    await new Promise((resolve) => {
      let inFlight = 0;
      const workers = [];
      const dispatch = (w) => {
        if (next > stopAt) return;
        inFlight++;
        w.postMessage({ variant, seed: next++ });
      };
      for (let i = 0; i < nWorkers; i++) {
        const w = new Worker(new URL(import.meta.url), { workerData: {} });
        workers.push(w);
        w.on('message', (m) => {
          inFlight--;
          results.set(m.seed, m.tier);
          while (results.has(prefix + 1)) {
            prefix++;
            if (results.get(prefix) >= 0 && ++wins === target[variant] && stopAt === Infinity) stopAt = prefix;
          }
          if (next <= stopAt) dispatch(w);
          else if (inFlight === 0) {
            for (const x of workers) x.terminate();
            resolve();
          }
          if (prefix % 100 === 0 && m.seed === prefix) console.log(variant, 'seeds', prefix, 'wins', wins, ((Date.now() - t0) / 1000).toFixed(0) + 's');
        });
        dispatch(w);
      }
    });
    const seeds = [];
    let tiers = '';
    for (let s = 1; s <= stopAt; s++) {
      const t = results.get(s);
      if (t >= 0) {
        seeds.push(s);
        tiers += t;
      }
    }
    out[variant] = { seeds, tiers };
    const hist = [...tiers].reduce((h, c) => ((h[c] = (h[c] || 0) + 1), h), {});
    console.log(variant, 'tried', stopAt, 'won', seeds.length, 'by tier', JSON.stringify(hist));
  }
  writeFileSync(new URL('../winnable.json', import.meta.url), JSON.stringify(out) + '\n');
  console.log('written, total', ((Date.now() - t0) / 1000).toFixed(0) + 's');
}
