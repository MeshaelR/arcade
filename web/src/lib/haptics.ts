import type { HapticKind } from '../../../games/core/types';
import { settings } from './settings.svelte';

const PATTERNS: Record<HapticKind, number | number[]> = {
  tap: 8,
  ok: 14,
  err: [20, 40, 20],
  win: [30, 50, 30, 50, 80],
};

/** navigator.vibrate where it exists (not iOS); silent everywhere else. */
export function haptic(kind: HapticKind = 'tap'): void {
  if (!settings.haptics) return;
  try {
    navigator.vibrate?.(PATTERNS[kind]);
  } catch {
    /* ignore */
  }
}
