import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { fulfillJson, enterAmount } from './helpers';

/** The production app must open with no internet, once it was opened online. */

const box = (page: Page, i: number) => page.locator('.result-box').nth(i);

/** First visit, online: waits until the service worker has saved the app. */
const openOnline = async (context: BrowserContext, page: Page) => {
  await context.route('**/api/pyg-rates', fulfillJson({
    rate: { compra: 5900, venta: 6180, updatedAt: '26/12/2026 12:05' },
    source: 'chaco',
    cachedAt: '2026-12-26T15:05:00.000Z',
  }));
  await context.route('https://dolarapi.com/**', fulfillJson([{ casa: 'oficial', venta: 1655 }, { casa: 'tarjeta', venta: 2151.5 }]));
  await page.goto('/');
  await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
  await expect(page.locator('.ars-status')).toHaveText('en vivo');
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
};
const goOffline = async (context: BrowserContext) => {
  await context.unrouteAll();
  await context.setOffline(true);
};

test('opens offline with the saved rates, dated, and the same numbers', async ({ context, page }) => {
  await openOnline(context, page);
  await goOffline(context);
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('/');
  await enterAmount(reopened, '550000');
  await expect(box(reopened, 0).locator('.result-box-label')).toContainText('🟡 sin conexión · tasa del 26/12 12:05');
  await expect(reopened.locator('.ars-status')).toContainText('🟡 sin conexión · tasa del');
  await expect(reopened.locator('body')).not.toContainText('en vivo');
  await expect(reopened.locator('.result-box-value')).toHaveText(['89,00', '147.289,64', '191.476,54']);
  await expect(reopened.locator('.cheapest-line')).toHaveText('Más barato: Efectivo USD · U$D 89,00 ≈ AR$147.289,64');
  // Styles, font and logo come from the device too.
  expect(await reopened.evaluate(async () => {
    await document.fonts.ready;
    return {
      background: getComputedStyle(document.body).backgroundColor,
      font: [...document.fonts].some((f) => f.status === 'loaded'),
      logo: document.querySelector<HTMLImageElement>('.header-logo')!.naturalWidth > 0,
    };
  })).toEqual({ background: 'rgb(0, 56, 168)', font: true, logo: true });
});

test('opens offline with nothing saved: rate missing, and recovers when back online', async ({ context, page }) => {
  await openOnline(context, page);
  await goOffline(context);
  await page.evaluate(() => localStorage.clear());
  await page.goto('/?utm_source=whatsapp');
  await enterAmount(page, '550000');
  await expect(page.locator('.empty-state-mini')).toHaveText('Falta la tasa de cambio');
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();

  await context.setOffline(false);
  await openOnline(context, page);
});

test('the service worker never stores a rate', async ({ context, page }) => {
  await openOnline(context, page);
  await page.reload();
  await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
  const stored = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url);
    }
    return urls;
  });
  expect(stored.length).toBeGreaterThan(0);
  expect(stored.filter((url) => /dolarapi|\/api\/(?!.*\.js)/.test(url))).toEqual([]);
});
