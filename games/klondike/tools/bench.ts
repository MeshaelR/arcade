// @ts-nocheck
import { dealFrom } from '../deal';
import { initialKState } from '../rules';
import { solve } from '../solver';
const draw = Number(process.argv[2] ?? 1);
const from = Number(process.argv[3] ?? 1);
const count = Number(process.argv[4] ?? 100);
const budget = Number(process.argv[5] ?? 40000);
let won = 0, ex = 0, nodes = 0, t0 = Date.now(), lens = [];
for (let sd = from; sd < from + count; sd++) {
  const r = solve(initialKState(dealFrom(sd, draw)), draw, budget);
  nodes += r.nodes;
  if (r.won) { won++; lens.push(r.plan.length); }
  else if (r.exhausted) ex++;
}
const ms = Date.now() - t0;
console.log(`draw${draw} seeds ${from}..${from+count-1}: won ${won}, exhausted-unwinnable ${ex}, budget-out ${count-won-ex}; nodes ${nodes}; ${ms} ms (${(ms*1000/nodes).toFixed(1)} us/node); median plan ${lens.sort((a,b)=>a-b)[lens.length>>1]}`);
