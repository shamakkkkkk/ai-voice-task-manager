// A deliberately tiny migration runner. It runs on the first request after a deploy, so there is no manual step to
// forget, and it upgrades databases created by the first version of the app in place.
import type { Client } from '@libsql/client';

interface Migration {
  id: number;
  name: string;
  sql: string[];
}

/** Append only. An id that has shipped never changes its meaning. */
export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'initial tables', // IF NOT EXISTS: version 1 of the app created these without keeping track
    sql: [
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        created_at INTEGER NOT NULL
      )`,
      `CREATE TABLE IF NOT EXISTS tasks (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        done_at INTEGER,
        created_at INTEGER NOT NULL,
        due_date TEXT,
        due_time TEXT,
        priority TEXT NOT NULL DEFAULT 'normal',
        tags TEXT NOT NULL DEFAULT '[]'
      )`,
      'CREATE INDEX IF NOT EXISTS tasks_user_idx ON tasks (user_id)',
      `CREATE TABLE IF NOT EXISTS commands (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        source TEXT NOT NULL,
        engine TEXT NOT NULL,
        model TEXT,
        ms INTEGER,
        actions INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      )`,
      'CREATE INDEX IF NOT EXISTS commands_user_idx ON commands (user_id, created_at)',
    ],
  },
  {
    id: 2,
    name: 'notes and repeating tasks',
    sql: [
      "ALTER TABLE tasks ADD COLUMN notes TEXT NOT NULL DEFAULT ''",
      'ALTER TABLE tasks ADD COLUMN repeat TEXT',
      'ALTER TABLE tasks ADD COLUMN repeat_from TEXT',
    ],
  },
  {
    id: 3,
    name: 'heartbeat',
    sql: ['CREATE TABLE _meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)'],
  },
];

const applied = async (client: Client): Promise<Set<number>> =>
  new Set((await client.execute('SELECT id FROM _migrations')).rows.map((r) => Number(r.id)));

export async function migrate(client: Client): Promise<void> {
  // One round trip when there is nothing to do, which is every cold start but the first.
  const done = await applied(client).catch(async () => {
    await client.execute('CREATE TABLE IF NOT EXISTS _migrations (id INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at INTEGER NOT NULL)');
    return applied(client);
  });

  for (const { id, name, sql } of MIGRATIONS) {
    if (done.has(id)) continue;
    try {
      // The id goes in first and everything shares one transaction. When two servers start at the same moment, the
      // second insert fails and its half of the work is rolled back.
      await client.batch([{ sql: 'INSERT INTO _migrations (id, name, applied_at) VALUES (?, ?, ?)', args: [id, name, Date.now()] }, ...sql], 'write');
    } catch (err) {
      if (!(await applied(client)).has(id)) throw err;
    }
  }
}
