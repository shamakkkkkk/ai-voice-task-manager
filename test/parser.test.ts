import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Action, Draft } from '../lib/types.ts';
import { parsePhrase } from '../lib/nlu/local/index.ts';
import { CLOCK, random, task } from './helpers.ts';
import { CASES, SETS } from '../evals/cases.ts';
import { FIXTURES, judge } from '../evals/score.ts';

const LABELLED = SETS.flatMap((set) => Object.values(CASES[set]).flat());

const TASKS = [
  task('milk', { title: 'Купить молоко', dueDate: '2026-09-16' }),
  task('mom', { title: 'Позвонить маме', dueDate: '2026-09-17', dueTime: '19:00' }),
  task('trip', { title: 'Book the hotel', dueDate: '2026-10-20' }),
];
const parse = (text: string) => parsePhrase(text, { ...CLOCK, tasks: TASKS });
const actions = (text: string): Action[] => parse(text).actions;
const adds = (text: string): Draft[] => actions(text).map((a) => {
  assert.equal(a.type, 'add', `"${text}" → ${JSON.stringify(a)}`);
  return a;
});
/** "Title | date | time", one per task. */
const brief = (text: string): string[] => adds(text).map((a) => [a.title, a.dueDate ?? '', a.dueTime ?? ''].join(' | '));

test('every labelled phrase is still understood', () => {
  const failed = LABELLED.filter((c) => judge(c, parsePhrase(c.text, { ...CLOCK, tasks: FIXTURES }).actions));
  assert.deepEqual(failed.map((c) => c.text), []);
});

test('a span of time starts the task and ends up in the notes', () => {
  const [ru] = adds('Совещание с 14:00 до 15:30 в четверг');
  assert.deepEqual([ru!.title, ru!.dueDate, ru!.dueTime, ru!.notes], ['Совещание', '2026-09-17', '14:00', '14:00–15:30']);
  const [en] = adds('Meeting from 9 to 5');
  assert.deepEqual([en!.dueDate, en!.dueTime, en!.notes], ['2026-09-17', '09:00', '09:00–17:00']);
});

test('the task itself hints at morning or evening', () => {
  assert.deepEqual(brief('Ужин в 8'), ['Ужин | 2026-09-16 | 20:00']);
  assert.deepEqual(brief('Поставить будильник на 6:30'), ['Поставить будильник | 2026-09-17 | 06:30']);
  assert.deepEqual(brief('Breakfast with the team tomorrow at 8'), ['Breakfast with the team | 2026-09-17 | 08:00']);
});

test('an hour each means two tasks, and the day named first counts for both', () => {
  assert.deepEqual(brief('Завтра в 9 стоматолог, а в 11 забрать посылку'), ['Стоматолог | 2026-09-17 | 09:00', 'Забрать посылку | 2026-09-17 | 11:00']);
  assert.deepEqual(brief('On Monday call dad and on Tuesday call the bank'), ['Call dad | 2026-09-21 | ', 'Call the bank | 2026-09-22 | ']);
});

test('lists and verb chains stay whole', () => {
  for (const text of ['Купить молоко, хлеб, яйца и сыр', 'Постирать, погладить и убрать бельё', 'Buy milk, eggs and bread']) assert.equal(adds(text).length, 1, text);
});

test('things that only look like dates, times and commands', () => {
  assert.deepEqual(brief('Обновить приложение до версии 2.10'), ['Обновить приложение до версии 2.10 |  | ']);
  assert.deepEqual(brief('Забронировать отель на 3 дня'), ['Забронировать отель на 3 дня |  | ']);
  assert.deepEqual(brief('Turn the heating on'), ['Turn the heating on |  | ']);
  assert.deepEqual(brief('I need to call the bank at 6'), ['Call the bank | 2026-09-16 | 18:00']);
  assert.deepEqual(brief('Удалить старые фото'), ['Удалить старые фото |  | ']);
  assert.deepEqual(brief('read a book tonight'), ['Read a book | 2026-09-16 | 20:00']);
});

test('"everything" means what is due, not next month', () => {
  const [move] = actions('Перенеси всё на завтра');
  assert.ok(move?.type === 'update');
  assert.deepEqual([move.ids, move.set], [['milk'], { dueDate: '2026-09-17' }]);
});

