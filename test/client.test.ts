import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isGoodbye } from '../lib/client/goodbye.ts';
import { joinResults } from '../lib/client/listen.ts';
import { followEvents, nameCandidates, type LiveEvent } from '../lib/client/live.ts';
import type { Action } from '../lib/types.ts';
import { planActions } from '../lib/tasks/plan.ts';
import { planContext, task } from './helpers.ts';

test('speech recognition results are joined, repeated ones are not doubled', () => {
  assert.equal(joinResults(['купить ', 'молоко']), 'купить молоко');
  assert.equal(joinResults(['Buy', 'buy milk', 'buy milk and eggs']), 'buy milk and eggs');
  assert.equal(joinResults(['', ' ']), '');
});

function conversation() {
  const log = { heard: [] as string[], reply: [] as string[], actions: [] as Action[], sent: [] as Record<string, unknown>[] };
  const events = followEvents(
    {
      onHeard: (t) => log.heard.push(t),
      onReply: (t) => log.reply.push(t),
      onActions: (actions) => {
        log.actions.push(...actions);
        return planActions([task('mom', { title: 'Call mom' })], actions, planContext()).summary;
      },
    },
    (event) => log.sent.push(event as Record<string, unknown>),
  );
  return { log, events, feed: (...list: LiveEvent[]) => list.forEach((e) => events.handle(e)) };
}

test('live transcripts: the interim tail is replaced, final text stays', () => {
  const { log, feed } = conversation();
  const start = (transcript_id: string, source: string): LiveEvent => ({ event_type: 'output.transcript.start', transcript_id, source });
  const delta = (transcript_id: string, text: string, transcription_type = 'final'): LiveEvent => ({ event_type: 'output.transcript.delta', transcript_id, text, transcription_type });
  feed(start('a', 'user'), delta('a', 'call', 'interim'), delta('a', 'call mum', 'interim'), delta('a', 'Call mom'), delta('a', ' at', 'interim'), delta('a', '', 'interim'), delta('a', ' at five'));
  assert.deepEqual(log.heard, ['call', 'call mum', 'Call mom', 'Call mom at', 'Call mom', 'Call mom at five']);
  // Both sides can be in progress at once; only the start of a transcript says whose it is.
  feed(start('b', 'model'), delta('b', 'Sure'), delta('a', ' please'), delta('b', ', done.'), { event_type: 'output.transcript.stop', transcript_id: 'a' }, delta('a', 'late'));
  assert.equal(log.heard.at(-1), 'Call mom at five please');
  assert.equal(log.reply.at(-1), 'Sure, done.');
});

test('live function calls change the list and are answered', () => {
  const { log, feed } = conversation();
  feed({ event_type: 'function_call', call_id: 'c1', name: 'complete_task', arguments: { tasks: ['Call mom'] } });
  assert.deepEqual(log.actions, [{ type: 'complete', ids: [], query: 'Call mom' }]);
  assert.deepEqual(log.sent[0], { event_type: 'function_result', call_id: 'c1', name: 'complete_task', is_error: false, result: { completed: [{ title: 'Call mom' }] } });
  feed({ event_type: 'function_call', call_id: 'c2', name: 'launch_rocket', arguments: {} });
  assert.equal(log.sent[1]!.is_error, true);
});

test('a live call that comes twice for one phrase is carried out once', () => {
  const { log, feed } = conversation();
  const speaks = (transcript_id: string): LiveEvent => ({ event_type: 'output.transcript.start', transcript_id, source: 'user' });
  const call = (call_id: string, name: string, args = {}): LiveEvent => ({ event_type: 'function_call', call_id, name, arguments: args });
  feed(speaks('a'), call('1', 'complete_task', { tasks: ['Call mom'] }), call('2', 'complete_task', { tasks: ['Call mom'] }));
  assert.equal(log.actions.length, 1);
  assert.deepEqual(log.sent[1], { ...log.sent[0], call_id: '2' });
  feed(call('3', 'list_tasks', { scope: 'today' }), call('4', 'list_tasks', { scope: 'today' }));
  assert.equal(log.actions.length, 3, 'reading is always allowed: the list may have changed in between');
  feed(speaks('b'), call('5', 'complete_task', { tasks: ['Call mom'] }));
  assert.equal(log.actions.length, 4);
});

