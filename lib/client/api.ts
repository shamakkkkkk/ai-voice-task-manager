// Requests from the browser to our own server.
import type { ChangeSet, Clock, Locale, Task } from '../types.ts';
import type { LiveSession } from '../live/session.ts';
import type { CommandResult } from '../server/service.ts';

export interface ServerInfo {
  ai: boolean;
  live: boolean;
  persistent: boolean;
}

export class ApiError extends Error {
  readonly status: number; // 0 when the server could not be reached
  readonly code: string;

  constructor(status: number, code: string) {
    super(`${status} ${code}`);
    this.status = status;
    this.code = code;
  }

  /** Sending the same thing again later may work. */
  get temporary(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

async function call<T>(path: string, init: RequestInit = {}, timeoutMs = 15_000): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    throw new ApiError(0, 'offline');
  }
  const body = (await response.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response.ok || !body) throw new ApiError(response.ok ? 502 : response.status, body?.error ?? 'unreadable');
  return body;
}

const post = <T>(path: string, body: unknown, timeoutMs?: number): Promise<T> =>
  call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs);

export interface Context extends Clock {
  timezone: string;
  locale: Locale;
}

export const api = {
  load: () => call<{ tasks: Task[]; server: ServerInfo }>('/api/tasks'),
  sync: async (changes: ChangeSet[]) => (await post<{ tasks: Task[] }>('/api/tasks/sync', { changes })).tasks,
  /** `key` names the phrase, so that the server and a browser that has to carry on without it create the same tasks. */
  command: (text: string, source: 'voice' | 'text', context: Context, key: string) => post<CommandResult>('/api/command', { text, source, key, ...context }, 20_000),
  voice: (audio: Blob, context: Context) =>
    call<CommandResult>(`/api/voice?${new URLSearchParams({ ...context }).toString()}`, { method: 'POST', headers: { 'content-type': audio.type }, body: audio }, 30_000),
  live: (context: Context) => post<LiveSession>('/api/live/session', context, 25_000),
  erase: () => call<{ ok: true }>('/api/me', { method: 'DELETE' }),
};
export type Api = typeof api;
