import type { Task } from '../lib/types.ts';
import type { PlanContext } from '../lib/tasks/plan.ts';

/** Wednesday, 16 September 2026, twenty past two. */
export const CLOCK = { today: '2026-09-16', now: '14:20' };

export function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id, title: id, notes: '', done: false, doneAt: null, createdAt: 1000, dueDate: null, dueTime: null, priority: 'normal', tags: [],
    repeat: null, repeatFrom: null, ...extra,
  };
}

export function planContext(): PlanContext {
  let n = 0;
  return { ...CLOCK, at: 5000, newId: () => `new${++n}` };
}

/** Small seeded generator, so a failing random test can be repeated. */
export function random(seed: number) {
  const next = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  return {
    next,
    int: (max: number) => Math.floor(next() * max),
    pick: <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!,
    chance: (p: number) => next() < p,
  };
}
