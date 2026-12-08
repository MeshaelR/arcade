export interface Profile {
  id: string;
  name: string;
}
const KEY = 'arcade.profile';
const LIST = 'arcade.profiles';

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage blocked */
  }
}

/** The chosen profile lives in localStorage so the app works offline after the first choice. */
export const profile: { current: Profile | null; list: Profile[] } = $state({
  current: read<Profile | null>(KEY, null),
  list: read<Profile[]>(LIST, []),
});

export function chooseProfile(p: Profile): void {
  profile.current = { id: p.id, name: p.name };
  write(KEY, profile.current);
}

export function cacheProfiles(list: Profile[]): void {
  profile.list = list;
  write(LIST, list);
  // someone renamed this profile on another device
  const me = list.find((p) => p.id === profile.current?.id);
  if (me && profile.current && me.name !== profile.current.name) chooseProfile(me);
}

/** The server removed this profile: drop it from this device's memory (the IndexedDB leftovers are harmless). */
export function forgetProfile(id: string): void {
  profile.list = profile.list.filter((p) => p.id !== id);
  write(LIST, profile.list);
  if (profile.current?.id === id) {
    profile.current = null;
    try {
      localStorage.removeItem(KEY);
    } catch {
      /* storage blocked */
    }
  }
}
