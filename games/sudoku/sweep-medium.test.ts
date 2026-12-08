import { it } from 'vitest';
import { sweep } from './sweep';

it('1,000 seeds of medium: valid, unique, symmetric, graded medium', () => {
  sweep('medium');
}, 300_000);
