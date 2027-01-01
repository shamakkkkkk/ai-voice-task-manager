import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Task } from '../lib/types.ts';
import { applyChanges, diffTasks, invertChanges, isEmpty, joinUndos } from '../lib/tasks/changes.ts';
import { random, task } from './helpers.ts';

const byId = (tasks: readonly Task[]) => [...tasks].sort((a, b) => a.id.localeCompare(b.id));

function randomList(r: ReturnType<typeof random>, base: readonly Task[] = []): Task[] {
  const kept = base.filter(() => r.chance(0.7)).map((t) =>
    r.chance(0.5) ? { ...t, title: r.pick(['a', 'b', 'c']), done: r.chance(0.5), dueDate: r.pick([null, '2026-09-16', '2026-10-01']), tags: r.pick([[], ['x'], ['x', 'y']]) } : t,
  );
  const fresh = Array.from({ length: r.int(4) }, () => task(`t${r.int(1e9)}`, { title: r.pick(['a', 'b']), createdAt: r.int(1e6) }));
  return [...kept, ...fresh];
}

test('diff, apply and invert agree with each other on random lists', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const r = random(seed);
    const before = randomList(r, randomList(r));
    const after = randomList(r, before);
    const changes = diffTasks(before, after);
    const applied = applyChanges(before, changes);
    assert.deepEqual(byId(applied), byId(after), `apply, seed ${seed}`);
    assert.deepEqual(byId(applyChanges(applied, invertChanges(before, changes))), byId(before), `undo, seed ${seed}`);
    assert.ok(isEmpty(diffTasks(before, before)));
  }
});

test('two undos joined into one take back both changes', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const r = random(seed);
    const first = randomList(r, randomList(r));
    const second = randomList(r, first);
    const third = randomList(r, second);
    const undo = joinUndos(invertChanges(second, diffTasks(second, third)), invertChanges(first, diffTasks(first, second)));
    assert.deepEqual(byId(applyChanges(third, undo)), byId(first), `seed ${seed}`);
  }
});

test('a patch carries only the fields that changed', () => {
  const before = [task('a', { title: 'Milk', tags: ['shop'] })];
  assert.deepEqual(diffTasks(before, [{ ...before[0]!, dueDate: '2026-09-17', tags: ['shop'] }]), {
    put: [], patch: [{ id: 'a', dueDate: '2026-09-17' }], remove: [],
  });
});

test('undo leaves alone what happened elsewhere in the meantime', () => {
  const before = [task('a'), task('b')];
  const changes = diffTasks(before, [task('a', { done: true, doneAt: 5 }), task('b')]);
  // Meanwhile another tab renamed the same task and added a new one.
  const now = [task('a', { done: true, doneAt: 5, title: 'Renamed' }), task('b'), task('c')];
  const undone = byId(applyChanges(now, invertChanges(before, changes)));
  assert.deepEqual(undone, [task('a', { title: 'Renamed' }), task('b'), task('c')]);
});

test('patches for tasks that are gone do nothing', () => {
  assert.deepEqual(applyChanges([], { put: [], patch: [{ id: 'gone', done: true }], remove: ['gone'] }), []);
});
