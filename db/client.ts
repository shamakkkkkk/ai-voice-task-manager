import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Client } from '@libsql/client';
import type { LibSQLDatabase } from 'drizzle-orm/libsql/driver-core';
import { migrate } from './migrate.ts';

export type Db = LibSQLDatabase & { $client: Client };

export interface DbConfig {
  url: string;
  authToken: string | undefined;
  local: boolean; // a file next to the app, as opposed to Turso
  persistent: boolean;
}

/**
 * DATABASE_URL is `file:./data/tasks.db` (the default) or `libsql://….turso.io`. The names Vercel's Turso integration
 * uses work too. Without any of them a Vercel function can only write to /tmp, which is wiped on every cold start.
 */
export function dbConfig(env: Record<string, string | undefined> = process.env): DbConfig {
  const given = env.DATABASE_URL || env.TURSO_DATABASE_URL;
  const url = given || (env.VERCEL ? 'file:/tmp/tasks.db' : 'file:./data/tasks.db');
  return {
    url,
    authToken: env.DATABASE_AUTH_TOKEN || env.TURSO_AUTH_TOKEN || undefined,
    local: url.startsWith('file:'),
    persistent: Boolean(given) || !env.VERCEL,
  };
}

export async function connect({ url, authToken, local }: DbConfig): Promise<Db> {
  if (!local) {
    // Plain HTTP client: no native module to load, so a cold start is quicker.
    const { drizzle } = await import('drizzle-orm/libsql/web');
    const db = drizzle({ connection: { url, authToken } });
    await migrate(db.$client);
    return db;
  }
  const file = url.slice('file:'.length);
  if (!file.startsWith(':memory:')) mkdirSync(dirname(resolve(file)), { recursive: true });
  const { drizzle } = await import('drizzle-orm/libsql/node');
  const db = drizzle({ connection: { url, timeout: 5000 } }); // wait for another process instead of failing
  await db.$client.execute('PRAGMA journal_mode = WAL');
  await migrate(db.$client);
  return db;
}

const shared = globalThis as { taskDb?: Promise<Db> | undefined };

/** One connection per server process; survives hot reloads. A failed attempt is forgotten, so the next request retries. */
export function getDb(): Promise<Db> {
  shared.taskDb ??= connect(dbConfig()).catch((err: unknown) => {
    shared.taskDb = undefined;
    throw err;
  });
  return shared.taskDb;
}
