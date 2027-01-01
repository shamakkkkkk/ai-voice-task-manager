// Date helpers for wall-clock strings ("YYYY-MM-DD" and "HH:mm").
// All arithmetic runs in UTC, so daylight saving and the server's own time zone cannot shift a day.
import type { Clock, Task } from './types.ts';

const DAY_MS = 86_400_000;

export const pad2 = (n: number): string => String(n).padStart(2, '0');

const partsOf = (iso: string): [number, number, number] => [+iso.slice(0, 4), +iso.slice(5, 7), +iso.slice(8, 10)];

function parseISODate(iso: string): Date {
  const [y, m, d] = partsOf(iso);
  return new Date(Date.UTC(y, m - 1, d));
}

const toISODate = (dt: Date): string =>
  `${String(dt.getUTCFullYear()).padStart(4, '0')}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;

export function isValidDate(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toISODate(parseISODate(s)) === s;
}

export function isValidTime(s: unknown): s is string {
  return typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export const addDays = (iso: string, n: number): string => toISODate(new Date(parseISODate(iso).getTime() + n * DAY_MS));

/** 31 January plus one month is 28 February, not 3 March. */
export function addMonths(iso: string, n: number): string {
  const [y, m, d] = partsOf(iso);
  const lastDay = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return toISODate(new Date(Date.UTC(y, m - 1 + n, Math.min(d, lastDay))));
}

export const endOfMonth = (iso: string): string => {
  const [y, m] = partsOf(iso);
  return toISODate(new Date(Date.UTC(y, m, 0)));
};

/** 0 = Sunday … 6 = Saturday */
export const dayOfWeek = (iso: string): number => parseISODate(iso).getUTCDay();

/** Monday of the week `iso` belongs to. */
export const startOfWeek = (iso: string): string => addDays(iso, -((dayOfWeek(iso) + 6) % 7));

/** First date strictly after `iso` that falls on weekday `dow`. */
export const nextWeekday = (iso: string, dow: number): string => addDays(iso, (dow - dayOfWeek(iso) + 6) % 7 + 1);

/** Weekday `dow` of the calendar week that starts next Monday. */
export const weekdayNextWeek = (iso: string, dow: number): string => addDays(startOfWeek(iso), 7 + ((dow + 6) % 7));

export const diffDays = (a: string, b: string): number => Math.round((parseISODate(a).getTime() - parseISODate(b).getTime()) / DAY_MS);

/** Moves a wall-clock moment by `minutes`, across midnight if needed. */
export function addMinutes({ today, now }: Clock, minutes: number): { date: string; time: string } {
  const [y, m, d] = partsOf(today);
  const dt = new Date(Date.UTC(y, m - 1, d, +now.slice(0, 2), +now.slice(3, 5) + minutes));
  return { date: toISODate(dt), time: `${pad2(dt.getUTCHours())}:${pad2(dt.getUTCMinutes())}` };
}

/** Browser side: the current date and time in the user's own zone. */
export function localClock(d = new Date()): Clock {
  return {
    today: `${String(d.getFullYear()).padStart(4, '0')}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    now: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  };
}

type Due = Pick<Task, 'dueDate' | 'dueTime'>;
const dueKey = (t: Due): string => `${t.dueDate ?? '9999-99-99'} ${t.dueTime ?? '99:99'}`;

/** Dated tasks first, by date and time; all-day tasks after timed ones; undated last. */
export function compareDue(a: Due, b: Due): number {
  const x = dueKey(a);
  const y = dueKey(b);
  return x === y ? 0 : x < y ? -1 : 1;
}

/** A timed task is late once its minute has passed; an all-day task only when the day is over. */
export function isOverdue(t: Due & { done?: boolean }, { today, now }: Clock): boolean {
  if (t.done || !t.dueDate) return false;
  return t.dueDate < today || (t.dueDate === today && t.dueTime != null && t.dueTime < now);
}
