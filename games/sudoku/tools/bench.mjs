// Generation timings and retry statistics. Run: bun games/sudoku/tools/bench.mjs [seeds]
import { generatePuzzle } from '../generate.ts';

const N = Number(process.argv[2] ?? 200);
for (const v of ['easy', 'medium', 'hard', 'expert']) {
  const times = [];
  let retries = 0;
  let fallbacks = 0;
  let givens = 0;
  for (let s = 1; s <= N; s++) {
    const t = performance.now();
    const p = generatePuzzle(s * 7919, v);
    times.push(performance.now() - t);
    retries += p.retries;
    if (p.fallback) fallbacks++;
    givens += p.givens.replace(/0/g, '').length;
  }
  times.sort((a, b) => a - b);
  const q = (f) => times[Math.min(times.length - 1, Math.floor(times.length * f))].toFixed(1);
  console.log(`${v.padEnd(7)} mean ${(times.reduce((a, b) => a + b, 0) / N).toFixed(1)}ms  p50 ${q(0.5)}  p95 ${q(0.95)}  max ${q(1)}  retries/puzzle ${(retries / N).toFixed(2)}  fallbacks ${fallbacks}  givens ${(givens / N).toFixed(1)}`);
}
