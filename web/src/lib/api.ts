import type { BoardData, ProgressRow, ResultOut } from './types';

const PAGE = 200; // the server's page size

export class ApiError extends Error {
  constructor(
    readonly status: number, // 0 = network failure / offline / timeout
    message: string,
    /** Machine-readable reason from the server, e.g. 'unknown_player'. */
    readonly code?: string,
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
    let code: string | undefined;
    try {
      const j = (await res.json()) as { error?: string; code?: string };
      msg = j.error ?? msg;
      code = j.code;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, msg, code);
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
  /** `id` re-registers an existing profile (a server that lost its database) under the id the device already holds. */
  createPlayer: (name: string, id?: string) => req<{ id: string; name: string }>('/api/players', json('POST', id ? { name, id } : { name })),
  board: (date: string) => req<BoardData>(`/api/board?date=${encodeURIComponent(date)}`),
  /** All rows changed since `since`, walking the server's 200-row pages by receivedAt. */
  pull: async (player: string, since?: string): Promise<ProgressRow[]> => {
    const out: ProgressRow[] = [];
    let cursor = since;
    for (let i = 0; i < 100; i++) {
      const page = await req<ProgressRow[]>(
        `/api/progress?player=${encodeURIComponent(player)}${cursor ? `&since=${encodeURIComponent(cursor)}` : ''}`,
        {},
        15000,
      );
      out.push(...page);
      const last = page[page.length - 1]?.receivedAt;
      if (page.length < PAGE || !last || last === cursor) break;
      cursor = last;
    }
    return out;
  },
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

export const isUnknownPlayer = (e: unknown): boolean => e instanceof ApiError && e.code === 'unknown_player';
/** A 4xx the server will never accept on retry (bad shape, too large). Not: timeouts, rate limits, unknown player. */
export const isPermanentRejection = (e: unknown): boolean =>
  e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 408 && e.status !== 429 && e.code !== 'unknown_player';