test('a goodbye is a phrase with nothing else in it, and a plain "no" only one after "anything else?"', () => {
  for (const said of ["Thanks, that's all.", 'Спасибо, всё!', 'Bye', 'No, thank you.', 'Стоп']) assert.ok(isGoodbye(said, 'Done.'), said);
  for (const said of ['Thanks, and buy milk', 'Всё на завтра', 'No.', 'Нет']) assert.ok(!isGoodbye(said, 'Delete all five tasks?'), said);
  assert.ok(isGoodbye('No.', 'Done. Anything else?') && isGoodbye('Нет', 'Записала. Что-нибудь ещё?'));
});

test('a live conversation is finished when a goodbye has been answered', () => {
  const { events, feed } = conversation();
  const says = (transcript_id: string, source: string, text: string): LiveEvent[] => [
    { event_type: 'output.transcript.start', transcript_id, source }, { event_type: 'output.transcript.delta', transcript_id, text }, { event_type: 'output.transcript.stop', transcript_id },
  ];
  const finished = (...list: LiveEvent[]) => (feed(...list), events.finished());
  assert.equal(finished({ event_type: 'interaction.status_update', status: 'in_progress' }, ...says('a', 'user', "Thanks, that's all.")), false);
  assert.equal(finished({ event_type: 'output.audio.start' }, ...says('b', 'model', 'Goodbye!')), false);
  assert.equal(finished({ event_type: 'output.audio.stop' }, { event_type: 'interaction.status_update', status: 'idle' }), true);
  assert.equal(finished({ event_type: 'output.transcript.start', transcript_id: 'c', source: 'user' }), false, 'they have thought of something');
});

test('addresses without a name get one, all others stay as they are', () => {
  const sdp = ['a=ice-lite', 'a=candidate: 1 udp 2113932031 192.0.2.1 3478 typ host', 'a=candidate: 1 tcp 2113932030 192.0.2.1 19305 typ host tcptype passive', 'a=candidate:7 1 udp 1 192.0.2.2 9 typ host', 'a=mid:0'];
  const named = nameCandidates(sdp.join('\r\n')).split('\r\n');
  assert.deepEqual(named.map((line) => line.split(' ')[0]), ['a=ice-lite', 'a=candidate:1', 'a=candidate:2', 'a=candidate:7', 'a=mid:0']);
  assert.equal(named[1]!.replace('a=candidate:1 ', 'a=candidate: '), sdp[1]);
});

test('live phases: listening while they talk, thinking only until the voice starts', () => {
  const { events, feed } = conversation();
  const phases: string[] = [];
  const step = (...list: LiveEvent[]) => {
    feed(...list);
    phases.push(events.phase());
  };
  step({ event_type: 'interaction.connected' });
  step({ event_type: 'interaction.status_update', status: 'in_progress' }, { event_type: 'output.transcript.start', transcript_id: 'a', source: 'user' });
  step({ event_type: 'output.transcript.stop', transcript_id: 'a' });
  step({ event_type: 'output.audio.start' });
  step({ event_type: 'output.interrupted' }, { event_type: 'output.transcript.start', transcript_id: 'b', source: 'user' });
  step({ event_type: 'output.transcript.stop', transcript_id: 'b' }, { event_type: 'output.audio.start' });
  step({ event_type: 'output.audio.stop' }, { event_type: 'interaction.status_update', status: 'idle' }, { event_type: 'something.new' });
  assert.deepEqual(phases, ['listening', 'listening', 'thinking', 'speaking', 'listening', 'speaking', 'listening']);
});
