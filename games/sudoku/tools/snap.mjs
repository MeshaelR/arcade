// Prints the pinned-snapshot literals for sudoku.test.ts. Run: bun games/sudoku/tools/snap.mjs
import { buildPuzzle } from '../generate.ts';
for (const [seed, v] of [[1, 'easy'], [20241, 'medium'], [987654, 'hard'], [31337, 'expert']]) {
  const p = buildPuzzle(seed, v);
  console.log(`[${seed}, '${v}', '${p.givens}', '${p.solution}'],`);
}
