import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Action, Draft } from '../lib/types.ts';
import { applyChanges } from '../lib/tasks/changes.ts';
import { changedAnything, planActions } from '../lib/tasks/plan.ts';
import { CLOCK, planContext, task } from './helpers.ts';

const draft = (title: string, extra: Partial<Draft> = {}): Action => ({
  type: 'add', title, notes: '', dueDate: null, dueTime: null, priority: 'normal', tags: [], repeat: null, ...extra,
});
const run = (tasks: Parameters<typeof planActions>[0], ...actions: Action[]) => planActions(tasks, actions, planContext());

test('tasks said together keep their order', () => {
  const { summary, changes } = run([], draft('one'), draft('two'));
  assert.deepEqual(summary.added.map((t) => [t.title, t.createdAt]), [['one', 5000], ['two', 5001]]);
  assert.equal(changes.put.length, 2);
});

test('a time without a date is today, or tomorrow once it has passed', () => {
  const { summary } = run([], draft('late', { dueTime: '18:00' }), draft('early', { dueTime: '09:00' }));
  assert.deepEqual(summary.added.map((t) => t.dueDate), ['2026-09-16', '2026-09-17']);
});

test('a repeating task starts on a day that fits its rule and remembers it', () => {
  const [added] = run([], draft('yoga', { repeat: 'FREQ=WEEKLY;BYDAY=FR' })).summary.added;
  assert.deepEqual([added!.dueDate, added!.repeatFrom], ['2026-09-18', '2026-09-18']);
});

test('finishing a repeating task leaves a plain done task and schedules the next round', () => {
  const rent = task('rent', { dueDate: '2026-08-31', repeat: 'FREQ=MONTHLY', repeatFrom: '2026-01-31', tags: ['home'] });
  const { tasks, summary } = run([rent], { type: 'complete', ids: ['rent'], query: '' });
  const [finished, next] = [tasks.find((t) => t.id === 'rent')!, summary.upcoming[0]!];
  assert.deepEqual([finished.done, finished.repeat, finished.doneAt], [true, null, 5000]);
  assert.deepEqual([next.dueDate, next.repeat, next.repeatFrom, next.done, next.tags], ['2026-09-30', 'FREQ=MONTHLY', '2026-01-31', false, ['home']]);
});

test('finishing ahead of time moves on from the due date, not from today', () => {
  const { summary } = run([task('a', { dueDate: '2026-09-20', repeat: 'FREQ=DAILY', repeatFrom: '2026-09-20' })], { type: 'complete', ids: ['a'], query: '' });
  assert.equal(summary.upcoming[0]!.dueDate, '2026-09-21');
});

test('clearing the date clears the time and the rule with it', () => {
  const { tasks } = run([task('a', { dueDate: '2026-09-20', dueTime: '10:00', repeat: 'FREQ=DAILY', repeatFrom: '2026-09-20' })], { type: 'update', ids: ['a'], query: '', set: { dueDate: null } });
  assert.deepEqual([tasks[0]!.dueDate, tasks[0]!.dueTime, tasks[0]!.repeat, tasks[0]!.repeatFrom], [null, null, null, null]);
});

test('"move it to six" for an overdue task means six today', () => {
  const { tasks } = run([task('a', { dueDate: '2026-09-10', dueTime: '10:00' })], { type: 'update', ids: ['a'], query: '', set: { dueTime: '18:00' } });
  assert.deepEqual([tasks[0]!.dueDate, tasks[0]!.dueTime], [CLOCK.today, '18:00']);
});

test('changing the title of a repeating task does not restart its rule', () => {
  const rent = task('a', { dueDate: '2026-09-30', repeat: 'FREQ=MONTHLY', repeatFrom: '2026-01-31' });
  const { changes } = run([rent], { type: 'update', ids: ['a'], query: '', set: { title: 'Pay rent' } });
  assert.deepEqual(changes.patch, [{ id: 'a', title: 'Pay rent' }]);
});

test('when an engine gives a wrong id, the words still find the task', () => {
  const list = [task('a', { title: 'Позвонить маме' }), task('b', { title: 'Купить молоко' })];
  assert.deepEqual(run(list, { type: 'complete', ids: ['nope'], query: 'звонок маме' }).summary.completed.map((t) => t.id), ['a']);
});

test('open tasks come first when a finished one has the same name', () => {
  const list = [task('old', { title: 'Milk', done: true, doneAt: 1 }), task('new', { title: 'Milk' })];
  assert.deepEqual(run(list, { type: 'delete', ids: [], query: 'milk' }).summary.deleted.map((t) => t.id), ['new']);
});

test('a question can be limited to urgent tasks', () => {
  const tasks = [task('a', { title: 'Pay', priority: 'high' }), task('b', { title: 'Read' })];
  const [answer] = planActions(tasks, [{ type: 'list', scope: 'open', date: null, query: '', priority: 'high' }], planContext()).summary.answers;
  assert.deepEqual(answer!.tasks.map((t) => t.id), ['a']);
});

test('a miss is reported and changes nothing', () => {
  const plan = run([task('a', { title: 'Milk' })], { type: 'delete', ids: [], query: 'submarine' });
  assert.deepEqual(plan.summary.missed, ['submarine']);
  assert.equal(changedAnything(plan.summary), false);
});

test('actions of one phrase build on each other, and the change set replays to the same list', () => {
  const list = [task('a', { title: 'Milk' })];
  const plan = run(list, draft('Bread'), { type: 'complete', ids: [], query: 'bread' }, { type: 'delete', ids: ['a'], query: '' }, { type: 'list', scope: 'done', date: null, query: '' });
  assert.deepEqual(plan.summary.answers[0]!.tasks.map((t) => t.title), ['Bread']);
  assert.deepEqual(applyChanges(list, plan.changes), plan.tasks);
});
