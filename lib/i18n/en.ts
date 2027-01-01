import type { Rule } from '../tasks/repeat.ts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const list = (words: string[]): string => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const tasks = (n: number): string => `${n} ${n === 1 ? 'task' : 'tasks'}`;

function repeats({ freq, interval, days }: Rule): string {
  if (freq === 'WEEKLY' && days.length) {
    const workdays = days.join() === '1,2,3,4,5';
    const weekend = days.join() === '6,0';
    const which = workdays ? 'weekday' : weekend ? 'weekend' : list(days.map((d) => DAYS[d]!));
    return interval > 1 ? `every ${interval} weeks on ${which}` : `every ${which}`;
  }
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month', YEARLY: 'year' }[freq];
  return interval > 1 ? `every ${interval} ${unit}s` : `every ${unit}`;
}

export const en = {
  title: 'AI Voice Task Manager',
  description: 'Say what you have to do, and it lands on your list with a date, a time and a priority. Free, no sign-up, works offline.',
  intl: 'en-US',
  speech: 'en-US',
  weekStart: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],

  recorder: 'Voice recorder',
  mode: 'How to talk',
  modes: { phrase: 'Quick add', talk: 'Conversation' },
  status: {
    idle: 'Tap and speak',
    idleTalk: 'Tap to start a conversation',
    listening: 'Listening',
    thinking: 'Working it out',
    connecting: 'Getting ready',
    speaking: 'Answering',
    ready: 'Go ahead, I am listening',
  },
  holdSpace: 'or hold Space',
  pressSpace: 'or press Space',
  finish: 'Tap when you are done',
  stop: 'Tap to stop',
  hangUp: 'Tap to hang up',
  forExample: 'For example',
  goAhead: 'Go ahead…',
  examples: [
    'Remind me to call mom tomorrow at 5pm',
    'Send the report on Friday at 3 and book a dentist visit',
    'Water the plants every Monday and Thursday',
    'Buy groceries tonight, urgent #home',
    'Move everything from today to tomorrow',
  ],
  placeholder: 'Or type it here',
  send: 'Send',
  close: 'Close',

  did: { added: 'Added', updated: 'Changed', completed: 'Done', reopened: 'Back on the list', deleted: 'Deleted', upcoming: 'Next time', missed: 'Not found' },
  nothingFound: 'No task in that phrase. Try “buy bread tomorrow at six”.',
  nothingHeard: 'I did not hear anything. Tap and say it again.',
  unknownTask: 'that task',
  undo: 'Undo',
  undone: 'Undone',
  nothingToUndo: 'There is nothing to undo',

  say: {
    added: (n: number, what: string) => (n === 1 ? `Added: ${what}` : `Added ${tasks(n)}`),
    updated: (n: number, what: string) => (n === 1 ? `Changed: ${what}` : `Changed ${tasks(n)}`),
    completed: (n: number, what: string) => (n === 1 ? `Done: ${what}` : `${tasks(n)} done`),
    reopened: (n: number, what: string) => (n === 1 ? `Back on the list: ${what}` : `${tasks(n)} back on the list`),
    deleted: (n: number, what: string) => (n === 1 ? `Deleted: ${what}` : `Deleted ${tasks(n)}`),
    upcoming: (when: string) => `Next time ${when}`,
    missed: (what: string) => (what ? `I could not find “${what}”` : 'I am not sure which task you mean'),
    answer: (n: number, where: string) => (n ? `${where}: ${tasks(n)}` : `${where}: nothing`),
    more: (n: number) => `and ${n} more`,
  },
  scope: { today: 'Today', tomorrow: 'Tomorrow', week: 'This week', overdue: 'Overdue', open: 'On the list', done: 'Finished', found: 'Found' },

  day: { today: 'today', tomorrow: 'tomorrow', yesterday: 'yesterday', at: (day: string, time: string) => `${day} at ${time}`, on: (day: string) => `on ${day}` },
  repeats,

  board: 'Tasks',
  summary: (today: number, overdue: number, done: number) =>
    [today ? `${tasks(today)} for today` : done ? 'All done for today' : 'Nothing planned for today', ...(overdue ? [`${overdue}\u00a0overdue`] : [])].join(', '),
  groups: { overdue: 'Overdue', today: 'Today', tomorrow: 'Tomorrow', week: 'This week', later: 'Later', someday: 'No date' },
  high: 'Urgent',
  low: 'No rush',
  days: 'Next seven days',
  count: tasks,
  search: 'Search',
  clearSearch: 'Clear search',
  showAll: 'Show all',
  noMatches: 'Nothing matches.',
  emptyDay: 'Nothing planned for this day.',
  emptyTitle: 'The list is empty',
  emptyText: 'Say your first task or type it. A date, a time and a priority are picked up from the phrase.',
  fillExamples: 'Fill the list with examples',
  allDone: 'Everything is done',
  doneTitle: 'Finished',
  clearDone: 'Clear',
  complete: (title: string) => `Mark as done: ${title}`,
  reopen: (title: string) => `Put back: ${title}`,
  add: 'New task',
  toTomorrow: 'Move to tomorrow',
  toToday: 'Move to today',
  remove: 'Delete',

  editor: {
    newTask: 'New task', task: 'Task', title: 'What to do', notes: 'Notes', date: 'Date', time: 'Time', repeat: 'Repeat', priority: 'Priority', tags: 'Tags',
    tagsHint: 'Separate tags with spaces',
    save: 'Save', noDate: 'No date', more: 'More options',
    quick: { today: 'Today', tomorrow: 'Tomorrow' },
    repeatOptions: { never: 'Never', daily: 'Every day', weekly: 'Every week', monthly: 'Every month', yearly: 'Every year' },
    onDays: 'On these days',
    priorities: { low: 'No rush', normal: 'Normal', high: 'Urgent' },
  },

  menu: {
    open: 'Settings', language: 'Language', theme: 'Appearance', themes: { auto: 'Auto', light: 'Light', dark: 'Dark' },
    speak: 'Answer out loud', speakHint: 'When you use your voice',
    device: 'Tasks belong to this browser. No account needed.',
    export: 'Download my data', erase: 'Delete all my data', eraseSure: 'Delete every task and phrase for good? This cannot be undone.', eraseYes: 'Delete everything', erased: 'Everything is deleted',
  },

  net: {
    offline: (n: number) => (n ? `Offline. ${n} ${n === 1 ? 'change' : 'changes'} will be saved when you are back.` : 'Offline. The app keeps working.'),
    rejected: 'The server did not accept the last change, so it was taken back.',
    full: 'The list is full. Clear some finished tasks first.',
    failed: 'Something went wrong. Try again.',
    slow: 'Too many requests. Wait a minute.',
    noVoice: 'Voice is not available right now. Type the task, or try again in a minute.',
    temporary: 'This copy has no permanent database: tasks disappear when the server restarts. Set DATABASE_URL.',
  },
  mic: {
    blocked: 'The microphone is blocked. Allow it for this site in the browser settings.',
    missing: 'No microphone found. Connect one or type the task.',
    unsupported: 'This browser cannot recognise speech. Type the task, or open the app in Chrome, Edge or Safari.',
    network: 'Speech recognition needs an internet connection. You can type the task.',
    service: 'The speech recognition of this browser does not answer. Type the task, or try Chrome, Edge or Safari.',
    failed: 'Could not recognise that. Try once more or type it.',
    insecure: 'The microphone only works over HTTPS or on localhost.',
  },
  talk: {
    hello: 'What should I put on the list?',
    again: 'Anything else?',
    bye: 'Goodbye.',
    lost: 'The connection was lost. Tap to start again.',
    basic: 'Live voice is not available right now, so we take turns.',
  },
};

/** Function parameters are widened so that every language fits the same type. */
type Widen<T> = T extends string ? string : T extends (...args: infer A) => infer R ? (...args: A) => R : { [K in keyof T]: Widen<T[K]> };
export type Strings = Widen<typeof en>;
