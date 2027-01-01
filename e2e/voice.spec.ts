import { PORTS } from '../playwright.config.ts';
import { expect, test } from './app.ts';

const AI = `http://localhost:${PORTS.ai}/`;

test('a spoken phrase is written down and answered', async ({ app, page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await app.open('/', { phrase: 'Call mom tomorrow at 5pm' });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  await expect(app.device.locator('.said')).toHaveText('Call mom tomorrow at 5pm');
  await expect(app.receipt).toContainText('Call mom');
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
  await expect(app.group('Tomorrow')).toContainText('Call mom');
  await expect(app.row('Call mom')).toHaveCSS('opacity', '1'); // it has faded in all the way
  await app.says('Added: Call mom');
});

test('holding the space bar records for as long as it is held', async ({ app, page }) => {
  await app.open('/', { phrase: 'Buy milk' });
  await page.locator('h2').click();
  await page.keyboard.down('Space');
  await expect(app.device.locator('.said')).toHaveText('Buy milk');
  await page.waitForTimeout(1800); // longer than the pause that would normally end a phrase
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  await page.keyboard.up('Space');
  await expect(app.receipt).toContainText('Buy milk');
});

test('Escape throws the recording away', async ({ app, page }) => {
  await app.open('/', { phrase: 'Never mind' });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device.locator('.said')).toHaveText('Never mind');
  await page.keyboard.press('Escape');
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
  await expect(app.board).toContainText('The list is empty');
});

test('a recording that was thrown away does not disturb the next one', async ({ app, page }) => {
  await app.open('/', { phrase: 'Buy milk' });
  for (const end of ['Escape', 'click']) {
    await page.getByRole('button', { name: 'Tap and speak' }).click();
    await expect(app.device.locator('.said')).toHaveText('Buy milk');
    if (end === 'Escape') await page.keyboard.press('Escape');
  }
  await page.waitForTimeout(400); // the first one has reported back by now
  await page.getByRole('button', { name: 'Tap when you are done' }).click();
  await expect(app.receipt).toContainText('Buy milk');
});

test('as long as the browser asks for the microphone, nobody has to say anything', async ({ app, page }) => {
  await app.open('/', { phrase: 'Buy milk', asks: true });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device).toContainText('Getting ready');
  await page.clock.fastForward(60_000);
  await expect(app.device).toHaveAttribute('data-phase', 'connecting');
  await page.evaluate(() => window.allowMicrophone());
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  await expect(app.receipt).toContainText('Buy milk');

  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await page.getByRole('button', { name: 'Tap to stop' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
});

test('a silence is noticed', async ({ app, page }) => {
  await app.open('/', { phrase: '' });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  await page.clock.fastForward(9000);
  await expect(app.device.getByRole('alert')).toContainText('I did not hear anything');
});

test('a blocked microphone is explained', async ({ app, page }) => {
  await app.open('/', { problem: 'not-allowed' });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device.getByRole('alert')).toContainText('The microphone is blocked');
});

