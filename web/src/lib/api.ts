import type { BoardData, ProgressRow, ResultOut } from './types';

export class ApiError extends Error {
  constructor(
    readonly status: number, // 0 = network failure / offline / timeout
    message: string,
  ) {
    super(message);
  }
}

async function req<T>(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, signal: init.keepalive ? undefined : AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new ApiError(0, e instanceof Error ? e.message : 'network error');
  }
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = ((await res.json()) as { error?: string }).error ?? msg;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, msg);
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(0, 'bad response');
  }
}

const json = (method: string, body: unknown, extra: RequestInit = {}): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
  ...extra,
});

export const api = {
  players: () => req<{ id: string; name: string }[]>('/api/players'),
  createPlayer: (name: string) => req<{ id: string; name: string }>('/api/players', json('POST', { name })),
  board: (date: string) => req<BoardData>(`/api/board?date=${encodeURIComponent(date)}`),
  pull: (player: string, since?: string) =>
    req<ProgressRow[]>(`/api/progress?player=${encodeURIComponent(player)}${since ? `&since=${encodeURIComponent(since)}` : ''}`, {}, 15000),
  put: (player: string, key: string, payload: unknown, updatedAt: string) =>
    req<ProgressRow>(`/api/progress/${encodeURIComponent(key)}`, json('PUT', { player, payload, updatedAt })),
  /** Fire-and-forget for pagehide. Keepalive bodies are capped at 64 KB by browsers. */
  putKeepalive: (player: string, key: string, payload: unknown, updatedAt: string): boolean => {
    const body = JSON.stringify({ player, payload, updatedAt });
    if (body.length > 60_000) return false;
    void fetch(`/api/progress/${encodeURIComponent(key)}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => undefined);
    return true;
  },
  results: (items: ResultOut[]) => req<{ accepted: string[] }>('/api/results', json('POST', items), 15000),
};
