import type { Page } from '@playwright/test';
import { expect, test } from './app.ts';

/** Waits until the worker has kept the page and every file that it has loaded. A frozen clock would hide them from it. */
const kept = (page: Page) =>
  expect.poll(() => page.evaluate(async () => {
    const cache = await caches.open('app-v2');
    const files = performance.getEntriesByType('resource').map((entry) => entry.name).filter((name) => name.includes('/_next/static/'));
    const found = await Promise.all([location.pathname, ...files].map((url) => cache.match(url)));
    return files.length > 5 && found.every(Boolean);
  }), 'kept for later').toBe(true);

test('the app opens and works without a connection, and catches up later', async ({ app, page, context }) => {
  await app.open('/', { now: true });
  await app.type('Buy milk');
  await app.saved();
  await kept(page);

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

for (const path of ['/ru', '/']) {
  test(`without a connection, Russian stays Russian at ${path}`, async ({ app, page, context }) => {
    await app.open(path, { now: true });
    if (path === '/') await page.getByRole('button', { name: 'RU' }).click();
    await kept(page);
    await expect.poll(() => page.evaluate(async () => /<html[^>]* lang="ru"/.test(await (await caches.match(location.pathname))!.text()))).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(app.board).toContainText('На сегодня ничего нет');
  });
}

test('a file that arrives after the worker is kept too', async ({ app, page }) => {
  const html = await (await page.request.get('/')).text();
  const isLate = ({ pathname }: URL) => pathname.startsWith('/_next/static/') && pathname.endsWith('.js') && !html.includes(pathname);
  await page.route(isLate, async (route) => {
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
    await page.waitForTimeout(300);
    await route.continue();
  });
  const late = page.waitForResponse((response) => isLate(new URL(response.url())));
  await app.open('/', { now: true });
  await (await late).finished();
  await kept(page);
});
