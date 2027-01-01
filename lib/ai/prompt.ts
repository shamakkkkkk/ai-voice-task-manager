// Everything the language model is told, and the way back from its answer to the app's own actions.
//
// Two habits keep a small model accurate. It never does calendar arithmetic: the coming days are listed with their dates.
// And it never sees or invents task ids: tasks are numbered 1, 2, 3 and the numbers are translated back here.
import { z } from 'zod';
import type { Action, Clock, Draft, Task } from '../types.ts';
import { addDays, addMonths, dayOfWeek, isValidDate, isValidTime, startOfWeek } from '../dates.ts';
import { keywords } from '../nlu/match.ts';
import { cleanRule } from '../tasks/repeat.ts';
import { cleanTags } from '../tasks/tags.ts';
import { LIMITS } from '../limits.ts';
import { doneTasks, openTasks } from '../tasks/view.ts';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const SYSTEM = `You turn what a person says into changes to their to-do list. Answer with JSON only.
The phrase was spoken or typed, in Russian or English. Expect filler words, recognition mistakes and second thoughts ("tomorrow, no, on Friday": only Friday counts).

ACTIONS
add: something to do or to be reminded of, even when the list has something like it. One action per separate task: "buy milk, eggs and bread" is one, "call mom and buy milk" are two.
update: only when they ask to change tasks that are on the list: to move, postpone, rename, repeat, tag or re-prioritise them. Fill in only what changes.
complete, reopen, delete: tasks on the list are finished, not finished after all, or no longer wanted. "I called mom" completes "Call mom".
list: a question about the list.
undo: take back the last change, whatever it was: "undo that", "отмени", "верни как было". Cancelling a task they name is delete.
Greetings, small talk and noise need no action: return an empty array.

FIELDS (use "" or [] for whatever was not said)
ids: numbers of the tasks on the list that are meant. A task can be named loosely or in another language. "Everything for today" means every task due today. Empty for add and list, and when nothing on the list fits.
query: what the person called the task, for update, complete, reopen and delete. For list: the words or the tag to look for, if any.
title: for add, a short title in the person's own words and language, starting with a capital letter, without the date, the time, the priority and openers such as "remind me to" or "надо". For update, only when renaming.
notes: details worth keeping that do not belong in a title.
date: YYYY-MM-DD, taken from the calendar below. "none" removes the date.
time: HH:MM, 24 hours. "none" removes the time.
priority: "high" when it is urgent or important, "low" when there is no hurry, "normal" to reset it. For list: to see only the urgent ones, or only the others.
repeat: FREQ=DAILY, WEEKLY, MONTHLY or YEARLY, optionally ;INTERVAL=n and, for weekly, ;BYDAY=MO,TU,WE,TH,FR,SA,SU. "none" stops repeating.
tags: only tags the person named, such as "#work".
scope: for list: today, tomorrow, week, overdue, date (with the date field), open or done.

DATES AND TIMES
A weekday named on its own is never today: take its date from the calendar. "Next Friday" and "в следующую пятницу" are in next week; weeks start on Monday.
Next week is Monday, the weekend is Saturday, the end of the week is Friday, next month is the 1st.
Early morning 07:00, morning 09:00, before lunch 11:00, lunch 13:00, afternoon 14:00, evening 19:00, tonight 20:00, night 22:00.
Hours from 1 to 6 are in the afternoon unless stated otherwise: "в 5" is 17:00. For today, 7 to 9 are in the evening once the morning has passed.
A time without a day: today if it is still ahead, otherwise tomorrow.
"In two hours" and "через неделю" count from now. "Postpone by an hour" counts from the task's own date and time.
"From 14 to 15:30": the time is 14:00 and the notes are "14:00–15:30".
A repeating task starts on the first day that fits.`;

const TYPES = ['add', 'update', 'complete', 'reopen', 'delete', 'list', 'undo'] as const;
const text = { type: 'string' };

const ACTION_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: TYPES },
    ids: { type: 'array', items: { type: 'integer' } },
    query: text,
    title: text,
    notes: text,
    date: text,
    time: text,
    priority: { type: 'string', enum: ['', 'low', 'normal', 'high'] },
    repeat: text,
    tags: { type: 'array', items: text },
    scope: { type: 'string', enum: ['', 'today', 'tomorrow', 'week', 'overdue', 'date', 'open', 'done'] },
  },
  required: ['type', 'ids', 'query', 'title', 'notes', 'date', 'time', 'priority', 'repeat', 'tags', 'scope'],
};

/** For audio the model also returns what it heard, so the interface can show it. */
export const schemaFor = (spoken: boolean) => ({
  type: 'object',
  properties: { ...(spoken && { transcript: { type: 'string', description: 'What was said, word for word' } }), actions: { type: 'array', items: ACTION_SCHEMA } },
  required: spoken ? ['transcript', 'actions'] : ['actions'],
});

export interface Situation extends Clock {
  timezone: string;
  tasks: readonly Task[];
}

const OPEN_SHOWN = 120;
const DONE_SHOWN = 15;

/** The tasks the model gets to see; their position in this array plus one is the number it knows them by. */
export function shownTasks(tasks: readonly Task[], phrase: string): Task[] {
  const open = openTasks(tasks);
  const said = new Set(keywords(phrase));
  const wanted = open.length > OPEN_SHOWN ? open.filter((t) => keywords(t.title).some((w) => said.has(w))) : [];
  return [...new Set([...wanted, ...open])].slice(0, OPEN_SHOWN).concat(doneTasks(tasks).slice(0, DONE_SHOWN));
}

