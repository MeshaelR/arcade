import { describe, expect, it } from 'vitest';
import { parseLocation, playHref } from './router';

describe('router', () => {
  it('parses the fixed routes', () => {
    expect(parseLocation('/', '')).toEqual({ name: 'home' });
    expect(parseLocation('/profiles', '')).toEqual({ name: 'profiles' });
    expect(parseLocation('/about/', '')).toEqual({ name: 'about' });
    expect(parseLocation('/kit', '')).toEqual({ name: 'kit' });
    expect(parseLocation('/nope', '')).toEqual({ name: 'notfound' });
  });
  it('parses daily and random play routes', () => {
    expect(parseLocation('/play/guess', '')).toEqual({ name: 'play', game: 'guess', seed: null, variant: null });
    expect(parseLocation('/play/wordsearch', '?seed=48213&v=hard')).toEqual({ name: 'play', game: 'wordsearch', seed: 48213, variant: 'hard' });
    expect(parseLocation('/play/guess', '?seed=12').seed).toBeNull();
    expect(parseLocation('/play/guess', '?seed=00123').seed).toBeNull();
    expect(parseLocation('/play/guess', '?v=BAD!').variant).toBeNull();
  });
  it('builds hrefs', () => {
    expect(playHref('guess')).toBe('/play/guess');
    expect(playHref('guess', { seed: 12345, variant: 'hard' })).toBe('/play/guess?seed=12345&v=hard');
  });
});
