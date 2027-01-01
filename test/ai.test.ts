import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createGemini, geminiConfig, GeminiError, readFailure } from '../lib/ai/gemini.ts';
import { calendar, readReply, shownTasks, situation } from '../lib/ai/prompt.ts';
import { openLiveSession } from '../lib/live/session.ts';
import { toolActions, toolResult } from '../lib/live/tools.ts';
import { understand, understandAudio } from '../lib/nlu/engine.ts';
import { planActions } from '../lib/tasks/plan.ts';
import { action, answered, fakeGemini, type Call, type Reply } from './fake-gemini.ts';
import { CLOCK, planContext, task } from './helpers.ts';

const TASKS = [
  task('milk', { title: 'Купить молоко', dueDate: '2026-09-16' }),
  task('mom', { title: 'Call mom', dueDate: '2026-09-17', dueTime: '19:00' }),
  task('trash', { title: 'Вынести мусор', done: true, doneAt: 5 }),
];
const INPUT = { ...CLOCK, timezone: 'Europe/Berlin', tasks: TASKS };

/** A client talking to a fake server. The console stays quiet: failures are the point here. */
async function setup(t: TestContext, handler: (call: Call, n: number) => Reply) {
  t.mock.method(console, 'warn', () => {});
  const server = await fakeGemini(handler);
  t.after(() => server.close());
  let time = 1_000_000;
  const gemini = createGemini({ key: 'secret', model: 'gemini-3.5-flash-lite', base: server.base }, { now: () => time });
  return { server, gemini, wait: (ms: number) => (time += ms) };
}

test('AI is on when there is a key, unless it is switched off', () => {
  assert.equal(geminiConfig({}), null);
  assert.equal(geminiConfig({ GEMINI_API_KEY: '  ' }), null);
  assert.equal(geminiConfig({ GEMINI_API_KEY: 'k', AI_PROVIDER: 'local' }), null);
  assert.deepEqual(geminiConfig({ GEMINI_API_KEY: ' k\n' }), { key: 'k', model: 'gemini-3.5-flash-lite', base: 'https://generativelanguage.googleapis.com' });
});

test('the request: free model, no storage, tasks by number instead of id', async (t) => {
  const { server, gemini } = await setup(t, () => answered({ actions: [action('complete', { ids: [2], query: 'mom' })] }));
  const heard = await understand('I called mom', INPUT, gemini);
  assert.deepEqual([heard.engine, heard.model, heard.fallback], ['gemini', 'gemini-3.5-flash-lite', null]);
  assert.deepEqual(heard.actions, [{ type: 'complete', ids: ['mom'], query: 'mom' }]);

  const { path, headers, body } = server.calls[0]!;
  assert.equal(path, '/v1/interactions');
  assert.equal(headers['x-goog-api-key'], 'secret');
  assert.equal(body.store, false);
  const input = String(body.input);
  assert.ok(input.includes('2. Call mom | due 2026-09-17 19:00') && input.includes('"I called mom"'));
  assert.ok(!JSON.stringify(body).includes('secret'));
});

test('errors are sorted by cause, in every format the API has been seen to use', () => {
  const kinds: [number, unknown, string][] = [
    [400, [{ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } }], 'key'],
    [403, [{ error: { code: 403, message: 'Method doesn’t allow unregistered callers', status: 'PERMISSION_DENIED' } }], 'key'],
    [401, { error: { code: 'authentication', message: 'Invalid credentials' } }, 'key'],
    [400, { error: { code: 'failed_precondition', message: 'User location is not supported for the API use.' } }, 'region'],
    [404, { error: { code: 'model_not_found', message: 'gone' } }, 'model'],
    [429, { error: { code: 'rate_limit_exceeded', message: 'slow down' } }, 'quota'],
    [503, null, 'busy'],
    [400, { error: { code: 'invalid_request', message: 'Unknown field' } }, 'request'],
  ];
  for (const [status, body, kind] of kinds) assert.equal(readFailure(status, body).kind, kind, JSON.stringify(body));
  assert.equal(readFailure(429, null, '17').retryAfter, 17);
  assert.equal(readFailure(429, { error: { details: [{}, { retryDelay: '34.2s' }] } }).retryAfter, 35);
});

test('over quota: the parser answers, and the API is left alone until the minute is over', async (t) => {
  const { server, gemini, wait } = await setup(t, (_, n) => (n === 1 ? { status: 429, body: { error: { code: 'quota_exceeded' } } } : answered({ actions: [] })));
  const first = await understand('Купить хлеб завтра', INPUT, gemini);
  assert.deepEqual([first.engine, first.fallback, first.actions.length], ['local', 'quota', 1]);
  assert.equal((await understand('Купить хлеб', INPUT, gemini)).fallback, 'quota');
  assert.equal(server.calls.length, 1);
  assert.equal(gemini.trouble, 'quota');
  wait(61_000);
  assert.equal((await understand('Купить хлеб', INPUT, gemini)).engine, 'gemini');
  assert.equal(gemini.trouble, null);
});

