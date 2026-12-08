import { torontoDay } from './torontoDate';

/** The Toronto day the UI shows as "today". Reactive: refreshToday() moves it when midnight passes while the app stays open. */
export const today = $state({ day: torontoDay() });

/** Returns true when the day changed. */
export function refreshToday(): boolean {
  const d = torontoDay();
  if (d === today.day) return false;
  today.day = d;
  return true;
}
