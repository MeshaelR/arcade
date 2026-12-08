import { expect, it } from 'vitest';
import { checkSample } from './testkit';

it('the solver wins a 100-deal sample of the s4 list, and a finished game stays small', () => {
  expect(checkSample('s4', 100)).toBeLessThan(20_000);
}, 600_000);
