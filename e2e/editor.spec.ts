import { expect, test } from './app.ts';

test('a task can be written down with a form', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button', { name: 'New task' }).click();
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await expect(dialog.getByLabel('What to do')).toBeFocused();
  await dialog.getByLabel('What to do').fill('Swimming');
  await dialog.getByRole('button', { name: 'Tomorrow' }).click();
  await dialog.getByLabel('Time').fill('18:30');
  await dialog.getByText('Urgent').click();
  await expect(dialog.getByLabel('Repeat')).toBeHidden(); // what is rarely needed stays out of the way
  await dialog.getByText('More options').click();
  await dialog.getByLabel('Repeat').selectOption('Every week');
  await dialog.getByRole('button', { name: 'Tue', exact: true }).click();
  await dialog.getByLabel('Tags').fill('#Sport fun');
  await dialog.getByLabel('Notes').fill('Take the blue bag');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  const row = app.row('Swimming');
  await expect(row).toContainText('6:30 PM');
  await expect(row).toContainText('every Tuesday and Thursday');
  await expect(row).toContainText('#sport');
  await expect(row).toContainText('Take the blue bag');
});

test('a task can be changed and deleted', async ({ app, page }) => {
  await app.open();
  await app.type('Call the bank on Friday at 11');
  await app.row('Call the bank').locator('.row-body').click();
  const dialog = page.getByRole('dialog', { name: 'Task' });
  await expect(dialog.locator('input[type=date]')).toHaveValue('2026-09-18');
  await dialog.getByLabel('What to do').fill('Visit the bank');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(app.row('Visit the bank')).toContainText('11 AM');

  await app.row('Visit the bank').locator('.row-body').click();
  await dialog.getByRole('button', { name: 'Delete' }).click();
  await expect(app.board).toContainText('The list is empty');
  await page.locator('.toast', { hasText: 'Deleted' }).getByRole('button', { name: 'Undo' }).click();
  await expect(app.row('Visit the bank')).toBeVisible();
});

test('the next task can be opened while the last one is still sliding away', async ({ app, page }) => {
  await app.open();
  await app.type('Buy milk');
  await app.type('Call Anna');
  const [first, second] = [app.row('Buy milk').locator('.row-body'), app.row('Call Anna').locator('.row-body')];
  await first.click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await second.click();
  await page.waitForTimeout(500);
  await expect(page.getByLabel('What to do')).toHaveValue('Call Anna');
});

test('Escape closes the form without saving', async ({ app, page }) => {
  await app.open();
  await app.type('Buy milk');
  await app.row('Buy milk').locator('.row-body').click();
  await page.getByLabel('What to do').fill('Buy oat milk');
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(app.row('Buy milk')).toBeVisible();
});

test('a rule that only a phrase can set is kept by the form', async ({ app, page }) => {
  await app.open();
  await app.type('Change the filter every 2 weeks on Monday');
  await app.row('Change the filter').locator('.row-body').click();
  const dialog = page.getByRole('dialog', { name: 'Task' });
  await expect(dialog.getByLabel('Repeat').locator('option:checked')).toHaveText('Every 2 weeks'); // open, because the task has a rule
  await dialog.getByLabel('What to do').fill('Change the water filter');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(app.row('Change the water filter')).toContainText('every 2 weeks');
});
