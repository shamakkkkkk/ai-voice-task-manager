// Read-only questions about a task list: how to sort it, group it and filter it.
import type { Clock, Scope, Task } from '../types.ts';
import { addDays, compareDue, isOverdue, startOfWeek } from '../dates.ts';
import { fold, matchTasks } from '../nlu/match.ts';

const RANK = { high: 0, normal: 1, low: 2 };

const GROUPS = ['overdue', 'today', 'tomorrow', 'week', 'later', 'someday'] as const;
export type Group = (typeof GROUPS)[number];

export const openTasks = (tasks: readonly Task[]): Task[] =>
  tasks.filter((t) => !t.done).sort((a, b) => compareDue(a, b) || RANK[a.priority] - RANK[b.priority] || a.createdAt - b.createdAt);

export const doneTasks = (tasks: readonly Task[]): Task[] =>
  tasks.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0));

function groupOf({ dueDate }: Task, { today }: Clock): Group {
  if (!dueDate) return 'someday';
  if (dueDate < today) return 'overdue';
  if (dueDate === today) return 'today';
  if (dueDate === addDays(today, 1)) return 'tomorrow';
  return dueDate < addDays(startOfWeek(today), 7) ? 'week' : 'later';
}

export function groupOpen(tasks: readonly Task[], clock: Clock): { group: Group; tasks: Task[] }[] {
  const open = openTasks(tasks);
  return GROUPS.map((group) => ({ group, tasks: open.filter((t) => groupOf(t, clock) === group) })).filter((g) => g.tasks.length);
}

function inScope(task: Task, scope: Scope, date: string | null, clock: Clock): boolean {
  if (scope === 'done') return task.done;
  if (task.done) return false;
  switch (scope) {
    case 'open':
      return true;
    case 'overdue':
      return isOverdue(task, clock);
    case 'today':
      return task.dueDate === clock.today;
    case 'tomorrow':
      return task.dueDate === addDays(clock.today, 1);
    case 'week':
      return task.dueDate != null && task.dueDate >= clock.today && task.dueDate < addDays(startOfWeek(clock.today), 7);
    case 'date':
      return task.dueDate === date;
  }
}

export function tasksInScope(tasks: readonly Task[], scope: Scope, date: string | null, clock: Clock): Task[] {
  return (scope === 'done' ? doneTasks(tasks) : openTasks(tasks)).filter((t) => inScope(t, scope, date, clock));
}

/** Search box: every typed word must appear somewhere; "#tag" looks at tags only. Falls back to fuzzy matching. */
export function searchTasks(tasks: readonly Task[], text: string): Task[] {
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (!words.length) return [...tasks];
  const exact = tasks.filter((t) => {
    const tags = t.tags.map((x) => `#${fold(x)}`);
    const body = `${fold(t.title)} ${fold(t.notes)} ${tags.join(' ')}`;
    return words.every((w) => (w.startsWith('#') ? tags.some((x) => x.startsWith(w)) : body.includes(w)));
  });
  return exact.length ? exact : matchTasks(tasks, text);
}
