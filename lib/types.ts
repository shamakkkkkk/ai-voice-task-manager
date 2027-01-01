export const LOCALES = ['en', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];

export const PRIORITIES = ['low', 'normal', 'high'] as const;
export type Priority = (typeof PRIORITIES)[number];

/** The user's wall clock. The server never guesses what "today" means: the browser sends it with every request. */
export interface Clock {
  today: string; // YYYY-MM-DD
  now: string; // HH:mm
}

export interface Task {
  id: string;
  title: string;
  notes: string;
  done: boolean;
  doneAt: number | null;
  createdAt: number;
  dueDate: string | null; // wall-clock date, no time zone
  dueTime: string | null; // HH:mm, only together with a date
  priority: Priority;
  tags: string[];
  repeat: string | null; // see lib/tasks/repeat.ts
  repeatFrom: string | null; // the date the rule counts from, so "monthly on the 31st" survives February
}

export type TaskPatch = { id: string } & Partial<Omit<Task, 'id' | 'createdAt'>>;

/** What has to change to get from one task list to another. Small enough to send, store, replay and invert. */
export interface ChangeSet {
  put: Task[]; // new tasks, or removed ones coming back
  patch: TaskPatch[]; // only the fields that changed
  remove: string[];
}

/** Everything a person can say about a new task. */
export interface Draft {
  title: string;
  notes: string;
  dueDate: string | null;
  dueTime: string | null;
  priority: Priority;
  tags: string[];
  repeat: string | null;
}

export type Scope = 'today' | 'tomorrow' | 'week' | 'overdue' | 'date' | 'open' | 'done';

/** `ids` are the tasks an engine picked; `query` is what the person called them, for "could not find …". */
interface Target {
  ids: string[];
  query: string;
}

/**
 * The one vocabulary of the app. The language model, the offline parser, the live conversation and plain clicks all
 * end up as a list of these, and lib/tasks/plan.ts is the only place that knows what they do.
 */
export type Action =
  | ({ type: 'add' } & Draft)
  | ({ type: 'update'; set: Partial<Draft> } & Target)
  | ({ type: 'complete' | 'reopen' | 'delete' } & Target)
  | { type: 'list'; scope: Scope; date: string | null; query: string; priority?: Priority }
  | { type: 'undo' };
