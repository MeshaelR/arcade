export interface Settings {
  theme: 'system' | 'light' | 'dark';
  palette: 'default' | 'cb';
  haptics: boolean;
}
const KEY = 'arcade.settings';
const DEFAULTS: Settings = { theme: 'system', palette: 'default', haptics: true };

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
  if (settings.palette === 'cb') r.setAttribute('data-palette', 'cb');
  else r.removeAttribute('data-palette');
}

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch);
  try {
    localStorage.setItem(KEY, JSON.stringify({ theme: settings.theme, palette: settings.palette, haptics: settings.haptics }));
  } catch {
    /* storage blocked: setting lasts for this session */
  }
  applySettings();
}
