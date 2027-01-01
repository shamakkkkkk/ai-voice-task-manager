// What the API accepts. Everything that crosses the network is checked here, and only here.
import { z } from 'zod';
import { LOCALES, PRIORITIES } from '../types.ts';
import { isValidDate, isValidTime } from '../dates.ts';
import { LIMITS } from '../limits.ts';
import { cleanRule } from './repeat.ts';

const date = z.string().refine(isValidDate, 'expected YYYY-MM-DD');
const time = z.string().refine(isValidTime, 'expected HH:mm');
const rule = z.string().max(80).refine((s) => cleanRule(s) === s, 'unsupported repeat rule');
const id = z.string().regex(/^[\w-]{1,64}$/);
const stamp = z.int().min(0);

const fields = {
  title: z.string().trim().min(1).max(LIMITS.title),
  notes: z.string().trim().max(LIMITS.notes),
  done: z.boolean(),
  doneAt: stamp.nullable(),
  dueDate: date.nullable(),
  dueTime: time.nullable(),
  priority: z.enum(PRIORITIES),
  tags: z.array(z.string().trim().min(1).max(LIMITS.tag)).max(LIMITS.tags),
  repeat: rule.nullable(),
  repeatFrom: date.nullable(),
};

const TaskSchema = z.strictObject({ id, createdAt: stamp, ...fields });
const TaskPatchSchema = z.strictObject({ id, ...z.object(fields).partial().shape });

const ChangeSetSchema = z.strictObject({
  put: z.array(TaskSchema).max(LIMITS.changes),
  patch: z.array(TaskPatchSchema).max(LIMITS.changes),
  remove: z.array(id).max(LIMITS.tasksPerUser),
});

/** Everything that happened since the last successful sync, oldest first. */
export const SyncSchema = z.strictObject({ changes: z.array(ChangeSetSchema).min(1).max(LIMITS.queue) });

/** Wall-clock context the browser sends with every request that has to know what "tomorrow" is. */
export const ContextSchema = z.object({
  today: date,
  now: time,
  timezone: z.string().max(64).default('UTC'),
  locale: z.enum(LOCALES).default('en'),
});

export const CommandSchema = ContextSchema.extend({
  text: z.string().trim().min(1).max(LIMITS.phrase),
  source: z.enum(['voice', 'text']).default('text'),
  key: z.string().regex(/^[\w-]{8,48}$/).optional(), // names this phrase, see idsFrom()
});

export type RequestContext = z.infer<typeof ContextSchema>;
export type CommandRequest = z.infer<typeof CommandSchema>;
