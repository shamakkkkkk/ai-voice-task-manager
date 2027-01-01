// Counts requests in memory. Each server instance keeps its own count, which is enough to stop one visitor from using up
// the free quota for everybody, and costs neither a database write nor another service.
const windows = new Map<string, { count: number; until: number }>();
const CROWDED = 5000;

/** Seconds to wait before the next try, or 0 when the request may go ahead. */
export function waitFor(key: string, limit: number, windowMs: number, now = Date.now()): number {
  if (windows.size > CROWDED) for (const [k, w] of windows) if (w.until <= now) windows.delete(k);
  let w = windows.get(key);
  if (!w || w.until <= now) windows.set(key, (w = { count: 0, until: now + windowMs }));
  w.count += 1;
  return w.count <= limit ? 0 : Math.ceil((w.until - now) / 1000);
}
