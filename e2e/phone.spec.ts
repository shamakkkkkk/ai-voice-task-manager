import { expect, test } from './app.ts';

test('nothing sticks out sideways, even on the narrowest phones', async ({ app, page }) => {
  await app.open();
  await app.fillWithExamples();
  await app.type('Call Alexandra-Konstantinopolskaya about the verylongwordwithoutanyspacesinitwhatsoeverreally tomorrow at 11:45');
  for (const width of [320, 360, 412]) {
    await page.setViewportSize({ width, height: 700 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px`).toBeLessThanOrEqual(width);
    for (const button of ['Tap and speak', 'New task', 'Settings', 'Undo']) await expect(page.getByRole('button', { name: button }), `${button} at ${width}px`).toBeInViewport({ ratio: 1 });
  }
});

test('the language can be changed even where it has no room on top', async ({ app, page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await app.open();
  await app.fillWithExamples();
  await expect(page.getByRole('button', { name: 'RU', exact: true })).toBeHidden();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Русский' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  expect(await page.evaluate(() => document.documentElement.scrollWidth), 'Russian words are longer').toBeLessThanOrEqual(320);
});

test('the recorder opens for talking and folds away afterwards', async ({ app, page }) => {
  await app.open('/', { phrase: 'Buy milk today' });
  await expect(page.locator('.stage')).toBeHidden();
  await page.getByRole('button', { name: 'Tap and speak' }).click();
  await expect(page.locator('.stage')).toBeVisible();
  await expect(app.receipt).toContainText('Buy milk');
  await expect(page.locator('.stage')).toBeHidden();
  await app.receipt.getByRole('button', { name: 'Undo' }).click();
  await expect(app.board).toContainText('The list is empty');
});

test('problems are visible on the folded recorder too', async ({ app, page }) => {
  await app.open();
  await page.route('**/api/**', (route) => route.fulfill({ status: 500, body: '{}' }));
  await app.composer.fill('buy');
  await app.composer.press('Enter');
  await expect(page.locator('.receipt, .problem')).toBeVisible();
});

test('a task opens as a sheet that fits the screen', async ({ app, page }) => {
  await app.open();
  await app.type('Buy milk today');
  await app.row('Buy milk').locator('.row-body').tap();
  const dialog = page.getByRole('dialog', { name: 'Task' });
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeInViewport({ ratio: 1 });
  const [box, screen] = [await dialog.boundingBox(), page.viewportSize()!];
  expect(box!.width).toBe(screen.width);
});
