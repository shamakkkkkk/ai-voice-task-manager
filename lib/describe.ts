// Turns data into words: "tomorrow at 5 PM", "Added: call mom, tomorrow at 5 PM". Shown on screen and spoken aloud.
import type { Task } from './types.ts';
import type { Strings } from './i18n/index.ts';
import { diffDays } from './dates.ts';
import type { Answer, Summary } from './tasks/plan.ts';
import { parseRule } from './tasks/repeat.ts';

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Creating an Intl formatter is slow and a list needs dozens of them, so each kind is made once. */
function format(iso: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const key = locale + JSON.stringify(options);
  let f = formatters.get(key);
  if (!f) formatters.set(key, (f = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' })));
  return f.format(new Date(iso));
}

/** "17:00" in Russian, "5 PM" or "5:30 PM" in English. */
export function timeText(time: string, s: Strings): string {
  const text = format(`2000-01-01T${time}:00Z`, s.intl, { hour: 'numeric', minute: '2-digit' });
  return text.replace(/:00(?=\s?[AP]M)/i, '').replace('\u202f', '\u00a0');
}

type Length = 'short' | 'long';

/** "today", "tomorrow", "Fri, Sep 18"; with the year once it could be mistaken for this one. */
export function dayText(iso: string, today: string, s: Strings, length: Length = 'short'): string {
  const distance = diffDays(iso, today);
  if (distance === 0) return s.day.today;
  if (distance === 1) return s.day.tomorrow;
  if (distance === -1) return s.day.yesterday;
  return dateText(iso, today, s, length);
}

function dateText(iso: string, today: string, s: Strings, length: Length = 'short'): string {
  const otherYear = iso.slice(0, 4) !== today.slice(0, 4) && Math.abs(diffDays(iso, today)) > 120;
  return format(iso, s.intl, { weekday: length, day: 'numeric', month: length, ...(otherYear && { year: 'numeric' }) });
}

/** For the narrow column beside a task: "Fri 18" within a week from today, "Sep 18" further away. */
export function dayShort(iso: string, today: string, s: Strings): string {
  const distance = Math.abs(diffDays(iso, today));
  if (distance < 2) return dayText(iso, today, s);
  // Put together by hand: for English the formatter itself would say "18 Fri".
  if (distance < 7) return `${format(iso, s.intl, { weekday: 'short' })} ${Number(iso.slice(8))}`;
  return format(iso, s.intl, { day: 'numeric', month: 'short' });
}

/** The big line on top of the list: "Wednesday" and "September 16". */
export const headline = (today: string, s: Strings): { weekday: string; date: string } => ({
  weekday: capital(format(today, s.intl, { weekday: 'long' })),
  date: format(today, s.intl, { day: 'numeric', month: 'long' }),
});

export function dueText({ dueDate, dueTime }: Pick<Task, 'dueDate' | 'dueTime'>, today: string, s: Strings, length: Length = 'short'): string {
  if (!dueDate) return '';
  const day = dayText(dueDate, today, s, length);
  return dueTime ? s.day.at(day, timeText(dueTime, s)) : day;
}

export function repeatText(rule: string | null, s: Strings): string {
  const parsed = parseRule(rule);
  return parsed ? s.repeats(parsed) : '';
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "Tomorrow", "Found", "Urgent", "Today, urgent". */
export function answerTitle({ scope, date, query, priority }: Answer, today: string, s: Strings): string {
  if (query) return s.scope.found;
  const where = scope === 'date' ? capital(date ? dayText(date, today, s) : s.scope.open) : s.scope[scope];
  const which = priority === 'high' ? s.high : priority === 'low' ? s.low : '';
  return !which ? where : scope === 'open' ? which : `${where}, ${which.toLowerCase()}`;
}

const NAMED = 3;

/** One sentence per kind of change, in the order things happened. */
export function sentences(summary: Summary, today: string, s: Strings): string[] {
  const { added, updated, completed, reopened, deleted, upcoming, missed, answers, undo } = summary;
  const full = (t: Task) => [t.title, dueText(t, today, s, 'long'), repeatText(t.repeat, s)].filter(Boolean).join(', ');
  const out: string[] = [];
  if (undo) out.push(undo === 'done' ? s.undone : s.nothingToUndo);
  if (added.length) out.push(s.say.added(added.length, full(added[0]!)));
  if (updated.length) out.push(s.say.updated(updated.length, full(updated[0]!)));
  if (completed.length) out.push(s.say.completed(completed.length, completed[0]!.title));
  if (upcoming.length === 1) out.push(s.say.upcoming(dueText(upcoming[0]!, today, s, 'long')));
  if (reopened.length) out.push(s.say.reopened(reopened.length, full(reopened[0]!)));
  if (deleted.length) out.push(s.say.deleted(deleted.length, deleted[0]!.title));
  for (const what of missed) out.push(s.say.missed(what));
  for (const answer of answers) {
    const { tasks, scope } = answer;
    const named = tasks.slice(0, NAMED).map((t) => {
      const when = scope === 'today' || scope === 'tomorrow' || scope === 'date' ? (t.dueTime ? timeText(t.dueTime, s) : '') : dueText(t, today, s, 'long');
      return when ? `${t.title}, ${when}` : t.title;
    });
    if (tasks.length > NAMED) named.push(s.say.more(tasks.length - NAMED));
    out.push([s.say.answer(tasks.length, answerTitle(answer, today, s)), named.join('; ')].filter(Boolean).join('. '));
  }
  return out;
}

/** The same as one text for the speech synthesiser, which needs the pauses. */
export const spoken = (summary: Summary, today: string, s: Strings): string => sentences(summary, today, s).map((line) => `${line}.`).join(' ');