test('a conversation goes on until it is hung up', async ({ app, page }) => {
  await app.open('/', { phrase: 'Buy milk' });
  await page.getByRole('button', { name: 'Conversation' }).click();
  await page.getByRole('button', { name: 'Tap to start a conversation' }).click();
  await app.says('What should I put on the list?');
  await app.says('Added: Buy milk. Anything else?');
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  await page.getByRole('button', { name: 'Tap to hang up' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
  await expect(app.row('Buy milk').first()).toBeVisible();
});

test('a goodbye ends a conversation', async ({ app, page }) => {
  await app.open('/', { phrase: 'No, thank you' });
  await page.getByRole('button', { name: 'Conversation' }).click();
  await page.getByRole('button', { name: 'Tap to start a conversation' }).click();
  await app.says('Goodbye.');
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
  await expect(app.board).toContainText('The list is empty');
});

test('a goodbye is noticed in a recording too', async ({ app, page }) => {
  await page.addInitScript(() => {
    // Half a second of sound and then silence, whenever the microphone is opened.
    navigator.mediaDevices.getUserMedia = () => {
      const context = new AudioContext();
      const [tone, out] = [context.createOscillator(), context.createMediaStreamDestination()];
      tone.connect(out);
      tone.start();
      tone.stop(context.currentTime + 0.5);
      return Promise.resolve(out.stream);
    };
  });
  await app.open(AI, { recognition: false });
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await page.getByRole('button', { name: 'Conversation' }).click();
  await page.getByRole('button', { name: 'Tap to start a conversation' }).click();
  await app.says('Added: Buy a ticket to Prague');
  await app.says('Goodbye.');
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
  await expect(app.receipt).toHaveCount(0); // a goodbye is not a phrase that was misunderstood
  await expect(app.row('Buy a ticket to Prague')).toHaveCount(1);
});

test('a conversation can be left at any moment, even while the model is thinking', async ({ app, page }) => {
  await app.open(AI, { phrase: 'Think slowly' });
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await page.getByRole('button', { name: 'Conversation' }).click();
  await page.getByRole('button', { name: 'Tap to start a conversation' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'thinking');
  await page.getByRole('button', { name: 'Tap to hang up' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
  await expect(app.row('Think slowly')).toBeVisible(); // what was said before still counts
  await expect(app.device).toHaveAttribute('data-phase', 'idle');
});

test('with a key, the language model understands the phrase', async ({ app }) => {
  await app.open(AI);
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await app.type('we are four on friday, some nice restaurant, half past seven');
  await expect(app.row('Book a table for four')).toContainText('7:30 PM');
});

test('a browser without speech recognition records and lets the model listen', async ({ app, page }) => {
  await app.open(AI, { recognition: false });
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Tap when you are done' }).click();
  await expect(app.receipt).toContainText('Buy a ticket to Prague');
  await expect(app.device.locator('.said')).toHaveText('Buy a ticket to Prague');
});

test('when the model has no time for a recording, that is what it says', async ({ app, page }) => {
  await app.open(AI, { recognition: false });
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await page.route('**/api/voice?*', (route) => route.fulfill({ status: 503, json: { error: 'voice_unavailable' } }));
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Tap when you are done' }).click();
  await expect(app.device.getByRole('alert')).toContainText('Voice is not available right now');
});

test('a phrase whose answer got lost on the way is not carried out twice', async ({ app, page }) => {
  await app.open(AI);
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await page.route('**/api/command', async (route) => {
    await route.fetch(); // the server does its part, and then the train enters a tunnel
    await route.abort('connectionreset');
  });
  await app.type('Book a table for four on Friday at 19:30');
  await app.saved();
  await page.unroute('**/api/command');
  await page.reload();
  await expect(app.row('Book a table for four')).toHaveCount(1);
});

test('a browser that cannot listen at all says so', async ({ app, page }) => {
  await app.open('/', { recognition: false });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device.getByRole('alert')).toContainText('cannot recognise speech');
});

test('recognition that does not answer is not blamed on the connection', async ({ app, page }) => {
  await app.open('/', { problem: 'network' });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device.getByRole('alert')).toContainText('The speech recognition of this browser does not answer');
});

test('when recognition does not answer, the model listens instead', async ({ app, page }) => {
  await app.open(AI, { problem: 'network' });
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Tap when you are done' }).click();
  await expect(app.receipt).toContainText('Buy a ticket to Prague');
});

test('without a connection there is no recognition, and with one it is back', async ({ app, page, context }) => {
  await app.open(AI, { phrase: 'Buy milk' });
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device.getByRole('alert')).toContainText('needs an internet connection');
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device.locator('.said')).toHaveText('Buy milk'); // heard by the browser, as before
});

for (const [what, way] of Object.entries({ 'has to be downloaded first': { downloads: true }, 'somebody has switched off': { refuses: true } })) {
  test(`recognition that ${what} is left alone when the model can listen`, async ({ app, page }) => {
    await app.open(AI, { phrase: 'Nobody hears this', ...way });
    await expect(app.device).toHaveAttribute('data-ai', 'true');
    await page.getByRole('button', { name: 'Tap and speak' }).click();
    await expect(app.device).toHaveAttribute('data-phase', 'listening');
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Tap when you are done' }).click();
    await expect(app.receipt).toContainText('Buy a ticket to Prague');
  });
}

test('without a model on the server, the download is worth it', async ({ app, page }) => {
  await app.open('/', { phrase: 'Buy milk', downloads: true });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.receipt).toContainText('Buy milk');
  await app.open('/', { phrase: 'Buy milk', downloads: true, refuses: true });
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device.getByRole('alert')).toContainText('This browser cannot recognise speech');
});

test('Brave has recognition in name only', async ({ app, page }) => {
  await page.addInitScript(() => Object.assign(navigator, { brave: {} }));
  await app.open('/', { phrase: 'Nobody hears this' });
  await page.getByRole('button', { name: 'Conversation' }).click();
  await page.getByRole('button', { name: 'Tap to start a conversation' }).click();
  await expect(app.device.getByRole('alert')).toContainText('This browser cannot recognise speech');
  expect(await page.evaluate(() => window.spoken), 'no question that cannot be answered').toEqual([]);

  await app.open(AI, { phrase: 'Nobody hears this' });
  await expect(app.device).toHaveAttribute('data-ai', 'true');
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(app.device).toHaveAttribute('data-phase', 'listening');
  await page.waitForTimeout(700);
  await page.getByRole('button', { name: 'Tap when you are done' }).click();
  await expect(app.receipt).toContainText('Buy a ticket to Prague');
});
