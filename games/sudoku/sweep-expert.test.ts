import { it } from 'vitest';
import { sweep } from './sweep';

it('1,000 seeds of expert: valid, unique, symmetric, graded expert', () => {
  sweep('expert');
}, 300_000);
