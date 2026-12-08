import { parseSeed } from './seed';

export type Route =
  | { name: 'home' }
  | { name: 'play'; game: string; seed: number | null; variant: string | null }
  | { name: 'profiles' }
  | { name: 'about' }
  | { name: 'kit' }
  | { name: 'notfound' };

/** Pure: URL -> route. `?seed=48213&v=hard` selects a random puzzle; no seed means the daily. */
export function parseLocation(pathname: string, search: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
  if (path === '/') return { name: 'home' };
  if (path === '/profiles') return { name: 'profiles' };
  if (path === '/about') return { name: 'about' };
  if (path === '/kit') return { name: 'kit' }; // unlinked component gallery for game authors
  const m = /^\/play\/([a-z]+)$/.exec(path);
  if (m) {
    const q = new URLSearchParams(search);
    const v = q.get('v');
    return { name: 'play', game: m[1]!, seed: parseSeed(q.get('seed')), variant: v && /^[a-z0-9-]{1,24}$/.test(v) ? v : null };
  }
  return { name: 'notfound' };
}

export function playHref(game: string, opts: { seed?: number; variant?: string } = {}): string {
  if (opts.seed === undefined) return `/play/${game}`;
  const q = new URLSearchParams({ seed: String(opts.seed) });
  if (opts.variant) q.set('v', opts.variant);
  return `/play/${game}?${q.toString()}`;
}
