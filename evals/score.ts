// Judges an engine by what ends up on the list, not by how it phrased its answer: actions run through the real planner
// and the resulting changes are compared with the expected ones.
import type { Action, Task } from '../lib/types.ts';
import { planActions } from '../lib/tasks/plan.ts';
import { CLOCK, TASKS, type Case, type Want } from './cases.ts';

export const FIXTURES: Task[] = TASKS.map((t, i) => ({
  notes: '', done: false, doneAt: null, createdAt: i, priority: 'normal', tags: [], repeat: null, repeatFrom: null, ...t,
}));

const plain = (s: string): string => s.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const oneOf = (options: string | string[], value: string): boolean => [options].flat().includes(value);

type Effect = { want: Want; note: string };

/** What the actions did to the list, in the vocabulary of the expectations. */
function effects(actions: Action[]): Effect[] {
  let n = 0;
  const { summary } = planActions(FIXTURES, actions, { ...CLOCK, at: 1, newId: () => `new${++n}` });
  const out: Want[] = summary.added.map((t) => ({
    add: t.title,
    ...(t.dueDate && { date: t.dueDate }),
    ...(t.dueTime && { time: t.dueTime }),
    ...(t.priority !== 'normal' && { priority: t.priority }),
    ...(t.repeat && { repeat: t.repeat }),
    ...(t.tags.length && { tags: t.tags }),
  }));
  for (const after of summary.updated) {
    const before = FIXTURES.find((t) => t.id === after.id)!;
    out.push({
      update: after.id,
      ...(after.title !== before.title && { title: after.title }),
      ...(after.dueDate !== before.dueDate && { date: after.dueDate }),
      ...(after.dueTime !== before.dueTime && { time: after.dueTime }),
      ...(after.priority !== before.priority && { priority: after.priority }),
      ...(after.repeat !== before.repeat && { repeat: after.repeat ?? '' }),
    });
  }
  out.push(...summary.completed.map((t) => ({ complete: t.id })), ...summary.deleted.map((t) => ({ delete: t.id })));
  out.push(...summary.answers.map((a) => ({ list: a.scope, ...(a.date && { date: a.date }), ...(a.query && { finds: a.tasks.map((t) => t.id).join() }) })));
  if (summary.missed.length) {
    const type = actions.find((a) => 'ids' in a)?.type;
    out.push({ miss: (type ?? 'complete') as 'complete' });
  }
  return out.map((want) => ({ want, note: JSON.stringify(want) }));
}

function matches(want: Want, got: Want): boolean {
  const w = { ...want } as Record<string, unknown>;
  const g = { ...got } as Record<string, unknown>;
  if ('add' in want) {
    if (!('add' in got) || ![want.add].flat().map(plain).includes(plain(got.add as string))) return false;
    if (want.repeat && !(typeof got.repeat === 'string' && oneOf(want.repeat, got.repeat))) return false;
    if (want.repeat) delete g.repeat;
    // Tags are a matter of taste unless the person said one.
    if (!want.tags) delete g.tags;
    delete w.repeat;
    delete w.add;
    delete g.add;
  }
  if ('title' in w && 'title' in g) {
    if (plain(w.title as string) !== plain(g.title as string)) return false;
    delete w.title;
    delete g.title;
  }
  const keys = new Set([...Object.keys(w), ...Object.keys(g)]);
  return [...keys].every((k) => JSON.stringify(w[k]) === JSON.stringify(g[k]));
}

/** Null when everything matches, otherwise what was produced instead. */
export function judge({ want }: Case, actions: Action[]): string | null {
  const got = effects(actions);
  const left = [...got];
  for (const w of want) {
    const i = left.findIndex((e) => matches(w, e.want));
    if (i < 0) return got.map((e) => e.note).join(' ') || '(nothing)';
    left.splice(i, 1);
  }
  return left.length ? got.map((e) => e.note).join(' ') : null;
}
