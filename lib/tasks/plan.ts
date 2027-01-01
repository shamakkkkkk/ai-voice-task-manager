// The heart of the app: a pure function from (tasks, actions) to what has to change.
// Voice, typing, live conversation and clicks all go through here, on the server and in the browser alike.
import type { Action, ChangeSet, Clock, Draft, Priority, Scope, Task } from '../types.ts';
import { addDays } from '../dates.ts';
import { findTargets, matchTasks } from '../nlu/match.ts';
import { diffTasks } from './changes.ts';
import { cleanRule, firstOccurrence, nextOccurrence, parseRule } from './repeat.ts';
import { tasksInScope } from './view.ts';

export interface Answer {
  scope: Scope;
  date: string | null;
  query: string;
  priority?: Priority;
  tasks: Task[];
}

/** What happened, in terms a person understands. Turned into a sentence by lib/describe.ts. */
export interface Summary {
  added: Task[];
  updated: Task[];
  completed: Task[];
  reopened: Task[];
  deleted: Task[];
  upcoming: Task[]; // the next round of repeating tasks that were just completed
  missed: string[];
  answers: Answer[];
  /** "Undo that" was asked for. Only the browser knows what came before, so it carries this out and marks it as done. */
  undo: 'asked' | 'done' | null;
}

export interface Plan {
  tasks: Task[];
  changes: ChangeSet;
  summary: Summary;
}

export interface PlanContext extends Clock {
  at: number; // timestamp for createdAt / doneAt
  newId: () => string;
}

/**
 * Ids for the tasks one phrase creates. Browser and server derive them from the same key, so a phrase that arrives twice
 * (the answer got lost on the way, and the browser carried on alone) still counts once.
 */
export const idsFrom = (key: string): (() => string) => {
  let n = 0;
  return () => `${key}-${++n}`;
};

type Due = Pick<Task, 'dueDate' | 'dueTime' | 'repeat' | 'repeatFrom'>;

/** Keeps date, time and repeat rule consistent: a time or a rule never floats around without a date. */
function settle(due: Due, clock: Clock): Due {
  const { dueTime } = due;
  let { dueDate } = due;
  const rule = parseRule(due.repeat);
  if (!dueDate && (dueTime || rule)) {
    dueDate = dueTime && dueTime <= clock.now ? addDays(clock.today, 1) : clock.today;
  }
  if (!dueDate) return { dueDate: null, dueTime: null, repeat: null, repeatFrom: null };
  if (!rule) return { dueDate, dueTime, repeat: null, repeatFrom: null };
  dueDate = firstOccurrence(rule, dueDate);
  return { dueDate, dueTime, repeat: due.repeat, repeatFrom: dueDate };
}

function update(task: Task, set: Partial<Draft>, clock: Clock): Task {
  const { dueDate, dueTime, repeat, ...rest } = set;
  const next: Task = { ...task, ...rest };
  if (dueDate === undefined && dueTime === undefined && repeat === undefined) return next;
  if (dueDate === null) return { ...next, dueDate: null, dueTime: null, repeat: null, repeatFrom: null };

  // "Move it to six" said about yesterday's task means six today.
  const late = task.dueDate !== null && task.dueDate < clock.today;
  const keptDate = dueTime && late ? null : task.dueDate;
  const due = settle(
    {
      dueDate: dueDate ?? keptDate,
      dueTime: dueTime === undefined ? task.dueTime : dueTime,
      repeat: repeat === undefined ? task.repeat : cleanRule(repeat),
      repeatFrom: null,
    },
    clock,
  );
  // An untouched date keeps counting from the original start.
  if (due.repeat && due.repeat === task.repeat && due.dueDate === task.dueDate) due.repeatFrom = task.repeatFrom;
  return { ...next, ...due };
}

export function planActions(tasks: readonly Task[], actions: readonly Action[], ctx: PlanContext): Plan {
  let state = [...tasks];
  let created = 0;
  const summary: Summary = {
    added: [], updated: [], completed: [], reopened: [], deleted: [], upcoming: [], missed: [], answers: [], undo: null,
  };

  const insert = (task: Omit<Task, 'id' | 'createdAt'>): Task => {
    // Consecutive timestamps keep "first said, first listed" within one command.
    const full: Task = { ...task, id: ctx.newId(), createdAt: ctx.at + created++ };
    state.push(full);
    return full;
  };
  const replace = (task: Task) => {
    state = state.map((t) => (t.id === task.id ? task : t));
  };
  /** Tasks an action is about: the ids an engine chose, or whatever the words describe. */
  const targets = (action: { ids: string[]; query: string }, pools: Task[][]): Task[] => {
    for (const pool of pools) {
      const byId = pool.filter((t) => action.ids.includes(t.id));
      if (byId.length) return byId;
    }
    if (action.query) {
      for (const pool of pools) {
        const hits = findTargets(pool, action.query);
        if (hits.length) return hits;
      }
    }
    summary.missed.push(action.query);
    return [];
  };

  for (const action of actions) {
    const open = state.filter((t) => !t.done);
    const done = state.filter((t) => t.done);

    switch (action.type) {
      case 'add': {
        const { title, notes, priority, tags } = action;
        const due = settle({ ...action, repeat: cleanRule(action.repeat), repeatFrom: null }, ctx);
        summary.added.push(insert({ title, notes, priority, tags, ...due, done: false, doneAt: null }));
        break;
      }
      case 'update':
        for (const task of targets(action, [open, done])) {
          const next = update(task, action.set, ctx);
          replace(next);
          summary.updated.push(next);
        }
        break;
      case 'complete':
        for (const task of targets(action, [open])) {
          // The rule moves on to the next round; what stays behind is a plain finished task.
          const finished: Task = { ...task, done: true, doneAt: ctx.at, repeat: null, repeatFrom: null };
          replace(finished);
          summary.completed.push(finished);
          const rule = parseRule(task.repeat);
          if (rule && task.dueDate) {
            const from = task.repeatFrom ?? task.dueDate;
            const after = task.dueDate > ctx.today ? task.dueDate : ctx.today;
            summary.upcoming.push(insert({ ...task, repeatFrom: from, dueDate: nextOccurrence(rule, from, after) }));
          }
        }
        break;
      case 'reopen':
        for (const task of targets(action, [done])) {
          const next: Task = { ...task, done: false, doneAt: null };
          replace(next);
          summary.reopened.push(next);
        }
        break;
      case 'delete': {
        const gone = targets(action, [open, done]);
        state = state.filter((t) => !gone.includes(t));
        summary.deleted.push(...gone);
        break;
      }
      case 'list': {
        const { scope, date, query, priority } = action;
        const rows = tasksInScope(state, scope, date, ctx).filter((t) => !priority || t.priority === priority);
        summary.answers.push({ scope, date, query, ...(priority && { priority }), tasks: query ? matchTasks(rows, query) : rows });
        break;
      }
      case 'undo':
        summary.undo = 'asked';
        break;
    }
  }

  return { tasks: state, changes: diffTasks(tasks, state), summary };
}

export const changedAnything = (s: Summary): boolean =>
  s.added.length + s.updated.length + s.completed.length + s.reopened.length + s.deleted.length > 0;
