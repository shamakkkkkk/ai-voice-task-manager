// Repeating tasks. Rules are stored as a small, valid subset of the iCalendar RRULE format (RFC 5545), the one that
// calendars use and language models know:
//   FREQ=DAILY · FREQ=WEEKLY;INTERVAL=2 · FREQ=WEEKLY;BYDAY=TU,TH · FREQ=MONTHLY · FREQ=YEARLY
import { addDays, addMonths, dayOfWeek, diffDays, startOfWeek } from '../dates.ts';

const FREQS = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const;
const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

export interface Rule {
  freq: (typeof FREQS)[number];
  interval: number;
  days: number[]; // weekly only; 0 = Sunday … 6 = Saturday, Monday first
}

const mondayFirst = (days: Iterable<number>): number[] => [...new Set(days)].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));

/** Reads a rule leniently (models like to add a prefix or extra parts) and returns null when it makes no sense. */
export function parseRule(text: string | null | undefined): Rule | null {
  if (!text) return null;
  const parts = new Map<string, string>();
  for (const part of text.toUpperCase().replace(/^\s*RRULE:/, '').split(';')) {
    const [name = '', value = ''] = part.split('=');
    parts.set(name.trim(), value.trim());
  }
  const freq = FREQS.find((f) => f === parts.get('FREQ'));
  if (!freq) return null;
  const n = Number(parts.get('INTERVAL') ?? 1);
  const interval = Number.isInteger(n) && n >= 1 && n <= 99 ? n : 1;
  const codes = freq === 'WEEKLY' ? (parts.get('BYDAY') ?? '').split(',') : [];
  const days = mondayFirst(codes.map((c) => DAYS.indexOf(c.trim())).filter((d) => d >= 0));
  if (days.length === 7 && interval === 1) return { freq: 'DAILY', interval: 1, days: [] };
  return { freq, interval, days };
}

export function formatRule({ freq, interval, days }: Rule): string {
  let out = `FREQ=${freq}`;
  if (interval > 1) out += `;INTERVAL=${interval}`;
  if (freq === 'WEEKLY' && days.length) out += `;BYDAY=${mondayFirst(days).map((d) => DAYS[d]).join(',')}`;
  return out;
}

/** Canonical form of a rule, or null. The only way a rule gets into the database. */
export function cleanRule(text: string | null | undefined): string | null {
  const rule = parseRule(text);
  return rule && formatRule(rule);
}

const inWeekPattern = (rule: Rule, from: string, day: string): boolean =>
  rule.days.includes(dayOfWeek(day)) && (diffDays(startOfWeek(day), startOfWeek(from)) / 7) % rule.interval === 0;

/** First occurrence strictly after `after`, counting from `from`. */
export function nextOccurrence(rule: Rule, from: string, after: string): string {
  if (rule.freq === 'WEEKLY' && rule.days.length) {
    let day = addDays(after < from ? addDays(from, -1) : after, 1);
    while (!inWeekPattern(rule, from, day)) day = addDays(day, 1);
    return day;
  }
  if (rule.freq === 'DAILY' || rule.freq === 'WEEKLY') {
    const step = rule.interval * (rule.freq === 'WEEKLY' ? 7 : 1);
    return addDays(from, Math.max(0, Math.floor(diffDays(after, from) / step) + 1) * step);
  }
  // Always counted from the original date: 31 Jan → 28 Feb → 31 Mar, never 28 Mar.
  const step = rule.interval * (rule.freq === 'YEARLY' ? 12 : 1);
  let n = Math.max(0, Math.floor(diffDays(after, from) / 31 / step) - 1);
  while (addMonths(from, n * step) <= after) n += 1;
  return addMonths(from, n * step);
}

/** Where a rule starts when the person named no date: the first matching day from `day` on. */
export function firstOccurrence(rule: Rule, day: string): string {
  if (!rule.days.length) return day;
  let d = day;
  while (!rule.days.includes(dayOfWeek(d))) d = addDays(d, 1);
  return d;
}
