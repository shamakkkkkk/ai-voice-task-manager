import { expect, test } from './app.ts';

test('a typed phrase becomes tasks in the right places', async ({ app }) => {
  await app.open();
  await app.type('Call mom tomorrow at 5pm and book a dentist visit on Friday, urgent #health');
  await expect(app.receipt).toContainText('Call mom');
  await expect(app.group('Tomorrow').locator('.row')).toContainText(['Call mom']);
  await expect(app.row('Call mom').locator('time')).toHaveText('5 PM');
  await expect(app.group('This week')).toContainText('Book a dentist visit');
  await expect(app.row('Book a dentist visit')).toContainText('Urgent');
  await expect(app.composer).toHaveValue('');
});

test('dates, times and priorities light up while typing', async ({ app }) => {
  await app.open();
  await app.composer.fill('Send the report on Friday at 3, urgent #work');
  const marks = app.device.locator('.composer-mirror mark');
  await expect(marks).toHaveText(['on Friday at 3,', 'urgent', '#work']);
  // The marks lie under the typed letters only if both boxes agree to the pixel.
  const [mirror, field] = await Promise.all([app.device.locator('.composer-mirror').boundingBox(), app.composer.boundingBox()]);
  expect(mirror).toEqual(field);
});

test('undo takes back exactly the last phrase', async ({ app }) => {
  await app.open();
  await app.type('Buy milk');
  await app.type('Buy bread and call Anna');
  await app.receipt.getByRole('button', { name: 'Undo' }).click();
  await expect(app.board.locator('.row')).toHaveCount(1);
  await expect(app.row('Buy milk')).toBeVisible();
  await expect(app.device.locator('.example')).toBeVisible(); // the phrase is gone together with its result
});

test('undo works in words too', async ({ app }) => {
  await app.open();
  await app.type('Buy milk');
  await app.type('Undo that');
  await expect(app.receipt).toHaveText('Undone');
  await expect(app.board.locator('.row')).toHaveCount(0);
  await app.type('Cancel that');
  await expect(app.receipt).toHaveText('There is nothing to undo');
});

test('tasks are on the server, not only in this browser', async ({ app, page }) => {
  await app.open();
  await app.type('Water the plants every Monday');
  await app.saved();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(app.row('Water the plants')).toContainText('every Monday');
});

test('questions are answered and change nothing', async ({ app }) => {
  await app.open();
  await app.type('Buy milk today');
  await app.type('What do I have today?');
  await expect(app.receipt).toContainText('Today: 1 task');
  await expect(app.receipt.locator('.receipt-facts')).toHaveCount(0); // the heading has named the day
  await expect(app.board.locator('.row')).toHaveCount(1);
});

test('an example can be tried with a click', async ({ app, page }) => {
  await app.open();
  await page.locator('.example').click();
  await expect(app.receipt).toContainText('Call mom');
  await expect(app.group('Tomorrow')).toContainText('Call mom');
});

test('text shared from another app waits in the field', async ({ app, page }) => {
  await app.open('/?title=Tickets&text=Buy%20tickets%20tonight');
  await expect(app.composer).toHaveValue('Tickets Buy tickets tonight');
  expect(new URL(page.url()).search).toBe('');
});

test('a long result pushes nothing out of place, even in a low window', async ({ app, page }) => {
  await app.open();
  for (const [width, height] of [[1366, 625], [1280, 740], [1440, 860]] as const) {
    await page.setViewportSize({ width, height });
    await app.type('Call mom at 5pm, buy bread on the way home and water the plants every Monday');
    const parts = [page.locator('.device-top'), page.locator('.stage .mic'), page.locator('.status'), page.locator('.result'), app.device.locator('.controls')];
    const boxes = await Promise.all(parts.map((part) => part.boundingBox()));
    boxes.slice(1).forEach((box, i) => expect(box!.y, `part ${i + 1} at ${width}x${height}`).toBeGreaterThanOrEqual(Math.floor(boxes[i]!.y + boxes[i]!.height)));
    await expect(app.composer).toBeInViewport({ ratio: 1 });
    await expect(app.receipt.getByRole('button', { name: 'Undo' })).toBeInViewport({ ratio: 1 });
  }
});
