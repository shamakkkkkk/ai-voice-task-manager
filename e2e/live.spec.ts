// Live conversations over real WebRTC. The other side is a second connection inside the page that behaves the way Google
// does: it opens a channel of its own and sends its events there, as bytes.
import { expect, test, type App } from './app.ts';
import { PORTS } from '../playwright.config.ts';

type Event = Record<string, unknown>;

declare global {
  interface Window {
    google: { answer: (offer: string) => Promise<string>; say: (...events: Event[]) => void; received: Event[] };
  }
}

function installGoogle(theirsFirst: boolean): void {
  if (theirsFirst) {
    window.RTCPeerConnection = class extends RTCPeerConnection {
      override createDataChannel(...args: Parameters<RTCPeerConnection['createDataChannel']>) {
        const ours = super.createDataChannel(...args);
        const listen = ours.addEventListener.bind(ours);
        ours.addEventListener = (type: string, listener: EventListener) => listen(type, type === 'open' ? (e) => setTimeout(listener, 300, e) : listener);
        return ours;
      }
    };
  }
  let channel: RTCDataChannel;
  const received: Event[] = [];
  window.google = {
    received,
    say: (...events) => events.forEach((event) => channel.send(new TextEncoder().encode(JSON.stringify(event)))),
    answer: async (offer) => {
      const pc = new RTCPeerConnection();
      await pc.setRemoteDescription({ type: 'offer', sdp: offer });
      channel = pc.createDataChannel('events');
      channel.addEventListener('message', (e: MessageEvent<string>) => received.push(JSON.parse(e.data) as Event));
      const addressesKnown = new Promise<void>((done) => pc.addEventListener('icecandidate', (e) => !e.candidate && done()));
      await pc.setLocalDescription(await pc.createAnswer());
      await addressesKnown;
      return pc.localDescription!.sdp.replace(/^a=candidate:\S+/gm, 'a=candidate:'); // without names, as the real one does
    },
  };
}

/** Opens the app on a server that offers live conversations, and starts one. */
async function call(app: App, { phrase = '', theirsFirst = false } = {}): Promise<(...events: Event[]) => Promise<void>> {
  const { page } = app;
  // Until the page may use the microphone, WebRTC hides local addresses, and a bare headless browser cannot look them up.
  await page.context().grantPermissions(['microphone']);
  await page.addInitScript(installGoogle, theirsFirst);
  await page.route('**/api/tasks', async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { server: object };
    await route.fulfill({ response, json: { ...body, server: { ...body.server, live: true } } });
  });
  await page.route('**/api/live/session', (route) => route.fulfill({ json: { id: 'live_1', token: 'auth_tokens/1', expiresAt: 0 } }));
  await page.route('https://generativelanguage.googleapis.com/**', async (route) => {
    const { offer_sdp } = route.request().postDataJSON() as { offer_sdp: string };
    const answer_sdp = await page.evaluate((offer) => window.google.answer(offer), offer_sdp);
    await route.fulfill({ json: { answer_sdp }, headers: { 'access-control-allow-origin': '*' } });
  });
  await app.open(`http://localhost:${PORTS.ai}/`, { phrase });
  await page.getByRole('button', { name: 'Conversation' }).click();
  await page.getByRole('button', { name: 'Tap to start a conversation' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  return (...events) => page.evaluate((list) => window.google.say(...list), events);
}

const status = (value: string): Event => ({ event_type: 'interaction.status_update', status: value });
const transcript = (id: string, source: string, text: string): Event[] => [
  { event_type: 'output.transcript.start', transcript_id: id, source },
  { event_type: 'output.transcript.delta', transcript_id: id, transcription_type: 'final', text },
  { event_type: 'output.transcript.stop', transcript_id: id },
];
const invoke = (call_id: string, name: string, args: object = {}): Event => ({ event_type: 'function_call', call_id, name, arguments: args });

// Chromium reports our own channel as open before the one from Google, Firefox after it.
for (const theirsFirst of [false, true]) {
  test(`a live conversation: two tasks in one breath, an answer, an undo and a goodbye${theirsFirst ? ', in the order of Firefox' : ''}`, async ({ app, page }) => {
    const say = await call(app, { theirsFirst });
    const received = () => page.evaluate(() => window.google.received);

    await say(status('in_progress'), ...transcript('a', 'user', 'Call mom tomorrow at five and buy bread.'));
    await expect(app.device).toHaveAttribute('data-phase', 'thinking');
    await expect(app.device.locator('.said')).toHaveText('Call mom tomorrow at five and buy bread.');
    await say(invoke('1', 'add_task', { title: 'Call mom', date: '2026-09-17', time: '17:00' }), invoke('2', 'add_task', { title: 'buy bread' }));
    await expect(app.receipt.getByRole('listitem')).toHaveText([/Call mom/, /Buy bread/]);
    await expect.poll(received).toMatchObject([
      { event_type: 'function_result', call_id: '1', is_error: false, result: { added: [{ title: 'Call mom', date: '2026-09-17', time: '17:00' }] } },
      { event_type: 'function_result', call_id: '2', is_error: false },
    ]);

    await say({ event_type: 'output.audio.start' }, ...transcript('b', 'model', 'Done, both are on your list.'));
    await expect(app.device).toHaveAttribute('data-phase', 'speaking');
    await expect(app.device.locator('.reply')).toHaveText('Done, both are on your list.');
    await say({ event_type: 'output.audio.stop' }, status('idle'));
    await expect(app.device).toHaveAttribute('data-phase', 'listening');

    await say(...transcript('c', 'user', 'No, undo that.'), invoke('3', 'undo'));
    await expect(app.receipt).toHaveText('Undone');
    await expect(app.board.locator('.row')).toHaveCount(0);

    await page.getByRole('button', { name: 'Tap to hang up' }).click();
    await expect.poll(async () => (await received()).at(-1)).toEqual({ event_type: 'interaction.complete' });
    await expect(app.device).toHaveAttribute('data-phase', 'idle');
  });
}

test('a goodbye ends a live conversation, once it has been answered', async ({ app, page }) => {
  const say = await call(app);
  await say(status('in_progress'), ...transcript('a', 'user', "Thanks, that's all."), { event_type: 'output.audio.start' }, ...transcript('b', 'model', 'Goodbye!'));
  await expect(app.device).toHaveAttribute('data-phase', 'speaking');
  await say({ event_type: 'output.audio.stop' }, status('idle'));
  await expect.poll(() => page.evaluate(() => window.google.received.at(-1))).toEqual({ event_type: 'interaction.complete' });
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
});

test('when Google gives up, the conversation goes on without the live voice', async ({ app }) => {
  const say = await call(app, { phrase: 'Book a table for four' });
  await say({ event_type: 'error', error: { message: 'Quota exceeded' } });
  await app.says('What should I put on the list?');
  await app.says('Added: Book a table for four');
});
