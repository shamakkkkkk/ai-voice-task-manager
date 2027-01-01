import type { Rule } from '../tasks/repeat.ts';
import type { Strings } from './en.ts';

/** 1 дело, 2 дела, 5 дел */
const plural = (n: number, one: string, few: string, many: string): string => {
  const tens = Math.abs(n) % 100;
  const ones = tens % 10;
  if (tens > 10 && tens < 20) return many;
  return ones === 1 ? one : ones > 1 && ones < 5 ? few : many;
};
const tasks = (n: number): string => `${n} ${plural(n, 'дело', 'дела', 'дел')}`;

const EVERY_DAY_OF_WEEK = ['каждое воскресенье', 'каждый понедельник', 'каждый вторник', 'каждую среду', 'каждый четверг', 'каждую пятницу', 'каждую субботу'];
const ON_DAYS = ['воскресеньям', 'понедельникам', 'вторникам', 'средам', 'четвергам', 'пятницам', 'субботам'];
const list = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} и ${words.at(-1)}`);

function repeats({ freq, interval, days }: Rule): string {
  if (freq === 'WEEKLY' && days.length) {
    const which = days.join() === '1,2,3,4,5' ? 'по будням' : days.join() === '6,0' ? 'по выходным' : days.length === 1 && interval === 1 ? EVERY_DAY_OF_WEEK[days[0]!]! : `по ${list(days.map((d) => ON_DAYS[d]!))}`;
    return interval > 1 ? `раз в ${interval} ${plural(interval, 'неделю', 'недели', 'недель')} ${which}` : which;
  }
  if (interval === 1) return { DAILY: 'каждый день', WEEKLY: 'каждую неделю', MONTHLY: 'каждый месяц', YEARLY: 'каждый год' }[freq];
  const unit = { DAILY: ['день', 'дня', 'дней'], WEEKLY: ['неделю', 'недели', 'недель'], MONTHLY: ['месяц', 'месяца', 'месяцев'], YEARLY: ['год', 'года', 'лет'] }[freq] as [string, string, string];
  return `раз в ${interval} ${plural(interval, ...unit)}`;
}

export const ru: Strings = {
  title: 'AI Voice Task Manager',
  description: 'Скажите, что нужно сделать, и дело окажется в списке с датой, временем и важностью. Бесплатно, без регистрации, работает без интернета.',
  intl: 'ru-RU',
  speech: 'ru-RU',
  weekStart: ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'],

  recorder: 'Диктофон',
  mode: 'Как говорить',
  modes: { phrase: 'Быстрый ввод', talk: 'Разговор' },
  status: {
    idle: 'Нажмите и говорите',
    idleTalk: 'Нажмите, чтобы начать разговор',
    listening: 'Слушаю',
    thinking: 'Разбираю фразу',
    connecting: 'Готовлюсь',
    speaking: 'Отвечаю',
    ready: 'Говорите, я слушаю',
  },
  holdSpace: 'или удерживайте пробел',
  pressSpace: 'или нажмите пробел',
  finish: 'Нажмите, когда закончите',
  stop: 'Нажмите, чтобы остановить',
  hangUp: 'Нажмите, чтобы закончить разговор',
  forExample: 'Например',
  goAhead: 'Говорите…',
  examples: [
    'Напомни позвонить маме завтра в 5 вечера',
    'В пятницу в 3 отправить отчёт и ещё записаться к врачу',
    'Поливать цветы каждый понедельник и четверг',
    'Купить продукты сегодня вечером, срочно #дом',
    'Перенеси всё с сегодня на завтра',
  ],
  placeholder: 'Или напишите здесь',
  send: 'Отправить',
  close: 'Закрыть',

  did: { added: 'Записано', updated: 'Изменено', completed: 'Сделано', reopened: 'Снова в списке', deleted: 'Удалено', upcoming: 'Следующий раз', missed: 'Не нашлось' },
  nothingFound: 'В этой фразе нет дела. Скажите, например: «купить хлеб завтра в шесть».',
  nothingHeard: 'Ничего не слышно. Нажмите и скажите ещё раз.',
  unknownTask: 'это дело',
  undo: 'Отменить',
  undone: 'Отменено',
  nothingToUndo: 'Отменять нечего',

  say: {
    added: (n, what) => (n === 1 ? `Записано: ${what}` : `${plural(n, 'Записано', 'Записаны', 'Записано')} ${tasks(n)}`),
    updated: (n, what) => (n === 1 ? `Изменено: ${what}` : `${plural(n, 'Изменено', 'Изменены', 'Изменено')} ${tasks(n)}`),
    completed: (n, what) => (n === 1 ? `Сделано: ${what}` : `${plural(n, 'Сделано', 'Сделаны', 'Сделано')} ${tasks(n)}`),
    reopened: (n, what) => (n === 1 ? `Снова в списке: ${what}` : `Снова в списке: ${tasks(n)}`),
    deleted: (n, what) => (n === 1 ? `Удалено: ${what}` : `${plural(n, 'Удалено', 'Удалены', 'Удалено')} ${tasks(n)}`),
    upcoming: (when) => `Следующий раз ${when}`,
    missed: (what) => (what ? `Не нашлось: «${what}»` : 'Непонятно, о каком деле речь'),
    answer: (n, where) => (n ? `${where}: ${tasks(n)}` : `${where}: ничего`),
    more: (n) => `и ещё ${n}`,
  },
  scope: { today: 'Сегодня', tomorrow: 'Завтра', week: 'На этой неделе', overdue: 'Просрочено', open: 'В списке', done: 'Сделано', found: 'Нашлось' },

  day: { today: 'сегодня', tomorrow: 'завтра', yesterday: 'вчера', at: (day, time) => `${day} в ${time}`, on: (day) => day },
  repeats,

  board: 'Дела',
  summary: (today, overdue, done) => [today ? `${tasks(today)} на сегодня` : done ? 'На сегодня всё сделано' : 'На сегодня ничего нет', ...(overdue ? [`${overdue}\u00a0${plural(overdue, 'просрочено', 'просрочены', 'просрочено')}`] : [])].join(', '),
  groups: { overdue: 'Просрочено', today: 'Сегодня', tomorrow: 'Завтра', week: 'На этой неделе', later: 'Позже', someday: 'Без даты' },
  high: 'Срочно',
  low: 'Не к спеху',
  days: 'Ближайшие семь дней',
  count: tasks,
  search: 'Поиск',
  clearSearch: 'Очистить поиск',
  showAll: 'Показать всё',
  noMatches: 'Ничего не нашлось.',
  emptyDay: 'На этот день ничего не запланировано.',
  emptyTitle: 'Список пуст',
  emptyText: 'Скажите первое дело или напишите его. Дата, время и важность возьмутся прямо из фразы.',
  fillExamples: 'Заполнить список примерами',
  allDone: 'Всё сделано',
  doneTitle: 'Сделано',
  clearDone: 'Очистить',
  complete: (title) => `Сделано: ${title}`,
  reopen: (title) => `Вернуть в список: ${title}`,
  add: 'Новое дело',
  toTomorrow: 'Перенести на завтра',
  toToday: 'Перенести на сегодня',
  remove: 'Удалить',

  editor: {
    newTask: 'Новое дело', task: 'Дело', title: 'Что сделать', notes: 'Заметки', date: 'Дата', time: 'Время', repeat: 'Повторять', priority: 'Важность', tags: 'Метки',
    tagsHint: 'Разделяйте метки пробелами',
    save: 'Сохранить', noDate: 'Без даты', more: 'Дополнительно',
    quick: { today: 'Сегодня', tomorrow: 'Завтра' },
    repeatOptions: { never: 'Никогда', daily: 'Каждый день', weekly: 'Каждую неделю', monthly: 'Каждый месяц', yearly: 'Каждый год' },
    onDays: 'По этим дням',
    priorities: { low: 'Не к спеху', normal: 'Обычная', high: 'Срочно' },
  },

  menu: {
    open: 'Настройки', language: 'Язык', theme: 'Оформление', themes: { auto: 'Авто', light: 'Светлое', dark: 'Тёмное' },
    speak: 'Отвечать голосом', speakHint: 'Когда вы говорите вслух',
    device: 'Список живёт в этом браузере. Регистрация не нужна.',
    export: 'Скачать мои данные', erase: 'Удалить все мои данные', eraseSure: 'Удалить все дела и фразы навсегда? Отменить это нельзя.', eraseYes: 'Удалить всё', erased: 'Всё удалено',
  },

  net: {
    offline: (n) => (n ? `Нет сети. ${n} ${plural(n, 'изменение сохранится', 'изменения сохранятся', 'изменений сохранятся')}, когда она появится.` : 'Нет сети. Приложение продолжает работать.'),
    rejected: 'Сервер не принял последнее изменение, оно отменено.',
    full: 'Список заполнен. Сначала уберите часть сделанных дел.',
    failed: 'Что-то пошло не так. Попробуйте ещё раз.',
    slow: 'Слишком много запросов. Подождите минуту.',
    noVoice: 'Голос сейчас недоступен. Напишите дело текстом или попробуйте через минуту.',
    temporary: 'У этой копии нет постоянной базы: дела пропадут при перезапуске сервера. Укажите DATABASE_URL.',
  },
  mic: {
    blocked: 'Микрофон запрещён. Разрешите его для этого сайта в настройках браузера.',
    missing: 'Микрофон не найден. Подключите его или напишите дело текстом.',
    unsupported: 'Этот браузер не распознаёт речь. Напишите дело текстом или откройте приложение в Chrome, Edge или Safari.',
    network: 'Для распознавания речи нужен интернет. Дело можно написать текстом.',
    service: 'Распознавание речи в этом браузере не отвечает. Напишите дело текстом или попробуйте Chrome, Edge или Safari.',
    failed: 'Не получилось распознать. Попробуйте ещё раз или напишите текстом.',
    insecure: 'Микрофон работает только по HTTPS или на localhost.',
  },
  talk: {
    hello: 'Что записать?',
    again: 'Что-нибудь ещё?',
    bye: 'До встречи.',
    lost: 'Связь прервалась. Нажмите, чтобы начать заново.',
    basic: 'Живой голос сейчас недоступен, говорим по очереди.',
  },
};