function describeTask(t: Task): string {
  const due = t.dueDate ? `due ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}` : '';
  return [t.title.slice(0, 100), due, t.priority === 'normal' ? '' : `${t.priority} priority`, t.repeat ?? '', t.tags.map((x) => `#${x}`).join(' ')].filter(Boolean).join(' | ');
}

/** The coming days by name, so that nothing has to be counted. */
export function calendar(today: string): string {
  const line = (day: string) => `${DAY_NAMES[dayOfWeek(day)]!} ${day}`;
  const week = (from: string) => Array.from({ length: 7 }, (_, i) => line(addDays(from, i))).join(', ');
  return [
    `Today: ${line(today)}. Tomorrow: ${line(addDays(today, 1))}. Day after tomorrow: ${line(addDays(today, 2))}.`,
    `A weekday named on its own: ${week(addDays(today, 1))}.`,
    `In next week: ${week(addDays(startOfWeek(today), 7))}.`,
    `In a month: ${addMonths(today, 1)}. End of this month: ${addDays(addMonths(`${today.slice(0, 7)}-01`, 1), -1)}.`,
  ].join('\n');
}

export function situation({ today, now, timezone }: Situation, shown: readonly Task[]): string {
  const row = (t: Task) => `${shown.indexOf(t) + 1}. ${describeTask(t)}`;
  const open = shown.filter((t) => !t.done).map(row);
  const done = shown.filter((t) => t.done).map(row);
  return [
    `Now: ${now}, time zone ${timezone}.`,
    calendar(today),
    open.length ? `The list:\n${open.join('\n')}` : 'The list is empty.',
    ...(done.length ? [`Finished recently:\n${done.join('\n')}`] : []),
  ].join('\n\n');
}

// ── the way back ─────────────────────────────────────────────────────────────

const words = z.string().catch('').transform((s) => s.trim());
const Reply = z.object({
  transcript: words.optional(),
  actions: z.array(
    z.object({
      type: z.enum(TYPES),
      ids: z.array(z.coerce.number()).catch([]),
      query: words, title: words, notes: words, date: words, time: words, repeat: words,
      priority: z.enum(['low', 'normal', 'high']).optional().catch(undefined),
      tags: z.array(z.string()).catch([]),
      scope: z.enum(['today', 'tomorrow', 'week', 'overdue', 'date', 'open', 'done']).catch('open'),
    }).nullable().catch(null), // one malformed action must not take the others down
  ),
});
type Raw = NonNullable<z.infer<typeof Reply>['actions'][number]>;

const NONE = /^(?:none|null|clear|remove)$/i;

/** The fields that were said. `null` means "remove it", a missing field means "leave it". */
function fields(raw: Omit<Raw, 'type' | 'ids' | 'query' | 'scope'>, today: string): Partial<Draft> {
  const set: Partial<Draft> = {};
  const title = raw.title.replace(/\s+/g, ' ').slice(0, LIMITS.title);
  if (title) set.title = title.charAt(0).toUpperCase() + title.slice(1);
  if (raw.notes) set.notes = NONE.test(raw.notes) ? '' : raw.notes.slice(0, LIMITS.notes);
  if (NONE.test(raw.date)) set.dueDate = null;
  else if (isValidDate(raw.date)) {
    set.dueDate = raw.date;
    // Models sometimes slip into an earlier year; nobody plans that far into the past.
    for (let i = 0; i < 9 && set.dueDate < addDays(today, -31); i++) set.dueDate = addMonths(set.dueDate, 12);
  }
  const time = /^\d:\d\d$/.test(raw.time) ? `0${raw.time}` : raw.time.slice(0, 5);
  if (NONE.test(raw.time)) set.dueTime = null;
  else if (isValidTime(time)) set.dueTime = time;
  if (NONE.test(raw.repeat)) set.repeat = null;
  else {
    const rule = cleanRule(raw.repeat);
    if (rule) set.repeat = rule;
  }
  if (raw.priority) set.priority = raw.priority;
  const tags = cleanTags(raw.tags);
  if (tags.length) set.tags = tags;
  return set;
}

export interface Understood {
  actions: Action[];
  transcript: string;
}

/** Throws when the answer has the wrong shape altogether; drops single actions that make no sense. */
export function readReply(answer: unknown, shown: readonly Task[], { today }: Clock): Understood {
  const reply = Reply.parse(answer);
  const actions: Action[] = [];
  for (const raw of reply.actions) {
    if (!raw) continue;
    const { type, query } = raw;
    const meant = raw.ids.map((n) => shown[n - 1]).filter((t) => t !== undefined);
    const ids = meant.map((t) => t.id);
    if (type === 'add') {
      const { title, ...rest } = fields(raw, today);
      if (title) actions.push({ type, title, notes: '', dueDate: null, dueTime: null, priority: 'normal', tags: [], repeat: null, ...rest });
    } else if (type === 'list') {
      const date = isValidDate(raw.date) ? raw.date : null;
      const priority = raw.priority === 'normal' ? undefined : raw.priority;
      actions.push({ type, scope: raw.scope === 'date' && !date ? 'open' : raw.scope, date: raw.scope === 'date' ? date : null, query: query || cleanTags(raw.tags).join(' '), ...(priority && { priority }) });
    } else if (type === 'undo') {
      actions.push({ type });
    } else if (type === 'update') {
      const set = fields(raw, today);
      // A tag that is named joins the ones a task has already.
      if (set.tags && meant.length) for (const t of meant) actions.push({ type, ids: [t.id], query, set: { ...set, tags: cleanTags([...t.tags, ...set.tags]) } });
      else if (Object.keys(set).length && (ids.length || query)) actions.push({ type, ids, query, set });
    } else if (ids.length || query) {
      actions.push({ type, ids, query });
    }
  }
  return { actions, transcript: reply.transcript ?? '' };
}
