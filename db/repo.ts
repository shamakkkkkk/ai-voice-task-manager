// The only file that talks to the database.
import { and, asc, count, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { BatchItem } from 'drizzle-orm/batch';
import type { ChangeSet, Task } from '../lib/types.ts';
import { getDb, type Db } from './client.ts';
import { commands, meta, tasks, users } from './schema.ts';

export interface PhraseLog {
  text: string;
  source: 'voice' | 'text';
  engine: string;
  model: string | null;
  ms: number;
  actions: number;
}

const COLUMNS = {
  id: tasks.id, title: tasks.title, notes: tasks.notes, done: tasks.done, doneAt: tasks.doneAt, createdAt: tasks.createdAt,
  dueDate: tasks.dueDate, dueTime: tasks.dueTime, priority: tasks.priority, tags: tasks.tags, repeat: tasks.repeat, repeatFrom: tasks.repeatFrom,
};

/** On conflict take the new values. */
const incoming = Object.fromEntries(
  Object.entries(COLUMNS).filter(([key]) => key !== 'id').map(([key, column]) => [key, sql.raw(`excluded.${column.name}`)]),
);

function* chunks<T>(list: readonly T[], size: number): Generator<T[]> {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}

export type Repo = ReturnType<typeof createRepo>;

export function createRepo(db: Db) {
  const own = (userId: string) => db.select(COLUMNS).from(tasks).where(eq(tasks.userId, userId)).orderBy(asc(tasks.createdAt), asc(tasks.id));

  return {
    tasks: (userId: string): Promise<Task[]> => own(userId),

    async countTasks(userId: string): Promise<number> {
      const [row] = await db.select({ n: count() }).from(tasks).where(eq(tasks.userId, userId));
      return row?.n ?? 0;
    },

    /**
     * Applies change sets in order, all or nothing, and returns the list as it is afterwards. Every statement is scoped
     * to the user and safe to repeat, so a client that lost the connection halfway can simply send the same thing again.
     */
    async commit(userId: string, changes: readonly ChangeSet[], log?: PhraseLog): Promise<Task[]> {
      const mine = eq(tasks.userId, userId);
      const work: BatchItem<'sqlite'>[] = [];
      for (const { remove, put, patch } of changes) {
        for (const ids of chunks(remove, 200)) work.push(db.delete(tasks).where(and(mine, inArray(tasks.id, ids))));
        for (const rows of chunks(put, 50)) {
          // The guard keeps a guessed id from overwriting somebody else's task.
          work.push(db.insert(tasks).values(rows.map((t) => ({ ...t, userId }))).onConflictDoUpdate({ target: tasks.id, set: incoming, setWhere: mine }));
        }
        for (const { id, ...fields } of patch) {
          if (Object.keys(fields).length) work.push(db.update(tasks).set(fields).where(and(mine, eq(tasks.id, id))));
        }
      }
      if (log) work.push(db.insert(commands).values({ ...log, userId, createdAt: Date.now() }));
      if (!work.length) return own(userId);

      const register = db.insert(users).values({ id: userId, createdAt: Date.now() }).onConflictDoNothing();
      const results: unknown[] = await db.batch([register, ...work, own(userId)]);
      return results.at(-1) as Task[];
    },

    async phrases(userId: string) {
      const { text, source, engine, createdAt } = commands;
      return db.select({ text, source, engine, createdAt }).from(commands).where(eq(commands.userId, userId)).orderBy(desc(createdAt)).limit(5000);
    },

    async forget(userId: string): Promise<void> {
      await db.batch([
        db.delete(commands).where(eq(commands.userId, userId)),
        db.delete(tasks).where(eq(tasks.userId, userId)),
        db.delete(users).where(eq(users.id, userId)),
      ]);
    },

    /** Free Turso databases are archived when nobody touches them for ten days. One write a day keeps ours awake. */
    async heartbeat(now: number, keepPhrasesDays: number | null): Promise<void> {
      const beat = db.insert(meta).values({ key: 'heartbeat', value: String(now) }).onConflictDoUpdate({ target: meta.key, set: { value: String(now) } });
      if (keepPhrasesDays === null) await beat;
      else await db.batch([beat, db.delete(commands).where(lt(commands.createdAt, now - keepPhrasesDays * 86_400_000))]);
    },

    /** When the daily job ran last, or null when it never has. */
    async lastHeartbeat(): Promise<number | null> {
      const [row] = await db.select({ value: meta.value }).from(meta).where(eq(meta.key, 'heartbeat'));
      return row ? Number(row.value) : null;
    },
  };
}

export const getRepo = async (): Promise<Repo> => createRepo(await getDb());
