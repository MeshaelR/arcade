// @ts-nocheck  (a Bun script: it uses node:fs, which the games tsconfig has no types for)
/**
 * Finds winnable deal seeds. Usage (from the repo root, with Bun):
 *   bun games/klondike/tools/scan.ts scan <draw1|draw3> <from> <to> <out.json> [budget]
 *     -> out.json: [[dealSeed, nodes, planLength], ...] for every seed the solver wins within the node budget
 *   bun games/klondike/tools/scan.ts merge <draw1|draw3> <budget> <part.json>...
 *     -> rewrites this variant's entry in games/klondike/deal-lists.ts (sorted, delta-encoded)
 * Scanning is slow (about a second per seed at the default budget): split the range over several processes.
 * Every listed seed was won by solver.ts with exactly this budget, and the unit tests re-check a sample.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dealFrom } from '../deal';
import { initialKState } from '../rules';
import { solve } from '../solver';
import { SCAN_BUDGET } from '../deals';

const [, , cmd, variant, a, b, c, d] = process.argv;
const draw = variant === 'draw3' ? 3 : 1;
const here = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');

if (cmd === 'scan') {
  const from = Number(a), to = Number(b), budget = Number(d ?? SCAN_BUDGET);
  const wins = [];
  for (let seed = from; seed <= to; seed++) {
    const r = solve(initialKState(dealFrom(seed, draw)), draw, budget);
    if (r.won) wins.push([seed, r.nodes, r.plan.length]);
  }
  writeFileSync(c, JSON.stringify(wins));
  console.log(`${variant} ${from}..${to}: ${wins.length} wins`);
} else if (cmd === 'merge') {
  const budget = Number(a);
  const seeds = [...new Set([b, c, ...process.argv.slice(7)].filter(Boolean).flatMap((f) => JSON.parse(readFileSync(f, 'utf8')).map((w) => w[0])))].sort((x, y) => x - y);
  const { DEAL_LISTS } = await import('../deal-lists');
  const all = { ...DEAL_LISTS };
  all[variant] = { budget, count: seeds.length, deltas: seeds.map((s, i) => (i === 0 ? s : s - seeds[i - 1])) };
  const rows = Object.entries(all).map(([k, v]) => `  ${k}: { budget: ${v.budget}, count: ${v.count}, deltas: [${v.deltas.join(',')}] },`);
  const out = ['// Written by tools/scan.ts (merge). Do not edit by hand.', 'export const DEAL_LISTS: Record<string, { budget: number; count: number; deltas: number[] }> = {', ...rows, '};', ''];
  writeFileSync(here + 'deal-lists.ts', out.join(String.fromCharCode(10)));
  console.log(`${variant}: ${seeds.length} winnable deals, last seed ${seeds[seeds.length - 1]}`);
}