test('a hiccup is retried once, repeated trouble earns a short break', async (t) => {
  const { server, gemini } = await setup(t, (_, n) => (n === 2 ? answered({ actions: [] }) : { status: 503 }));
  assert.equal((await understand('hm', INPUT, gemini)).engine, 'gemini');
  assert.equal(server.calls.length, 2);
  await understand('hm', INPUT, gemini);
  await understand('hm', INPUT, gemini);
  assert.equal(server.calls.length, 6);
  await understand('hm', INPUT, gemini);
  assert.equal(server.calls.length, 6);
});

test('when the model is retired, the app moves on to its successor by itself', async (t) => {
  const { server, gemini } = await setup(t, ({ body }) => (body.model === 'gemini-3.5-flash-lite' ? { status: 404, body: { error: { code: 'model_not_found' } } } : answered({ actions: [] })));
  assert.equal((await understand('hm', INPUT, gemini)).model, 'gemini-flash-lite-latest');
  await understand('hm', INPUT, gemini);
  assert.deepEqual(server.calls.map((c) => c.path), ['/v1/interactions', '/v1beta/interactions', '/v1beta/interactions']);
});

test('a slow answer is not waited for', async (t) => {
  const { gemini } = await setup(t, () => ({ ...answered({ actions: [] }), delayMs: 2000 }));
  await assert.rejects(gemini.ask({ system: '', input: 'x', schema: {}, budgetMs: 50 }), (err) => err instanceof GeminiError && err.kind === 'timeout');
});

test('nonsense from the model leads to the parser, not to an error', async (t) => {
  const replies = [answered('not json'), answered({ hello: 1 }), answered({ actions: [] }, 'incomplete'), { body: '<html>' }];
  for (const reply of replies) {
    const { gemini } = await setup(t, () => reply);
    const heard = await understand('Купить хлеб', INPUT, gemini);
    assert.deepEqual([heard.engine, heard.actions.length], ['local', 1], JSON.stringify(reply.body));
  }
});

test('answers are checked field by field', () => {
  const shown = shownTasks(TASKS, '');
  const read = (...actions: unknown[]) => readReply({ actions }, shown, CLOCK).actions;
  assert.deepEqual(
    read(action('add', { title: ' buy  bread ', date: '2026-09-17', time: '9:30', priority: 'high', repeat: 'RRULE:FREQ=WEEKLY;BYDAY=TH', tags: ['#Shop', 'shop', ''] })),
    [{ type: 'add', title: 'Buy bread', notes: '', dueDate: '2026-09-17', dueTime: '09:30', priority: 'high', tags: ['shop'], repeat: 'FREQ=WEEKLY;BYDAY=TH' }],
  );
  // Impossible values are dropped, the rest stays.
  assert.deepEqual(read(action('update', { ids: [1, 99], date: '2026-02-31', time: '25:00', priority: 'low' })), [{ type: 'update', ids: ['milk'], query: '', set: { priority: 'low' } }]);
  assert.deepEqual(read(action('update', { ids: [1], date: 'none' })), [{ type: 'update', ids: ['milk'], query: '', set: { dueDate: null } }]);
  assert.deepEqual(read(action('add'), action('update', { ids: [1] }), action('delete'), { type: 'dance' }, null, 'x'), []);
  assert.deepEqual(read(action('add', { title: 'a', date: '2024-09-20' })).map((a) => a.type === 'add' && a.dueDate), ['2026-09-20']);
  assert.deepEqual(read(action('list', { scope: 'date' })), [{ type: 'list', scope: 'open', date: null, query: '' }]);
  assert.deepEqual(read(action('list', { scope: 'today', priority: 'high' }), action('undo')), [{ type: 'list', scope: 'today', date: null, query: '', priority: 'high' }, { type: 'undo' }]);
  assert.deepEqual(read(action('list', { tags: ['#work'] })), [{ type: 'list', scope: 'open', date: null, query: 'work' }]);
});

test('a tag that is named joins the tags a task has', () => {
  const shown = [task('a', { title: 'Water the plants', tags: ['home'] }), task('b', { title: 'Buy a pot' })];
  const actions = readReply({ actions: [action('update', { ids: [1, 2], tags: ['#garden'] })] }, shown, CLOCK).actions;
  assert.deepEqual(actions.map((a) => a.type === 'update' && [a.ids, a.set.tags]), [[['a'], ['home', 'garden']], [['b'], ['garden']]]);
});

