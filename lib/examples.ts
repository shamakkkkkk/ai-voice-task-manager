// A believable list for people who first want to see what the app looks like with something in it.
import type { Clock, Locale, Task } from './types.ts';
import { parsePhrase } from './nlu/local/index.ts';
import { planActions } from './tasks/plan.ts';
import { addDays } from './dates.ts';

const PHRASES: Record<Locale, string[]> = {
  en: [
    'Call mom at 7pm today', 'Buy groceries this evening #home', 'Send the invoice to Anna today, urgent #work', 'Team meeting tomorrow at 10am #work',
    'Pick up the parcel tomorrow at 6pm', 'Water the plants every Monday and Thursday #home', 'Dentist on Friday at 15:30', 'Pay the rent on the 1st of every month', 'Read the book Kate recommended', 'Learn to make sourdough someday',
  ],
  ru: [
    'Позвонить маме сегодня в 19:00', 'Купить продукты сегодня вечером #дом', 'Отправить счёт Анне сегодня, срочно #работа', 'Встреча с командой завтра в 10:00 #работа',
    'Забрать посылку завтра в 18:00', 'Поливать цветы каждый понедельник и четверг #дом', 'Стоматолог в пятницу в 15:30', 'Платить за квартиру каждое 1 число', 'Прочитать книгу, которую советовала Катя', 'Научиться печь хлеб, не срочно',
  ],
};
const LATE: Record<Locale, string> = { en: 'Renew the library card', ru: 'Продлить читательский билет' };
const DONE: Record<Locale, string> = { en: 'Book the train tickets', ru: 'Купить билеты на поезд' };

export function exampleTasks(locale: Locale, clock: Clock): Task[] {
  let n = 0;
  const ctx = { ...clock, at: Date.now(), newId: () => `example-${++n}` };
  // As if it were morning, so that "today at seven" stays today whenever this is pressed.
  const morning = { today: clock.today, now: '00:01' };
  const { tasks } = planActions([], PHRASES[locale].flatMap((text) => parsePhrase(text, { ...morning, tasks: [] }).actions), { ...ctx, ...morning });
  const blank = { ...tasks[0]!, notes: '', tags: [], dueTime: null, priority: 'normal' as const };
  return [
    ...tasks,
    { ...blank, id: ctx.newId(), title: LATE[locale], dueDate: addDays(clock.today, -2) },
    { ...blank, id: ctx.newId(), title: DONE[locale], dueDate: clock.today, done: true, doneAt: ctx.at },
  ];
}
