// Arithmetic on change sets: compare, apply, invert. Optimistic UI, undo and offline sync are all built from these three.
import type { ChangeSet, Task, TaskPatch } from '../types.ts';

const FIELDS = ['title', 'notes', 'done', 'doneAt', 'dueDate', 'dueTime', 'priority', 'tags', 'repeat', 'repeatFrom'] as const;

const same = (a: unknown, b: unknown): boolean =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]));

const byId = (tasks: readonly Task[]) => new Map(tasks.map((t) => [t.id, t]));

export const isEmpty = (c: ChangeSet): boolean => !c.put.length && !c.patch.length && !c.remove.length;

/** What has to change to turn `before` into `after`. */
export function diffTasks(before: readonly Task[], after: readonly Task[]): ChangeSet {
  const old = byId(before);
  const kept = new Set(after.map((t) => t.id));
  const changes: ChangeSet = { put: [], patch: [], remove: before.filter((t) => !kept.has(t.id)).map((t) => t.id) };
  for (const task of after) {
    const prev = old.get(task.id);
    if (!prev) {
      changes.put.push(task);
      continue;
    }
    const changed = FIELDS.filter((f) => !same(prev[f], task[f]));
    if (changed.length) changes.patch.push({ id: task.id, ...pick(task, changed) });
  }
  return changes;
}

const pick = (task: Task, fields: readonly (keyof TaskPatch)[]): Partial<Task> =>
  Object.fromEntries(fields.map((f) => [f, task[f]]));

/** Patches of unknown tasks are ignored: the task may have been deleted in another tab meanwhile. */
export function applyChanges(tasks: readonly Task[], { put, patch, remove }: ChangeSet): Task[] {
  const next = byId(tasks);
  for (const id of remove) next.delete(id);
  for (const task of put) next.set(task.id, task);
  for (const p of patch) {
    const task = next.get(p.id);
    if (task) next.set(p.id, { ...task, ...p });
  }
  return [...next.values()];
}

/** Two undos as one: first the later change is taken back, then the earlier one. */
export function joinUndos(later: ChangeSet, earlier: ChangeSet): ChangeSet {
  const neverWas = new Set(earlier.remove);
  return {
    put: [...later.put.filter((t) => !neverWas.has(t.id)), ...earlier.put],
    patch: [...later.patch, ...earlier.patch],
    remove: [...later.remove, ...earlier.remove],
  };
}

/**
 * The change set that takes `changes` back. It touches only the tasks and fields `changes` touched, so undoing one thing
 * never throws away what happened elsewhere in the meantime.
 */
export function invertChanges(before: readonly Task[], changes: ChangeSet): ChangeSet {
  const old = byId(before);
  const undo: ChangeSet = { put: [], patch: [], remove: [] };
  for (const { id } of changes.put) {
    const prev = old.get(id);
    if (prev) undo.put.push(prev);
    else undo.remove.push(id);
  }
  for (const { id, ...fields } of changes.patch) {
    const prev = old.get(id);
    if (prev) undo.patch.push({ id, ...pick(prev, Object.keys(fields) as (keyof TaskPatch)[]) });
  }
  for (const id of changes.remove) {
    const prev = old.get(id);
    if (prev) undo.put.push(prev);
  }
  return undo;
}
