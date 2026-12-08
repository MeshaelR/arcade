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

async function reqFull<T>(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<{ body: T; headers: Headers }> {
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
    return { body: (await res.json()) as T, headers: res.headers };
  } catch {
    throw new ApiError(0, 'bad response'); // a 200 that is not JSON (a captive portal, a proxy's error page) is retryable
  }
}
const req = async <T>(path: string, init: RequestInit = {}, timeoutMs = 8000): Promise<T> => (await reqFull<T>(path, init, timeoutMs)).body;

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
  renamePlayer: (id: string, name: string) => req<{ id: string; name: string }>(`/api/players/${encodeURIComponent(id)}`, json('PATCH', { name })),
  removePlayer: (id: string) => req<{ ok: true }>(`/api/players/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  board: (date: string) => req<BoardData>(`/api/board?date=${encodeURIComponent(date)}`),
  /**
   * All rows changed since `since`, walking the server's 200-row pages by receivedAt. `latest` is the newest
   * receivedAt the server holds for this player ('' when none; undefined from a server that does not say).
   */
  pull: async (player: string, since?: string): Promise<{ rows: ProgressRow[]; latest: string | undefined }> => {
    const rows: ProgressRow[] = [];
    let latest: string | undefined;
    let cursor = since;
    for (let i = 0; i < 100; i++) {
      const { body: page, headers } = await reqFull<ProgressRow[]>(
        `/api/progress?player=${encodeURIComponent(player)}${cursor ? `&since=${encodeURIComponent(cursor)}` : ''}`,
        {},
        15000,
      );
      if (i === 0) latest = headers.get('x-arcade-latest') ?? undefined;
      rows.push(...page);
      const last = page[page.length - 1]?.receivedAt;
      if (page.length < PAGE || !last || last === cursor) break;
      cursor = last;
    }
    return { rows, latest };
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
/**
 * This server, and no one in front of it, refusing this exact payload for good: a 400 or 413 that names its
 * reason. A 401/403/404 from a proxy (a route missing mid-deploy, an allow-list, forward-auth), a plain-text or HTML
 * body, a timeout or a 5xx is the NETWORK being unhappy, and the payload is retried later.
 */
export const isPermanentRejection = (e: unknown): boolean =>
  e instanceof ApiError && ((e.status === 400 && e.code === 'invalid') || (e.status === 413 && e.code === 'too_large'));
/** The profile was deleted on the server on purpose; this device must not bring it back. */
export const isRemovedPlayer = (e: unknown): boolean => e instanceof ApiError && e.status === 410 && e.code === 'removed';
