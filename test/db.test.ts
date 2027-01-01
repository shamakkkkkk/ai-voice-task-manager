import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createClient } from '@libsql/client';
import { getTableColumns, getTableName, type Column } from 'drizzle-orm';
import { connect, dbConfig } from '../db/client.ts';
import { MIGRATIONS } from '../db/migrate.ts';
import { createRepo } from '../db/repo.ts';
import { commands, meta, tasks, users } from '../db/schema.ts';
import { LIMITS } from '../lib/limits.ts';
import { applySync } from '../lib/server/service.ts';
import type { ChangeSet } from '../lib/types.ts';
import { task } from './helpers.ts';

const dir = mkdtempSync(join(tmpdir(), 'tasks-'));
after(() => rmSync(dir, { recursive: true, force: true }));

let files = 0;
const newUrl = () => `file:${join(dir, `${++files}.db`)}`;
const open = (url = newUrl()) => connect({ url, authToken: undefined, local: true, persistent: true });
const changes = (c: Partial<ChangeSet>): ChangeSet => ({ put: [], patch: [], remove: [], ...c });

test('where the database lives', () => {
  assert.deepEqual(dbConfig({}), { url: 'file:./data/tasks.db', authToken: undefined, local: true, persistent: true });
  assert.equal(dbConfig({ VERCEL: '1' }).persistent, false);
  const turso = { url: 'libsql://x.turso.io', authToken: 't', local: false, persistent: true };
  assert.deepEqual(dbConfig({ VERCEL: '1', DATABASE_URL: turso.url, DATABASE_AUTH_TOKEN: 't' }), turso);
  assert.deepEqual(dbConfig({ VERCEL: '1', TURSO_DATABASE_URL: turso.url, TURSO_AUTH_TOKEN: 't' }), turso);
});

test('the migrations create exactly the columns the code expects', async () => {
  const db = await open();
  for (const table of [users, tasks, commands, meta]) {
    const name = getTableName(table);
    const { rows } = await db.$client.execute(`PRAGMA table_info(${name})`);
    const expected = (Object.values(getTableColumns(table)) as Column[]).map((c) => ({ name: c.name, required: c.notNull }));
    const actual = rows.map((r) => ({ name: r.name as string, required: Boolean(r.notnull) || Boolean(r.pk) }));
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    assert.deepEqual(actual.sort(byName), expected.sort(byName), name);
  }
});

test('a database from version 1 is upgraded in place and keeps its tasks', async () => {
  const url = newUrl();
  const old = createClient({ url });
  await old.batch(MIGRATIONS[0]!.sql, 'write');
  await old.batch(["INSERT INTO users VALUES ('u1', 1)", `INSERT INTO tasks (id, user_id, title, created_at, due_date, tags) VALUES ('t1', 'u1', 'Milk', 5, '2026-09-16', '["shop"]')`], 'write');
  old.close();
  const repo = createRepo(await open(url));
  assert.deepEqual(await repo.tasks('u1'), [task('t1', { title: 'Milk', createdAt: 5, dueDate: '2026-09-16', tags: ['shop'] })]);
});

test('several servers starting at once migrate only once', async () => {
  const url = newUrl();
  const dbs = await Promise.all(Array.from({ length: 5 }, () => open(url)));
  const { rows } = await dbs[0]!.$client.execute('SELECT id FROM _migrations ORDER BY id');
  assert.deepEqual(rows.map((r) => r.id), MIGRATIONS.map((m) => m.id));
});

test('change sets are applied in order, together, and can be sent twice', async () => {
  const repo = createRepo(await open());
  const queue = [changes({ put: [task('a'), task('b')] }), changes({ patch: [{ id: 'a', title: 'A', tags: ['x'] }] }), changes({ remove: ['b'] })];
  const expected = [task('a', { title: 'A', tags: ['x'] })];
  assert.deepEqual(await repo.commit('u1', queue), expected);
  assert.deepEqual(await repo.commit('u1', queue), expected);
});

test('nobody can read, change or overwrite the tasks of somebody else', async () => {
  const repo = createRepo(await open());
  await repo.commit('alice', [changes({ put: [task('a', { title: 'Secret' })] })]);
  const seen = await repo.commit('bob', [changes({ put: [task('a', { title: 'Stolen' })], patch: [{ id: 'a', title: 'Stolen' }], remove: ['a'] })]);
  assert.deepEqual(seen, []);
  assert.equal((await repo.tasks('alice'))[0]!.title, 'Secret');
});

test('a failing statement takes the whole change back', async () => {
  const repo = createRepo(await open());
  const broken = { ...task('b'), title: null as unknown as string };
  await assert.rejects(repo.commit('u1', [changes({ put: [task('a')] }), changes({ put: [broken] })]));
  assert.deepEqual(await repo.tasks('u1'), []);
});

test('the largest change set the API accepts fits', async () => {
  const repo = createRepo(await open());
  const many = Array.from({ length: LIMITS.changes }, (_, i) => task(`t${String(i).padStart(4, '0')}`, { createdAt: i }));
  assert.equal((await repo.commit('u1', [changes({ put: many })])).length, many.length);
  assert.equal(await repo.countTasks('u1'), many.length);
  assert.deepEqual(await repo.commit('u1', [changes({ remove: many.map((t) => t.id) })]), []);
});

test('a full list takes every change that does not make it longer', async () => {
  const repo = createRepo(await open());
  const many = Array.from({ length: LIMITS.tasksPerUser }, (_, i) => task(`t${i}`, { createdAt: i }));
  await repo.commit('u1', [changes({ put: many })]);
  await assert.rejects(applySync(repo, 'u1', [changes({ put: [task('new')] })]), { code: 'too_many_tasks' });
  const swap = [changes({ remove: ['t0'] }), changes({ put: [task('new')] })];
  for (const attempt of ['first', 'sent again']) assert.equal((await applySync(repo, 'u1', swap)).length, many.length, attempt);
});

test('phrases can be exported and everything can be erased', async () => {
  const repo = createRepo(await open());
  await repo.commit('u1', [changes({ put: [task('a')] })], { text: 'buy milk', source: 'voice', engine: 'local', model: null, ms: 2, actions: 1 });
  assert.deepEqual((await repo.phrases('u1')).map((p) => [p.text, p.source, p.engine]), [['buy milk', 'voice', 'local']]);
  await repo.forget('u1');
  assert.deepEqual([await repo.tasks('u1'), await repo.phrases('u1')], [[], []]);
});

test('the heartbeat only removes old phrases when asked to', async () => {
  const db = await open();
  const repo = createRepo(db);
  await repo.commit('u1', [], { text: 'old', source: 'text', engine: 'local', model: null, ms: 1, actions: 0 });
  await db.$client.execute('UPDATE commands SET created_at = 0');
  await repo.heartbeat(Date.now(), null);
  assert.equal((await repo.phrases('u1')).length, 1);
  await repo.heartbeat(Date.now(), 90);
  assert.equal((await repo.phrases('u1')).length, 0);
});
