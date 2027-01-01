// Runs the real route handlers against a real database file and a fake Gemini.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CommandResult } from '../lib/server/service.ts';
import type { ChangeSet, Task } from '../lib/types.ts';
import { action, answered, fakeGemini, type Reply } from './fake-gemini.ts';
import { CLOCK, task } from './helpers.ts';

type Handler = (request: Request) => Promise<Response>;
const dir = mkdtempSync(join(tmpdir(), 'api-'));
let reply: () => Reply = () => answered({ actions: [] });
let server: Awaited<ReturnType<typeof fakeGemini>>;
let api: Record<'tasks' | 'command' | 'sync' | 'voice' | 'live' | 'me' | 'erase' | 'health' | 'cron', Handler>;

before(async () => {
  server = await fakeGemini(() => reply());
  Object.assign(process.env, { DATABASE_URL: `file:${join(dir, 'api.db')}`, GEMINI_API_KEY: 'k', GEMINI_BASE_URL: server.base, AI_DAILY_LIMIT: '5' });
  const load = async (name: string) => (await import(`../app/api/${name}/route.ts`)) as Record<'GET' | 'POST' | 'DELETE', Handler>;
  const me = await load('me');
  api = {
    tasks: (await load('tasks')).GET, command: (await load('command')).POST, sync: (await load('tasks/sync')).POST, voice: (await load('voice')).POST,
    live: (await load('live/session')).POST, me: me.GET, erase: me.DELETE, health: (await load('health')).GET, cron: (await load('cron/daily')).GET,
  };
});
after(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A browser: keeps its cookie and has its own address. */
let people = 0;
function browser() {
  const ip = `10.0.0.${++people}`;
  let cookie = '';
  const send = async (handler: Handler, path: string, init: RequestInit = {}) => {
    const response = await handler(new Request(`https://app.test${path}`, { ...init, headers: { 'x-forwarded-for': ip, ...(cookie && { cookie }), ...(init.headers as object) } }));
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!;
    return response;
  };
  const post = (handler: Handler, body: unknown, headers = {}) => send(handler, '/x', { method: 'POST', body: JSON.stringify(body), headers });
  return {
    send, post,
    say: async (text: string) => (await (await post(api.command, { text, ...CLOCK, locale: 'ru' })).json()) as CommandResult,
    list: async () => ((await (await send(api.tasks, '/api/tasks')).json()) as { tasks: Task[] }).tasks,
    get cookie() {
      return cookie;
    },
  };
}
const changes = (c: Partial<ChangeSet>): ChangeSet => ({ put: [], patch: [], remove: [], ...c });

beforeEach((t) => {
  reply = () => answered({ actions: [] });
  if ('mock' in t) t.mock.method(console, 'warn', () => {});
});

test('the first visit gets an identity and an empty list', async () => {
  const me = browser();
  const response = await me.send(api.tasks, '/api/tasks');
  assert.deepEqual(await response.json(), { tasks: [], server: { ai: true, live: true, persistent: true } });
  const cookie = response.headers.get('set-cookie')!;
  for (const part of ['tm_uid=', 'HttpOnly', 'SameSite=Lax', 'Secure', 'Max-Age=34560000']) assert.ok(cookie.includes(part), part);
});

test('over plain http the cookie is not marked secure, or it would be thrown away', async () => {
  const response = await api.tasks(new Request('http://192.168.0.5:3000/api/tasks'));
  assert.ok(!response.headers.get('set-cookie')!.includes('Secure'));
});

test('a phrase is understood, stored and can be taken back', async () => {
  const me = browser();
  reply = () => answered({ actions: [action('add', { title: 'Купить хлеб', date: '2026-09-17' })] });
  const result = await me.say('купить хлеб завтра');
  assert.deepEqual([result.heard.engine, result.summary.added[0]!.title, result.tasks.length], ['gemini', 'Купить хлеб', 1]);
  assert.deepEqual((await me.list()).map((t) => [t.title, t.dueDate]), [['Купить хлеб', '2026-09-17']]);
  const undone = await me.post(api.sync, { changes: [result.undo] });
  assert.deepEqual(((await undone.json()) as { tasks: Task[] }).tasks, []);
});

test('the same phrase sent twice counts once', async () => {
  const me = browser();
  reply = () => answered({ actions: [action('add', { title: 'Купить хлеб' }), action('add', { title: 'Купить сыр' })] });
  const phrase = { text: 'купить хлеб и сыр', ...CLOCK, key: 'phrase-0001' };
  await me.post(api.command, phrase);
  await me.post(api.command, phrase);
  assert.deepEqual((await me.list()).map((t) => [t.id, t.title]), [['phrase-0001-1', 'Купить хлеб'], ['phrase-0001-2', 'Купить сыр']]);
});

test('a question changes nothing and offers no undo', async () => {
  reply = () => answered({ actions: [action('list', { scope: 'today' })] });
  const result = await browser().say('что на сегодня?');
  assert.deepEqual([result.undo, result.summary.answers.length], [null, 1]);
});

test('when the model does not answer sensibly, the parser does', async () => {
  reply = () => answered('garbage');
  const result = await browser().say('Купить хлеб завтра в 5');
  assert.deepEqual([result.heard.engine, result.heard.fallback, result.tasks[0]!.dueTime], ['local', 'refused', '17:00']);
});

test('one visitor cannot use up the AI quota for everybody', async () => {
  const me = browser();
  const engines: string[] = [];
  for (let i = 0; i < 7; i++) engines.push((await me.say('купить хлеб')).heard.engine);
  assert.deepEqual(engines, ['gemini', 'gemini', 'gemini', 'gemini', 'gemini', 'local', 'local']);
  assert.equal((await browser().say('купить хлеб')).heard.engine, 'gemini');
});

test('visitors see only their own tasks', async () => {
  const [alice, bob] = [browser(), browser()];
  await alice.post(api.sync, { changes: [changes({ put: [task('shared-id', { title: 'Secret' })] })] });
  await bob.post(api.sync, { changes: [changes({ patch: [{ id: 'shared-id', title: 'x' }], remove: ['shared-id'] })] });
  assert.deepEqual([(await bob.list()).length, (await alice.list())[0]!.title], [0, 'Secret']);
});

test('a forged cookie is ignored', async () => {
  const response = await api.tasks(new Request('https://app.test/api/tasks', { headers: { cookie: "tm_uid=' OR 1=1" } }));
  assert.match(response.headers.get('set-cookie')!, /^tm_uid=[0-9a-f-]{36};/);
});

test('bad requests are refused with a reason, never with a crash', async () => {
  const me = browser();
  const status = async (r: Promise<Response>) => [(await r).status, ((await (await r).json()) as { error: string }).error];
  assert.deepEqual(await status(me.post(api.command, { text: '', ...CLOCK })), [400, 'invalid_request']);
  assert.deepEqual(await status(me.post(api.command, { text: 'x', today: '2026-02-31', now: '10:00' })), [400, 'invalid_request']);
  assert.deepEqual(await status(me.send(api.sync, '/x', { method: 'POST', body: '{' })), [400, 'invalid_json']);
  assert.deepEqual(await status(me.post(api.sync, { changes: [changes({ put: [{ ...task('a'), userId: 'me' } as Task] })] })), [400, 'invalid_request']);
  assert.deepEqual(await status(me.post(api.sync, { changes: [changes({ put: [task('a', { repeat: 'FREQ=HOURLY' })] })] })), [400, 'invalid_request']);
  assert.deepEqual(await status(me.send(api.sync, '/x', { method: 'POST', body: 'x'.repeat(1_000_001) })), [413, 'too_large']);
  assert.deepEqual(await status(me.post(api.command, { text: 'x', ...CLOCK }, { 'sec-fetch-site': 'cross-site' })), [403, 'cross_site']);
});

test('too many requests from one address have to wait', async () => {
  const me = browser();
  let last = new Response();
  for (let i = 0; i < 7; i++) last = await me.post(api.live, {});
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) > 0);
});

