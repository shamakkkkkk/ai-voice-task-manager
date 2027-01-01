import { expect, test } from './app.ts';

test('the app starts in English for everybody and remembers another choice', async ({ browser }) => {
  const context = await browser.newContext({ locale: 'ru-RU' });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.getByRole('button', { name: 'RU', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Нажмите и говорите' })).toBeVisible();
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await page.getByRole('button', { name: 'EN', exact: true }).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await context.close();
});

test('each language has its own address, and wrong addresses are a 404', async ({ page, request }) => {
  await page.goto('/ru');
  await expect(page).toHaveTitle('AI Voice Task Manager');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  const lost = await page.goto('/nowhere');
  expect(lost?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: '404' })).toBeVisible();
  for (const path of ['/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/icon-192.png', '/sw.js']) expect((await request.get(path)).status(), path).toBe(200);
});

test('search engines find one address for each language', async ({ page, request }) => {
  const pathOf = async (link: string) => new URL((await page.locator(link).getAttribute('href'))!).pathname;
  for (const [address, canonical] of [['/', '/'], ['/en', '/'], ['/ru', '/ru']] as const) {
    await page.goto(address);
    expect(await pathOf('link[rel=canonical]'), address).toBe(canonical);
    expect(await pathOf('link[hreflang=en]')).toBe('/');
    expect(await pathOf('link[hreflang=ru]')).toBe('/ru');
  }
  const places = [...(await (await request.get('/sitemap.xml')).text()).matchAll(/<loc>(.*?)<\/loc>/g)];
  expect(places.map(([, url]) => new URL(url!).pathname)).toEqual(['/', '/ru']);
});

test('the chosen theme is there before the first paint', async ({ app, page }) => {
  await app.open();
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Dark' }).click();
  await page.reload({ waitUntil: 'commit' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(17, 19, 23)');
  // On a phone the bars of the browser match, although the device itself is set to light.
  for (const bar of await page.locator('meta[name=theme-color]').all()) await expect(bar).toHaveAttribute('content', '#111317');
});

test('nothing on the page asks another server for anything', async ({ app, page }) => {
  const others: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).hostname !== 'localhost' && !r.url().startsWith('blob:') && !r.url().startsWith('data:')) others.push(r.url());
  });
  await app.open();
  await app.type('Buy milk');
  await app.saved();
  expect(others).toEqual([]);
});

test('the date and an invitation are there before any script has loaded', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-09-16T14:20:00+02:00'));
  await page.route('**/_next/static/chunks/*.js', (route) => route.abort());
  for (const [path, date, invitation] of [['/en', /Wednesday,\s*September 16/, 'The list is empty'], ['/ru', /Среда,\s*16 сентября/, 'Список пуст']] as const) {
    await page.goto(path);
    await expect(page.locator('h2')).toHaveText(date);
    await expect(page.getByRole('heading', { name: invitation })).toBeVisible();
  }
  // Somebody whose list is still on its way must not read that it is empty.
  await page.evaluate(() => localStorage.setItem('tasks:list', '[{}]'));
  await page.reload();
  await expect(page.locator('.skeleton')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Список пуст' })).toBeHidden();
});
