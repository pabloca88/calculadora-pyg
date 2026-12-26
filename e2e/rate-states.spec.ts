import { test, expect, type Page } from '@playwright/test';
import { fulfillJson, enterAmount } from './helpers';

/** What the page says about its rates: live, saved, manual or missing. */

const PYG = {
  rate: { compra: 5900, venta: 6180, updatedAt: '26/12/2026 12:05' },
  source: 'chaco',
  chacoVia: 'push',
  cachedAt: '2026-12-26T15:05:00.000Z',
};
const ARS = [
  { casa: 'oficial', venta: 1655 },
  { casa: 'tarjeta', venta: 2151.5 },
];

const mockOnline = async (page: Page) => {
  await page.route('**/api/pyg-rates', fulfillJson(PYG));
  await page.route('https://dolarapi.com/**', fulfillJson(ARS));
};
const mockOffline = async (page: Page) => {
  await page.route('**/api/pyg-rates', (route) => route.abort('internetdisconnected'));
  await page.route('https://dolarapi.com/**', (route) => route.abort('internetdisconnected'));
};
/** Rates saved on 17/12/2026 at 12:10 Paraguay time (15:10 UTC). */
const seedOldRates = (page: Page) =>
  page.addInitScript(() => {
    const timestamp = Date.parse('2026-12-17T15:10:00Z');
    localStorage.setItem('pyg_calc_house_rates_cache_v3', JSON.stringify({
      data: { rate: { compra: 5900, venta: 6180, updatedAt: '17/12/2026 12:05', source: 'api' }, houseSource: 'chaco', cachedAt: '' },
      timestamp,
    }));
    localStorage.setItem('pyg_calc_v7_ars', JSON.stringify({
      rates: { oficial: 1655, tarjeta: 2151.5, mep: null, cripto: null, custom: null },
      timestamp,
    }));
  });

const box = (page: Page, i: number) => page.locator('.result-box').nth(i);

test.describe('rate status', () => {
  test('fresh rates say "en vivo" and nothing says LIVE', async ({ page }) => {
    await mockOnline(page);
    await page.goto('/');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
    await expect(page.locator('.ars-status')).toHaveText('en vivo');
    await expect(page.locator('body')).not.toContainText('LIVE');
  });

  test('offline with old saved rates: numbers stay, dated, never "en vivo"', async ({ page }) => {
    await seedOldRates(page);
    await mockOffline(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await enterAmount(page, '550000');

    await expect(box(page, 0).locator('.result-box-value')).toHaveText('89,00');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟡 sin conexión · tasa del 17/12 12:05');
    await expect(page.locator('.ars-status')).toHaveText('🟡 sin conexión · tasa del 17/12 12:10');
    for (const i of [1, 2]) await expect(box(page, i).locator('.result-box-label')).toContainText('🟡 del 17/12 12:10');
    await expect(page.locator('body')).not.toContainText('en vivo');
  });

  test('the dated label never cuts a long amount short at 320px', async ({ page }) => {
    await seedOldRates(page);
    await mockOffline(page);
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto('/');
    await enterAmount(page, '55000000');
    await expect(box(page, 2).locator('.result-box-value')).toHaveText('19.147.653,72');
    for (const value of await page.locator('.result-box-value').all()) {
      expect(await value.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    }
  });

  test('losing the connection on an open page turns "en vivo" into a dated rate, and back', async ({ page }) => {
    await mockOnline(page);
    await page.clock.install({ time: new Date('2026-12-26T15:10:00Z') });
    await page.goto('/');
    const label = box(page, 0).locator('.result-box-label');
    await expect(label).toHaveText('🟢 en vivo');

    await page.unrouteAll();
    await mockOffline(page);
    await page.clock.fastForward(46 * 60 * 1000);
    await expect(label).toHaveText('🟡 sin conexión · tasa del 26/12 12:05');

    await page.unrouteAll();
    await mockOnline(page);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(label).toHaveText('🟢 en vivo');
    await expect(page.locator('.ars-status')).toHaveText('en vivo');
  });

  test('a manual rate says "tasa manual"', async ({ page }) => {
    await mockOnline(page);
    await page.goto('/');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
    await page.locator('.casa-cambio-input-row input').fill('6400');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('✏️ tasa manual');
    await page.getByRole('button', { name: /Usar automático/ }).click();
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
  });
});
