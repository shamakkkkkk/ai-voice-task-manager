import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../lib/client/api.ts';
import { createSync, type KeyValue, type Snapshot } from '../lib/client/sync.ts';
import { applyChanges } from '../lib/tasks/changes.ts';
import type { ChangeSet, Task } from '../lib/types.ts';
import { random, task } from './helpers.ts';

const changes = (c: Partial<ChangeSet>): ChangeSet => ({ put: [], patch: [], remove: [], ...c });
const add = (id: string) => changes({ put: [task(id)] });

function fakeServer(tasks: Task[] = []) {
  const server = {
    tasks, down: false, refuse: '' as string, received: [] as ChangeSet[],
    load: () => (server.down ? Promise.reject(new ApiError(0, 'offline')) : Promise.resolve({ tasks: server.tasks, server: { ai: false, live: false, persistent: true } })),
    sync: (list: ChangeSet[]) => {
      if (server.down) return Promise.reject(new ApiError(0, 'offline'));
      if (list.some((c) => c.put.some((t) => t.id === server.refuse))) return Promise.reject(new ApiError(400, 'invalid_request'));
      server.received.push(...list);
      server.tasks = list.reduce<Task[]>((all, c) => applyChanges(all, c), server.tasks);
      return Promise.resolve(server.tasks);
    },
  };
  return server;
}

function memory(): KeyValue {
  const data = new Map<string, string>();
  return { get: (k) => data.get(k) ?? null, set: (k, v) => void data.set(k, v), remove: (k) => void data.delete(k), keys: () => [...data.keys()] };
}

/** One lock for all tabs, like navigator.locks. */
function lock() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work, work);
    last = next.catch(() => {});
    return next;
  };
}

function openTab(api: ReturnType<typeof fakeServer>, storage = memory(), exclusive = lock()) {
  const seen = { now: { tasks: [], waiting: 0, online: true } as Snapshot, rejected: [] as string[] };
  const sync = createSync({ storage, api, exclusive, onChange: (s) => (seen.now = s), onServer: () => {}, onRejected: (code) => seen.rejected.push(code) });
  const ids = () => seen.now.tasks.map((t) => t.id).sort();
  return { sync, seen, ids, storage, exclusive };
}

test('a change is visible at once and sent in the background', async () => {
  const server = fakeServer([task('a')]);
  const { sync, seen, ids } = openTab(server);
  await sync.refresh();
  sync.push(add('b'));
  assert.deepEqual([ids(), seen.now.waiting], [['a', 'b'], 1]);
  await sync.refresh();
  assert.deepEqual([ids(), seen.now.waiting, server.received.length], [['a', 'b'], 0, 1]);
});

test('work done offline survives a reload and is sent later, in order', async () => {
  const server = fakeServer([task('a')]);
  const first = openTab(server);
  await first.sync.refresh();
  server.down = true;
  first.sync.push(add('b'));
  first.sync.push(changes({ patch: [{ id: 'b', title: 'Bread' }], remove: ['a'] }));
  await first.sync.refresh();
  assert.deepEqual([first.ids(), first.seen.now.online, first.seen.now.waiting], [['b'], false, 2]);

  const second = openTab(server, first.storage);
  second.sync.restore();
  assert.deepEqual([second.ids(), second.seen.now.tasks[0]!.title], [['b'], 'Bread']);
  server.down = false;
  assert.equal(await second.sync.refresh(), true);
  assert.deepEqual(server.tasks, [task('b', { title: 'Bread' })]);
  assert.deepEqual([second.seen.now.waiting, second.seen.now.online], [0, true]);
});

test('a change the server refuses is taken back without losing the others', async () => {
  const server = fakeServer();
  server.down = true;
  const { sync, seen, ids } = openTab(server);
  for (const id of ['a', 'bad', 'c']) sync.push(add(id));
  await sync.refresh();
  Object.assign(server, { down: false, refuse: 'bad' });
  await sync.refresh();
  assert.deepEqual([ids(), seen.rejected, seen.now.waiting], [['a', 'c'], ['invalid_request'], 0]);
});

test('two tabs share one queue and nothing is sent twice', async () => {
  const server = fakeServer();
  server.down = true;
  const one = openTab(server);
  const two = openTab(server, one.storage, one.exclusive);
  one.sync.push(add('a'));
  two.sync.push(add('b'));
  one.sync.follow();
  assert.deepEqual(one.ids(), ['a', 'b']);
  server.down = false;
  await Promise.all([one.sync.refresh(), two.sync.refresh()]);
  assert.deepEqual([server.tasks.map((t) => t.id).sort(), server.received.length], [['a', 'b'], 2]);
});

test('before the server works on the list it has seen everything done here', async () => {
  const server = fakeServer();
  const { sync, ids } = openTab(server);
  sync.push(add('a'));
  const result = await sync.withServer(async () => ({ tasks: await server.sync([changes({ remove: ['a'], put: [task('b')] })]) }));
  assert.deepEqual([result.tasks.map((t) => t.id), ids()], [['b'], ['b']]);
  server.down = true;
  await assert.rejects(sync.withServer(() => server.load()), (err) => err instanceof ApiError && err.temporary);
});

test('damaged storage does not break the app', () => {
  const storage = memory();
  storage.set('tasks:list', '{oops');
  storage.set('tasks:queue:1', 'null');
  const { sync, ids } = openTab(fakeServer(), storage);
  sync.restore();
  assert.deepEqual(ids(), []);
});

test('with a network that comes and goes, device and server always end up the same', async () => {
  for (let seed = 1; seed <= 60; seed++) {
    const r = random(seed);
    const server = fakeServer([task('t0')]);
    const { sync, seen } = openTab(server);
    await sync.refresh();
    for (let i = 1; i < 25; i++) {
      server.down = r.chance(0.4);
      const known = seen.now.tasks;
      sync.push(r.chance(0.5) || !known.length ? add(`t${i}`) : r.chance(0.5) ? changes({ patch: [{ id: r.pick(known).id, title: `title ${i}` }] }) : changes({ remove: [r.pick(known).id] }));
      if (r.chance(0.3)) await sync.refresh();
    }
    server.down = false;
    const before = [...seen.now.tasks].sort((a, b) => a.id.localeCompare(b.id));
    await sync.refresh();
    assert.deepEqual([...server.tasks].sort((a, b) => a.id.localeCompare(b.id)), before, `seed ${seed}`);
  }
});
