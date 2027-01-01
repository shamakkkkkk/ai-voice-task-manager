import { expect, test } from './app.ts';

test('the app opens and works without a connection, and catches up later', async ({ app, page, context }) => {
  await app.open('/', { now: true }); // a frozen clock would hide from the page which files it has loaded
  await app.type('Buy milk');
  await app.saved();
  // The page has told the worker what to keep.
  await expect.poll(() => page.evaluate(async () => (await (await caches.open('app-v2')).keys()).length)).toBeGreaterThan(5);

  await context.setOffline(true);
  await page.reload();
  await expect(app.row('Buy milk')).toBeVisible();
  await app.type('Call Anna tomorrow at 9');
  await expect(app.receipt).toContainText('Call Anna');
  await page.getByRole('checkbox', { name: 'Mark as done: Buy milk' }).click();
  await expect(app.board).toContainText('2 changes will be saved');
  await page.reload();
  await expect(app.group('Tomorrow')).toContainText('Call Anna');

  await context.setOffline(false);
  await app.saved();
  await expect(app.board).not.toContainText('Offline');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(app.group('Tomorrow')).toContainText('Call Anna');
  await expect(page.getByRole('button', { name: /Finished/ })).toBeVisible();
});
