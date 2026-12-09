export interface Settings {
  theme: 'system' | 'light' | 'dark';
  palette: 'default' | 'cb';
  haptics: boolean;
  /** Synthesised card sounds (lib/sound.ts). */
  sound: boolean;
  /** 'four': clubs green and diamonds blue, for telling the suits apart at a glance. */
  deck: 'classic' | 'four';
}
const KEY = 'arcade.settings';
const DEFAULTS: Settings = { theme: 'system', palette: 'default', haptics: true, sound: true, deck: 'classic' };

function load(): Settings {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const settings: Settings = $state(load());

export function applySettings(): void {
  const r = document.documentElement;
  if (settings.theme === 'system') r.removeAttribute('data-theme');
  else r.setAttribute('data-theme', settings.theme);
  // The browser / status bar colour follows the override too (the two tags are keyed on the system scheme).
  const light = document.getElementById('tc-light');
  const dark = document.getElementById('tc-dark');
  light?.setAttribute('content', settings.theme === 'dark' ? '#14201f' : '#f4f1ea');
  dark?.setAttribute('content', settings.theme === 'light' ? '#f4f1ea' : '#14201f');
  if (settings.palette === 'cb') r.setAttribute('data-palette', 'cb');
  else r.removeAttribute('data-palette');
}

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  try {
    localStorage.setItem(KEY, JSON.stringify({ theme: settings.theme, palette: settings.palette, haptics: settings.haptics, sound: settings.sound, deck: settings.deck }));
  } catch {
    /* storage blocked: setting lasts for this session */
  }
  applySettings();
}
