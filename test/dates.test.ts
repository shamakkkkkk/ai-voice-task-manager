import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addDays, addMinutes, addMonths, compareDue, dayOfWeek, diffDays, endOfMonth, isOverdue, isValidDate, isValidTime,
  localClock, nextWeekday, startOfWeek, weekdayNextWeek,
} from '../lib/dates.ts';

const clock = { today: '2026-09-16', now: '14:20' }; // a Wednesday

test('only real dates and times are valid', () => {
  assert.ok(isValidDate('2028-02-29'));
  for (const bad of ['2026-02-29', '2026-13-01', '2026-1-1', '', null, 20260101]) assert.equal(isValidDate(bad), false, String(bad));
  assert.ok(isValidTime('23:59'));
  for (const bad of ['24:00', '7:00', '12:60', null]) assert.equal(isValidTime(bad), false, String(bad));
});

test('day arithmetic crosses months, years and daylight saving', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(diffDays('2026-11-02', '2026-10-31'), 2); // clocks change in between
});

test('months keep the day, or end on the last one', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28');
  assert.equal(addMonths('2026-10-15', 4), '2027-02-15');
  assert.equal(endOfMonth('2028-02-10'), '2028-02-29');
});

test('weeks start on Monday', () => {
  assert.equal(dayOfWeek('2026-09-16'), 3);
  assert.equal(startOfWeek('2026-09-20'), '2026-09-14'); // Sunday belongs to the week that began on the 14th
  assert.equal(nextWeekday(clock.today, 3), '2026-09-23'); // "on Wednesday" said on a Wednesday
  assert.equal(weekdayNextWeek('2026-09-20', 1), '2026-09-21');
});

test('minutes roll over midnight', () => {
  assert.deepEqual(addMinutes({ today: '2026-12-31', now: '23:50' }, 20), { date: '2027-01-01', time: '00:10' });
});

test('the browser clock is read in the local zone', () => {
  assert.deepEqual(localClock(new Date(2026, 0, 5, 7, 3)), { today: '2026-01-05', now: '07:03' });
});

test('a timed task is late after its minute, an all-day task after its day', () => {
  assert.equal(isOverdue({ dueDate: clock.today, dueTime: '14:19' }, clock), true);
  assert.equal(isOverdue({ dueDate: clock.today, dueTime: '14:20' }, clock), false);
  assert.equal(isOverdue({ dueDate: clock.today, dueTime: null }, clock), false);
  assert.equal(isOverdue({ dueDate: '2026-09-15', dueTime: null }, clock), true);
  assert.equal(isOverdue({ dueDate: '2026-09-15', dueTime: null, done: true }, clock), false);
});

test('sorting: by date, then time, all-day after timed, undated last', () => {
  const rows = [
    { dueDate: null, dueTime: null },
    { dueDate: '2026-09-16', dueTime: null },
    { dueDate: '2026-09-17', dueTime: '08:00' },
    { dueDate: '2026-09-16', dueTime: '10:00' },
  ];
  assert.deepEqual([...rows].sort(compareDue), [rows[3], rows[1], rows[2], rows[0]]);
});
