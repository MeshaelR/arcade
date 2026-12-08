import { api } from './api';
import { torontoDay } from './torontoDate';
import type { BoardData } from './types';

const CACHE = 'arcade.board.v1';

function readCache(): BoardData | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE) ?? 'null') as BoardData | null;
  } catch {
    return null;
  }
}

/** Household board. Cached in localStorage so Home still shows it offline. */
export const board: { data: BoardData | null; loading: boolean; offline: boolean } = $state({ data: readCache(), loading: false, offline: false });

export async function loadBoard(): Promise<void> {
  board.loading = true;
  try {
    const data = await api.board(torontoDay());
    board.data = data;
    board.offline = false;
    try {
      localStorage.setItem(CACHE, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  } catch {
    board.offline = true;
  } finally {
    board.loading = false;
  }
}
