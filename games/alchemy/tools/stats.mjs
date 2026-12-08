// Prints the shape of alchemy.json: depth per element, terminals, double-recipe share.
// Run: node games/alchemy/tools/stats.mjs   (the same rules are enforced by alchemy.test.ts)
import { readFileSync } from 'node:fs';

const d = JSON.parse(readFileSync(new URL('../alchemy.json', import.meta.url), 'utf8'));
const ids = d.elements.map((e) => e[0]);
const depth = new Map(ids.slice(0, 4).map((i) => [i, 0]));
for (let changed = true; changed; ) {
  changed = false;
  for (const [a, b, r] of d.recipes) {
    if (!depth.has(a) || !depth.has(b)) continue;
    const v = Math.max(depth.get(a), depth.get(b)) + 1;
    if (v < (depth.get(r) ?? Infinity)) (depth.set(r, v), (changed = true));
  }
}
const made = new Map();
for (const [, , r] of d.recipes) made.set(r, (made.get(r) ?? 0) + 1);
const used = new Set(d.recipes.flatMap(([a, b]) => [a, b]));
const non = ids.slice(4);
console.log(`${ids.length} elements, ${d.recipes.length} recipes`);
console.log(`max depth ${Math.max(...depth.values())}; unreachable: ${ids.filter((i) => !depth.has(i)).join(', ') || 'none'}`);
console.log(`two or more recipes: ${non.filter((i) => made.get(i) >= 2).length}/${non.length}`);
console.log(`terminals (${ids.filter((i) => !used.has(i)).length}): ${ids.filter((i) => !used.has(i)).join(', ')}`);
