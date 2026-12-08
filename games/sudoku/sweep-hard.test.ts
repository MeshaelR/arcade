import { it } from 'vitest';
import { sweep } from './sweep';

it('1,000 seeds of hard: valid, unique, symmetric, graded hard', () => {
  sweep('hard');
}, 300_000);
