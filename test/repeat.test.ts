import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanRule, firstOccurrence, nextOccurrence, parseRule } from '../lib/tasks/repeat.ts';

const next = (rule: string, from: string, after: string) => nextOccurrence(parseRule(rule)!, from, after);

test('rules are read leniently and stored in one canonical form', () => {
  assert.equal(cleanRule('RRULE:FREQ=WEEKLY;BYDAY=TH,TU;COUNT=5'), 'FREQ=WEEKLY;BYDAY=TU,TH');
  assert.equal(cleanRule('freq=weekly;byday=mo,tu,we,th,fr,sa,su'), 'FREQ=DAILY');
  assert.equal(cleanRule('FREQ=DAILY;INTERVAL=0'), 'FREQ=DAILY');
  for (const bad of ['', null, 'every day', 'FREQ=HOURLY']) assert.equal(cleanRule(bad), null, String(bad));
});

test('simple rules', () => {
  assert.equal(next('FREQ=DAILY', '2026-09-16', '2026-09-16'), '2026-09-17');
  assert.equal(next('FREQ=DAILY;INTERVAL=3', '2026-09-01', '2026-09-16'), '2026-09-19');
  assert.equal(next('FREQ=WEEKLY;INTERVAL=2', '2026-09-02', '2026-09-16'), '2026-09-30');
  assert.equal(next('FREQ=YEARLY', '2028-02-29', '2028-02-29'), '2029-02-28');
});

test('weekday rules', () => {
  assert.equal(next('FREQ=WEEKLY;BYDAY=TU,TH', '2026-09-15', '2026-09-16'), '2026-09-17');
  assert.equal(next('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', '2026-09-18', '2026-09-18'), '2026-09-21');
  assert.equal(next('FREQ=WEEKLY;INTERVAL=2;BYDAY=FR', '2026-09-18', '2026-09-18'), '2026-10-02');
});

test('the 31st survives February', () => {
  assert.equal(next('FREQ=MONTHLY', '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(next('FREQ=MONTHLY', '2026-01-31', '2026-02-28'), '2026-03-31');
});

test('a task ignored for months jumps to the next round ahead, not through every missed one', () => {
  assert.equal(next('FREQ=DAILY', '2026-01-01', '2026-09-16'), '2026-09-17');
  assert.equal(next('FREQ=MONTHLY', '2025-03-05', '2026-09-16'), '2026-10-05');
});

test('the next occurrence is always after both the start and the given day', () => {
  const rules = ['FREQ=DAILY;INTERVAL=2', 'FREQ=WEEKLY', 'FREQ=WEEKLY;INTERVAL=3;BYDAY=MO,SA', 'FREQ=MONTHLY;INTERVAL=2', 'FREQ=YEARLY'];
  for (const rule of rules)
    for (const from of ['2026-01-31', '2026-02-28', '2028-02-29', '2026-12-31'])
      for (const after of ['2026-01-31', '2026-03-01', '2027-06-15', '2028-02-29']) {
        const day = next(rule, from, after);
        assert.ok(day > after && day >= from, `${rule} from ${from} after ${after} → ${day}`);
      }
});

test('a rule without a date starts on its first matching day', () => {
  assert.equal(firstOccurrence(parseRule('FREQ=WEEKLY;BYDAY=FR')!, '2026-09-16'), '2026-09-18');
  assert.equal(firstOccurrence(parseRule('FREQ=DAILY')!, '2026-09-16'), '2026-09-16');
});