test('the name of a task and a moment is a second task, a request to change it is not', async (t) => {
  const tasks = [task('ahead', { title: 'Dentist', dueDate: '2026-09-18', dueTime: '15:30' }), task('late', { title: 'Pay rent', dueDate: '2026-09-14' }), task('undated', { title: 'Buy a lamp' })];
  const { gemini } = await setup(t, ({ body }) => {
    const id = ['Dentist', 'rent', 'lamp'].findIndex((w) => String(body.input).split('The phrase:')[1]!.toLowerCase().includes(w.toLowerCase())) + 1;
    return answered({ actions: [action('update', { ids: [shownTasks(tasks, '').findIndex((x) => x.id === ['ahead', 'late', 'undated'][id - 1]) + 1], date: '2026-09-21', time: '09:00' })] });
  });
  const effect = async (phrase: string) => (await understand(phrase, { ...INPUT, tasks }, gemini)).actions.map((a) => `${a.type} ${a.type === 'add' ? `${a.title} ${a.dueDate} ${a.dueTime}` : a.type === 'update' ? a.ids.join() : ''}`).join();
  assert.equal(await effect('Dentist on Monday at nine'), 'add Dentist 2026-09-21 09:00');
  assert.equal(await effect('Push the dentist to Monday at nine'), 'update ahead');
  assert.equal(await effect('Dentist is now on Monday at nine'), 'update ahead');
  // Nothing is lost by moving what is late or has no date yet.
  assert.equal(await effect('Pay rent on Monday at nine'), 'update late');
  assert.equal(await effect('Buy a lamp on Monday at nine'), 'update undated');
});

test('the model gets dates by name and never has to count', () => {
  const lines = calendar('2026-09-16');
  for (const part of ['Today: Wednesday 2026-09-16', 'Tomorrow: Thursday 2026-09-17', 'In next week: Monday 2026-09-21', 'End of this month: 2026-09-30']) assert.ok(lines.includes(part), part);
  // Said on a Friday, "on Friday" is not today.
  assert.ok(calendar('2027-01-01').includes('A weekday named on its own: Saturday 2027-01-02, Sunday 2027-01-03, Monday 2027-01-04, Tuesday 2027-01-05, Wednesday 2027-01-06, Thursday 2027-01-07, Friday 2027-01-08.'));
  assert.ok(situation(INPUT, shownTasks(TASKS, '')).includes('Finished recently:\n3. Вынести мусор'));
});

test('on a very long list, the tasks the phrase is about are always shown', () => {
  const many = Array.from({ length: 300 }, (_, i) => task(`t${i}`, { title: `Task ${i}`, createdAt: i })).concat(task('boat', { title: 'Repair the submarine', createdAt: 9999 }));
  assert.equal(shownTasks(many, 'delete the submarine')[0]!.id, 'boat');
});

test('a recording comes back as text and actions in one request', async (t) => {
  const { server, gemini } = await setup(t, () => answered({ transcript: 'купить хлеб', actions: [action('add', { title: 'Купить хлеб' })] }));
  const heard = await understandAudio({ data: 'AAAA', type: 'audio/webm' }, INPUT, gemini);
  assert.ok(typeof heard === 'object');
  assert.deepEqual([heard.text, heard.actions.length], ['купить хлеб', 1]);
  assert.deepEqual((server.calls[0]!.body.input as object[])[0], { type: 'audio', data: 'AAAA', mime_type: 'audio/webm' });
  assert.equal(await understandAudio({ data: '', type: '' }, INPUT, null), 'off');
});

test('a live session hands out a token for one conversation, never the key', async (t) => {
  const { server, gemini } = await setup(t, ({ path }) => ({ body: path.endsWith('/auth_tokens') ? { auth_token: 'auth_tokens/abc' } : { id: 'live_1' } }));
  const session = await openLiveSession(gemini, { ...INPUT, locale: 'ru' }, {});
  assert.deepEqual([session.id, session.token], ['live_1', 'auth_tokens/abc']);
  const [open, token] = server.calls;
  assert.deepEqual([open!.path, open!.body.model, open!.body.store], ['/v1beta/interactions', 'gemini-live-1', false]);
  assert.ok(String(open!.body.system_instruction).includes('Speak Russian') && String(open!.body.system_instruction).includes('Купить молоко'));
  assert.equal(token!.path, '/v1beta/interactions/live_1/auth_tokens');
});

test('function calls of the live model go through the same planner', () => {
  const run = (name: string, args: Record<string, unknown>) => toolResult(planActions(TASKS, toolActions(name, args)!, planContext()).summary);
  assert.deepEqual(run('add_task', { title: 'купить хлеб', date: '2026-09-17', time: '9:00' }), { added: [{ title: 'Купить хлеб', date: '2026-09-17', time: '09:00' }] });
  assert.deepEqual(run('complete_task', { tasks: ['Call mom', 'submarine'] }), { completed: [{ title: 'Call mom', date: '2026-09-17', time: '19:00' }], not_found: ['submarine'] });
  assert.deepEqual(run('list_tasks', { scope: 'today' }), { count: 1, tasks: [{ title: 'Купить молоко', date: '2026-09-16' }] });
  assert.deepEqual(run('list_tasks', { scope: 'today', priority: 'high' }), { count: 0, tasks: [] });
  assert.deepEqual(run('undo', {}), { undone: false }); // nothing has happened yet: the browser says "true" once it has done it
  for (const [name, args] of [['add_task', {}], ['update_task', { tasks: ['Call mom'] }], ['delete_task', {}], ['format_disk', {}]] as const) assert.equal(toolActions(name, args), null, name);
});
