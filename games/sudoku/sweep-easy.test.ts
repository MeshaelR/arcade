import { it } from 'vitest';
import { sweep } from './sweep';

it('1,000 seeds of easy: valid, unique, symmetric, graded easy', () => {
  sweep('easy');
}, 300_000);