test('undo is its own command, and never costs the whole list', () => {
  for (const text of ['Отмени', 'отмени последнее', 'Отмени всё', 'Нет, отмени', 'Верни как было', 'Undo', 'undo that', 'Cancel that.', 'Undo the last change']) assert.deepEqual(parse(text).actions, [{ type: 'undo' }], text);
  for (const text of ['Отмени стоматолога', 'Отмени всё на сегодня', 'Отменить подписку', 'Верни мусор', 'Cancel the dentist appointment']) assert.notEqual(parse(text).actions[0]!.type, 'undo', text);
});

test('questions about urgent tasks and about tags', () => {
  const ask = (text: string) => parse(text).actions.map((a) => a.type === 'list' && [a.scope, a.priority ?? '', a.query])[0];
  for (const text of ['Покажи срочные дела', 'Что у меня срочного?', 'Что важного?', "What's urgent?", 'Show me what is important', 'Show urgent tasks']) assert.deepEqual(ask(text), ['open', 'high', ''], text);
  assert.deepEqual(ask('Какие срочные дела на сегодня?'), ['today', 'high', '']);
  assert.deepEqual(ask('Покажи дела с меткой дом'), ['open', '', 'дом']);
  assert.deepEqual(ask('Show tasks tagged home'), ['open', '', 'home']);
  for (const text of ['Покажи Анне важные документы', 'Show important documents to Anna']) assert.equal(parse(text).actions[0]!.type, 'add', text);
});

test('one verb can cover several tasks', () => {
  assert.deepEqual(actions('Удали купить молоко и позвонить маме').map((a) => [a.type, 'ids' in a && a.ids]), [['delete', ['milk']], ['delete', ['mom']]]);
});

test('an unmistakable command about an unknown task is a miss, not a new task', () => {
  for (const text of ['Mark the report as important', 'Удали подводную лодку', 'Перенеси подводную лодку на пятницу']) {
    const [action, ...rest] = actions(text);
    assert.ok(action && action.type !== 'add' && 'ids' in action && !action.ids.length && action.query, text);
    assert.equal(rest.length, 0);
  }
});

test('small talk and noise create nothing', () => {
  for (const text of ['привет', 'спасибо большое!', 'hello there', 'ok thanks', '!!!', '   ', '', 'завтра']) assert.deepEqual(actions(text), [], text);
});

test('long dictation becomes a short title with the full text in the notes', () => {
  const [draft] = adds(`Подготовить ${'очень подробное описание проекта '.repeat(12)}завтра`);
  assert.ok(draft!.title.length <= 141 && draft!.title.endsWith('…'));
  assert.ok(draft!.notes.length > 300);
  assert.equal(draft!.dueDate, '2026-09-17');
});

test('spans point at the words the person actually said', () => {
  const text = 'Срочно купить ёлку завтра в 17:45 #дом';
  const said = parse(text).spans.map((s) => [s.kind, text.slice(s.start, s.end)]);
  assert.deepEqual(said, [['priority', 'Срочно'], ['date', 'завтра'], ['time', 'в 17:45'], ['tag', '#дом']]);
});

test('no phrase breaks the parser, and whatever comes out is valid', () => {
  const vocabulary = LABELLED.flatMap((c) => c.text.split(/\s+/)).concat(['«', '…', '👩‍🚀', '99', '0', '31.02', '25:99', '#', '-', '\n', 'ё', 'ⅷ', 'İ', '\u0301']);
  for (let seed = 1; seed <= 3000; seed++) {
    const r = random(seed);
    const text = Array.from({ length: 1 + r.int(12) }, () => r.pick(vocabulary)).join(' ');
    const { actions: list, spans } = parse(text);
    for (const a of list) {
      if (a.type !== 'add') continue;
      assert.ok(a.title.trim() && a.title.length <= 200, text);
      assert.ok(!a.dueTime || (a.dueDate && /^([01]\d|2[0-3]):[0-5]\d$/.test(a.dueTime)), `${text} → ${a.dueDate} ${a.dueTime}`);
      assert.ok(!a.dueDate || a.dueDate >= '2026-09-01', `${text} → ${a.dueDate}`);
    }
    for (const s of spans) assert.ok(s.start >= 0 && s.end <= text.length && s.start < s.end, text);
  }
});
