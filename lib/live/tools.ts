// What the live model may do during a conversation. The server declares these functions when it opens a session; the
// browser runs them, through the same planner as every other command, so the list reacts the moment the model decides.
import type { Action, Draft } from '../types.ts';
import { isValidDate, isValidTime } from '../dates.ts';
import { LIMITS } from '../limits.ts';
import type { Summary } from '../tasks/plan.ts';
import { cleanRule } from '../tasks/repeat.ts';

const text = (description: string) => ({ type: 'string', description });
const WHICH = { type: 'array', items: { type: 'string' }, description: 'Titles exactly as they appear on the list' };
const DETAILS = {
  date: text('YYYY-MM-DD'),
  time: text('HH:MM, 24 hours'),
  priority: { type: 'string', enum: ['low', 'normal', 'high'] },
  repeat: text('FREQ=DAILY, WEEKLY, MONTHLY or YEARLY, optionally ;INTERVAL=2 or, for weekly, ;BYDAY=MO,WE'),
  notes: text('Details that do not belong in a title'),
};

const tool = (name: string, description: string, properties: object, required: string[]) => ({
  type: 'function', name, description, parameters: { type: 'object', properties, required },
});

export const TOOLS = [
  tool('add_task', 'Put a new task on the list. Call once per task.', { title: text('Short, in the language of the conversation, without date and time'), ...DETAILS }, ['title']),
  tool('update_task', 'Move, rename or change tasks on the list. Pass only what changes; "none" removes a date, time or repeat.', { tasks: WHICH, title: text('New title, only when renaming'), ...DETAILS }, ['tasks']),
  tool('complete_task', 'Tick off tasks that are done.', { tasks: WHICH }, ['tasks']),
  tool('reopen_task', 'Put finished tasks back on the list.', { tasks: WHICH }, ['tasks']),
  tool('delete_task', 'Remove tasks from the list for good.', { tasks: WHICH }, ['tasks']),
  tool('list_tasks', 'Read the current list. It changes during the conversation, so call this before answering questions about it.', {
    scope: { type: 'string', enum: ['today', 'tomorrow', 'week', 'overdue', 'date', 'open', 'done'] },
    date: text('YYYY-MM-DD, only for the scope "date"'),
    priority: { type: 'string', enum: ['low', 'high'], description: 'Only tasks of this priority' },
  }, ['scope']),
  tool('undo', 'Take back the last change to the list. Call it every time they take something back: "no, undo that", "отмени последнее", "верни как было".', {}, []),
];

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const NONE = /^(?:none|null)$/i;

function details(args: Record<string, unknown>): Partial<Draft> {
  const set: Partial<Draft> = {};
  const [title, date, time, repeat, notes] = [str(args.title), str(args.date), str(args.time), str(args.repeat), str(args.notes)];
  if (title) set.title = (title.charAt(0).toUpperCase() + title.slice(1)).slice(0, LIMITS.title);
  if (NONE.test(date)) set.dueDate = null;
  else if (isValidDate(date)) set.dueDate = date;
  if (NONE.test(time)) set.dueTime = null;
  else if (isValidTime(time.padStart(5, '0'))) set.dueTime = time.padStart(5, '0');
  if (NONE.test(repeat)) set.repeat = null;
  else if (cleanRule(repeat)) set.repeat = cleanRule(repeat);
  if (notes) set.notes = notes.slice(0, LIMITS.notes);
  if (args.priority === 'low' || args.priority === 'normal' || args.priority === 'high') set.priority = args.priority;
  return set;
}

/** A function call from the model as actions, or null when it makes no sense. */
export function toolActions(name: string, args: Record<string, unknown>): Action[] | null {
  const which = [args.tasks ?? args.task].flat().map(str).filter(Boolean);
  const each = (make: (query: string) => Action): Action[] | null => (which.length ? which.map(make) : null);
  switch (name) {
    case 'add_task': {
      const { title, ...rest } = details(args);
      return title ? [{ type: 'add', title, notes: '', dueDate: null, dueTime: null, priority: 'normal', tags: [], repeat: null, ...rest }] : null;
    }
    case 'update_task': {
      const set = details(args);
      return Object.keys(set).length ? each((query) => ({ type: 'update', ids: [], query, set })) : null;
    }
    case 'complete_task':
      return each((query) => ({ type: 'complete', ids: [], query }));
    case 'reopen_task':
      return each((query) => ({ type: 'reopen', ids: [], query }));
    case 'delete_task':
      return each((query) => ({ type: 'delete', ids: [], query }));
    case 'list_tasks': {
      const scope = (['today', 'tomorrow', 'week', 'overdue', 'date', 'open', 'done'] as const).find((s) => s === args.scope) ?? 'open';
      const date = isValidDate(args.date) ? args.date : null;
      const priority = args.priority === 'high' || args.priority === 'low' ? args.priority : undefined;
      return [{ type: 'list', scope: scope === 'date' && !date ? 'open' : scope, date: scope === 'date' ? date : null, query: '', ...(priority && { priority }) }];
    }
    case 'undo':
      return [{ type: 'undo' }];
    default:
      return null;
  }
}

/** What the model hears back: enough to say what happened, small enough to answer quickly. */
export function toolResult(s: Summary): object {
  const brief = (t: Summary['added'][number]) => ({
    title: t.title,
    ...(t.dueDate && { date: t.dueDate }),
    ...(t.dueTime && { time: t.dueTime }),
    ...(t.priority !== 'normal' && { priority: t.priority }),
    ...(t.repeat && { repeat: t.repeat }),
  });
  const out: Record<string, unknown> = {};
  for (const key of ['added', 'updated', 'completed', 'reopened', 'deleted'] as const) if (s[key].length) out[key] = s[key].map(brief);
  if (s.upcoming.length) out.next_time = s.upcoming.map(brief);
  if (s.missed.length) out.not_found = s.missed;
  if (s.undo) out.undone = s.undo === 'done';
  const [answer] = s.answers;
  if (answer) Object.assign(out, { count: answer.tasks.length, tasks: answer.tasks.slice(0, 30).map(brief) });
  return out;
}
