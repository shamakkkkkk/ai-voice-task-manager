import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './app.ts';

async function check(page: Page): Promise<void> {
  // Colours are measured at rest, not while something is still fading in.
  await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getTiming().iterations !== Infinity).map((a) => a.finished)));
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')} (${v.nodes[0]?.failureSummary ?? ''})`)).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme });

    test('the empty app', async ({ app, page }) => {
      await app.open();
      await check(page);
    });

    test('a full list with a result', async ({ app, page }) => {
      await app.open();
      await app.fillWithExamples();
      await page.getByRole('button', { name: /Finished/ }).click();
      await app.type('Send the report on Friday at 3, urgent #work');
      await check(page);
    });

    test('the settings', async ({ app, page }) => {
      await app.open();
      await page.getByRole('button', { name: 'Settings' }).click();
      await check(page);
    });

    test('the form', async ({ app, page }) => {
      await app.open();
      await app.type('Water the plants every Monday #home');
      await app.row('Water the plants').locator('.row-body').click();
      await check(page);
    });

    test('the recorder at work', async ({ app, page }) => {
      await app.open('/', { phrase: 'Call mom tomorrow at 5pm' });
      await page.locator('.mic:visible').last().click();
      await expect(page.locator('.said')).toHaveText('Call mom tomorrow at 5pm');
      await check(page);
    });
  });
}