test('a list cannot grow without end', async () => {
  const me = browser();
  const batch = (n: number) => changes({ put: Array.from({ length: 500 }, (_, i) => task(`big-${n}-${i}`)) });
  assert.equal((await me.post(api.sync, { changes: [batch(1), batch(2)] })).status, 200);
  assert.equal((await me.post(api.sync, { changes: [batch(3), batch(4)] })).status, 200);
  assert.equal((await me.post(api.sync, { changes: [changes({ put: [task('one-more')] })] })).status, 409);
});

test('recordings: understood, silent, unsupported', async () => {
  const me = browser();
  const query = `/api/voice?${new URLSearchParams({ ...CLOCK, locale: 'en' }).toString()}`;
  const send = (type: string) => me.send(api.voice, query, { method: 'POST', body: new Uint8Array([1, 2, 3]), headers: { 'content-type': type } });
  reply = () => answered({ transcript: 'buy bread', actions: [action('add', { title: 'Buy bread' })] });
  const heard = (await (await send('audio/mp4;codecs=mp4a.40.2')).json()) as CommandResult;
  assert.deepEqual([heard.heard.text, heard.tasks.length], ['buy bread', 1]);
  assert.deepEqual((server.calls.at(-1)!.body.input as object[])[0], { type: 'audio', data: 'AQID', mime_type: 'audio/m4a' });
  reply = () => answered({ transcript: '', actions: [] });
  assert.equal((await send('audio/webm')).status, 422);
  assert.equal((await send('video/mp4')).status, 415);
});

test('people can take their data with them and erase it', async () => {
  const me = browser();
  await me.say('купить хлеб');
  await me.post(api.sync, { changes: [changes({ put: [task('mine')] })] });
  const file = await me.send(api.me, '/api/me');
  assert.match(file.headers.get('content-disposition')!, /attachment/);
  const data = (await file.json()) as { tasks: Task[]; phrases: { text: string }[] };
  assert.deepEqual([data.tasks.length, data.phrases[0]!.text], [1, 'купить хлеб']);
  const before = me.cookie;
  const gone = await me.send(api.erase, '/api/me', { method: 'DELETE' });
  assert.match(gone.headers.get('set-cookie')!, /Max-Age=0/);
  assert.deepEqual(((await (await api.tasks(new Request('https://app.test/', { headers: { cookie: before } }))).json()) as { tasks: Task[] }).tasks, []);
});

test('health and the daily job', async (t) => {
  const health = async () => (await (await api.health(new Request('https://app.test/'))).json()) as { dailyJob: string | null };
  assert.deepEqual(await health(), {
    ok: true, ai: { engine: 'gemini', model: 'gemini-3.5-flash-lite', trouble: null }, db: { ok: true, kind: 'file', persistent: true }, dailyJob: null,
  });
  t.after(() => delete process.env.CRON_SECRET);
  process.env.CRON_SECRET = 's3cret';
  assert.equal((await api.cron(new Request('https://app.test/'))).status, 401);
  assert.equal((await health()).dailyJob, null);
  assert.deepEqual(await (await api.cron(new Request('https://app.test/', { headers: { authorization: 'Bearer s3cret' } }))).json(), { ok: true });
  assert.ok(Date.now() - Date.parse((await health()).dailyJob!) < 60_000);
});
