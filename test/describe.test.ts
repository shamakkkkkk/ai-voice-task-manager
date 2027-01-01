import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, type Strings } from '../lib/i18n/index.ts';
import { dueText, repeatText, sentences } from '../lib/describe.ts';
import { parsePhrase } from '../lib/nlu/local/index.ts';
import { planActions } from '../lib/tasks/plan.ts';
import { CLOCK, planContext, task } from './helpers.ts';

const { en, ru } = STRINGS;
const TASKS = [
  task('milk', { title: 'Купить молоко', dueDate: '2026-09-16' }),
  task('mom', { title: 'Call mom', dueDate: '2026-09-17', dueTime: '17:00' }),
  task('rent', { title: 'Pay rent', dueDate: '2026-09-16', repeat: 'FREQ=MONTHLY', repeatFrom: '2026-09-16' }),
];
const say = (text: string, s: Strings) =>
  sentences(planActions(TASKS, parsePhrase(text, { ...CLOCK, tasks: TASKS }).actions, planContext()).summary, CLOCK.today, s).map((x) => x.replace(/[\u00a0\u202f]/g, ' '));

test('dates and times read the way people say them', () => {
  const due = (dueDate: string | null, dueTime: string | null, s: Strings) => dueText({ dueDate, dueTime }, CLOCK.today, s).replace(/[\u00a0\u202f]/g, ' ');
  assert.deepEqual([due(null, null, en), due('2026-09-16', null, en), due('2026-09-17', '17:00', en), due('2026-09-18', '09:30', en)], ['', 'today', 'tomorrow at 5 PM', 'Fri, Sep 18 at 9:30 AM']);
  assert.deepEqual([due('2026-09-15', null, ru), due('2026-09-17', '17:00', ru), due('2027-01-02', null, ru), due('2027-02-06', null, ru)], ['вчера', 'завтра в 17:00', 'сб, 2 янв.', 'сб, 6 февр. 2027 г.']);
});

test('repeat rules in words', () => {
  const both = (rule: string) => [repeatText(rule, en), repeatText(rule, ru)];
  assert.deepEqual(both('FREQ=DAILY'), ['every day', 'каждый день']);
  assert.deepEqual(both('FREQ=WEEKLY;BYDAY=WE'), ['every Wednesday', 'каждую среду']);
  assert.deepEqual(both('FREQ=WEEKLY;BYDAY=TU,TH'), ['every Tuesday and Thursday', 'по вторникам и четвергам']);
  assert.deepEqual(both('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'), ['every weekday', 'по будням']);
  assert.deepEqual(both('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR'), ['every 2 weeks on Friday', 'раз в 2 недели по пятницам']);
  assert.deepEqual(both('FREQ=WEEKLY;INTERVAL=2;BYDAY=SA,SU'), ['every 2 weeks on weekends', 'раз в 2 недели по выходным']);
  assert.deepEqual(both('FREQ=MONTHLY;INTERVAL=3'), ['every 3 months', 'раз в 3 месяца']);
  assert.deepEqual(both('nonsense'), ['', '']);
});

test('what was done, in one sentence each', () => {
  assert.deepEqual(say('Buy bread tomorrow at six', en), ['Added: Buy bread, tomorrow at 6 PM']);
  assert.deepEqual(say('Купить хлеб и позвонить бабушке', ru), ['Записаны 2 дела']);
  assert.deepEqual(say('I paid the rent', en), ['Done: Pay rent', 'Next time Friday, October 16']);
  assert.deepEqual(say('Удали подводную лодку', ru), ['Не нашлось: «подводную лодку»']);
});

test('answers name the first few tasks', () => {
  assert.deepEqual(say('Что на сегодня?', ru), ['Сегодня: 2 дела. Купить молоко; Pay rent']);
  assert.deepEqual(say("What's on tomorrow?", en), ['Tomorrow: 1 task. Call mom, 5 PM']);
  assert.deepEqual(say("What's overdue?", en), ['Overdue: nothing']);
});

test('both languages have the same texts', () => {
  const shape = (o: object, path = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? shape(v as object, `${path}${k}.`) : [`${path}${k}:${typeof v}`]));
  assert.deepEqual(shape(ru), shape(en));
});
