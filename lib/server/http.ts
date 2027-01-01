// What every API route has in common, so that a route file only says what is special about it.
import type { z } from 'zod';
import { waitFor } from './rateLimit.ts';
import { cookieFor, identify, type Visitor } from './user.ts';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number;

  constructor(status: number, code: string, retryAfter = 0) {
    super(code);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

/** On Vercel this header is set by the platform and cannot be forged. */
export const addressOf = (request: Request): string =>
  request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';

/** Reads the body but gives up as soon as it grows beyond `limit` bytes, whatever Content-Length claims. */
export async function readBody(request: Request, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get('content-length')) > limit) throw new HttpError(413, 'too_large');
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
    size += next.value.byteLength;
    if (size > limit) {
      await reader?.cancel();
      throw new HttpError(413, 'too_large');
    }
    chunks.push(next.value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    body.set(c, at);
    at += c.byteLength;
  }
  return body;
}

const JSON_LIMIT = 1_000_000; // room for a full change set with notes

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const bytes = await readBody(request, JSON_LIMIT);
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new HttpError(400, 'invalid_request');
  return parsed.data;
}

interface Options {
  /** Requests per minute from one address. */
  perMinute: number;
}

/** Wraps a handler: identifies the visitor, applies the limits and turns every failure into a small JSON answer. */
export function route({ perMinute }: Options, handle: (request: Request, visitor: Visitor) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    try {
      // The cookie is SameSite=Lax already; this also stops other sites from posting without it.
      if (request.method !== 'GET' && request.headers.get('sec-fetch-site') === 'cross-site') throw new HttpError(403, 'cross_site');
      const wait = waitFor(`${request.method} ${new URL(request.url).pathname} ${addressOf(request)}`, perMinute, 60_000);
      if (wait) throw new HttpError(429, 'rate_limited', wait);

      const visitor = identify(request);
      const response = await handle(request, visitor);
      if (visitor.isNew && !response.headers.has('set-cookie')) response.headers.append('set-cookie', cookieFor(visitor.id, request));
      return response;
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.code }, err.status, err.retryAfter ? { 'retry-after': String(err.retryAfter) } : {});
      console.error(`[api] ${request.method} ${new URL(request.url).pathname} failed:`, err);
      return json({ error: 'server_error' }, 500);
    }
  };
}
