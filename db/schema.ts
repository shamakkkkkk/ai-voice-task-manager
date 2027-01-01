// Tables as Drizzle sees them. The SQL that creates them lives in migrate.ts; a test keeps the two in step.
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { Priority } from '../lib/types.ts';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  createdAt: integer('created_at').notNull(),
});

export const tasks = sqliteTable(
  'tasks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    notes: text('notes').notNull().default(''),
    done: integer('done', { mode: 'boolean' }).notNull().default(false),
    doneAt: integer('done_at'),
    createdAt: integer('created_at').notNull(),
    dueDate: text('due_date'), // YYYY-MM-DD on the user's own calendar
    dueTime: text('due_time'), // HH:mm
    priority: text('priority').$type<Priority>().notNull().default('normal'),
    tags: text('tags', { mode: 'json' }).$type<string[]>().notNull().default([]),
    repeat: text('repeat'), // lib/tasks/repeat.ts
    repeatFrom: text('repeat_from'),
  },
  (t) => [index('tasks_user_idx').on(t.userId)],
);

/** What was said and which engine understood it. People can download or erase it from the settings menu. */
export const commands = sqliteTable(
  'commands',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    source: text('source').notNull(), // voice | text | live
    engine: text('engine').notNull(), // gemini | local
    model: text('model'),
    ms: integer('ms'),
    actions: integer('actions').notNull().default(0),
    createdAt: integer('created_at').notNull(),
  },
  (t) => [index('commands_user_idx').on(t.userId, t.createdAt)],
);

/** Odds and ends of the installation itself, such as the daily heartbeat. */
export const meta = sqliteTable('_meta', { key: text('key').notNull(), value: text('value').notNull() }, (t) => [primaryKey({ columns: [t.key] })]);
