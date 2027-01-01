// Who is asking. There is no sign-up: every browser gets a random id in a cookie and with it a private list.
import { randomUUID } from 'node:crypto';

const COOKIE = 'tm_uid';
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
/** Browsers cap cookies at 400 days. The cookie is renewed on every visit, so only people who stay away longer lose it. */
const MAX_AGE = 400 * 24 * 60 * 60;

export interface Visitor {
  id: string;
  isNew: boolean;
}

export function identify(request: Request): Visitor {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [name, value = ''] = part.trim().split('=');
    if (name === COOKIE && UUID.test(value)) return { id: value.toLowerCase(), isNew: false };
  }
  return { id: randomUUID(), isNew: true };
}

/** `Secure` follows the connection: a self-hosted copy on http://192.168.… would otherwise forget everyone at once. */
export function cookieFor(id: string, request: Request, maxAge = MAX_AGE): string {
  const secure = (request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol).startsWith('https');
  return `${COOKIE}=${id}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}
