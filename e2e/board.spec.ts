import { expect, test } from './app.ts';

test('a finished task moves down and Ctrl+Z brings it back', async ({ app, page }) => {
  await app.open();
  await app.type('Buy milk today');
  await page.getByRole('checkbox', { name: 'Mark as done: Buy milk' }).click();
  await expect(app.group('Today')).toHaveCount(0);
  await expect(app.board).toContainText('Everything is done');
  await page.getByRole('button', { name: /Finished/ }).click();
  await expect(page.getByRole('checkbox', { name: 'Put back: Buy milk' })).toBeChecked();
  await page.locator('h2').click(); // leaves the text field, where Ctrl+Z belongs to the text
  await page.keyboard.press('Control+z');
  await expect(app.group('Today')).toContainText('Buy milk');
});

test('a repeating task comes back on its next day', async ({ app, page }) => {
  await app.open();
  await app.type('Go for a run every day');
  await page.getByRole('checkbox', { name: 'Mark as done: Go for a run' }).click();
  await expect(app.group('Tomorrow')).toContainText('Go for a run');
});

test('a task can be dragged onto a day', async ({ app, page }) => {
  await app.open();
  await app.type('Pick up the parcel today');
  await app.row('Pick up the parcel').locator('.row-inner').dragTo(page.getByRole('button', { name: /Sat 19/ }));
  await expect(app.group('This week')).toContainText('Pick up the parcel');
});

test('the list can be narrowed down by day and by words', async ({ app, page }) => {
  await app.open();
  await app.fillWithExamples();
  await page.getByRole('button', { name: /Thu 17/ }).click();
  await expect(app.board.locator('.group h3')).toHaveText(['Tomorrow3']);
  await page.getByRole('button', { name: 'New task' }).click(); // for the day that is being looked at
  await expect(page.getByRole('dialog').locator('input[type=date]')).toHaveValue('2026-09-17');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Show all' }).click();
  await expect(app.board.locator('.group h3').first()).toHaveText('Overdue1');

  await page.getByRole('button', { name: /Sun 20/ }).click();
  await expect(app.board).toContainText('Nothing planned for this day');
  await page.getByRole('button', { name: 'Show all' }).click();

  await page.keyboard.press('/');
  await page.keyboard.type('invoice');
  await expect(app.board.locator('.row')).toHaveCount(1);
  await page.locator('#search').fill('#home');
  await expect(app.board.locator('.row')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(app.board.locator('.group').first()).toContainText('Overdue');
});

test('a search that fits only a finished task shows it', async ({ app, page }) => {
  await app.open();
  await app.fillWithExamples();
  await expect(app.row('Book the train tickets')).toHaveCount(0);
  await page.getByRole('button', { name: 'Search' }).click();
  await page.locator('#search').fill('tickets');
  await expect(app.row('Book the train tickets')).toBeVisible();
  await expect(app.board).not.toContainText('Nothing matches');
  await page.locator('#search').fill('submarine');
  await expect(app.board).toContainText('Nothing matches');
});

test('everything overdue moves to today at once', async ({ app }) => {
  await app.open();
  await app.fillWithExamples();
  await app.group('Overdue').getByRole('button', { name: 'Move to today' }).click();
  await expect(app.group('Overdue')).toHaveCount(0);
  await expect(app.group('Today')).toContainText('Renew the library card');
});

test('finished tasks can be cleared and brought back', async ({ app, page }) => {
  await app.open();
  await app.fillWithExamples();
  await page.getByRole('button', { name: /Finished/ }).click();
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.getByRole('button', { name: /Finished/ })).toHaveCount(0);
  await page.locator('.toast').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: /Finished/ })).toBeVisible();
});

test('the keyboard focus moves on when a row goes away', async ({ app, page }) => {
  await app.open();
  await app.type('First thing today');
  await app.type('Second thing today');
  await page.getByRole('checkbox', { name: 'Mark as done: First thing' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('checkbox', { name: 'Mark as done: Second thing' })).toBeFocused();
});

test('two tabs show the same list', async ({ app, page, context }) => {
  await app.open();
  const second = await context.newPage();
  await second.goto('/');
  await app.type('Buy milk');
  await expect(second.locator('.row')).toContainText('Buy milk');
  await page.getByRole('checkbox', { name: 'Mark as done: Buy milk' }).click();
  await expect(second.locator('.row')).toHaveCount(0);
});

test('all data can be deleted for good', async ({ app, page }) => {
  await app.open();
  await app.type('A secret');
  await app.saved();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Delete all my data' }).click();
  await page.getByRole('button', { name: 'Delete everything' }).click();
  await expect(app.board).toContainText('The list is empty');
  await page.reload();
  await expect(app.board).toContainText('The list is empty');
});
