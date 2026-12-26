import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount } from './helpers';

/** The cheapest method is stated right under the amount, before anything else. */

const open = async (page: Page, arsOk = true) => {
  await page.route('**/api/pyg-rates', fulfillJson({
    rate: { compra: 5900, venta: 6180, updatedAt: '26/12/2026 12:05' },
    source: 'chaco',
    cachedAt: '2026-12-26T15:05:00.000Z',
  }));
  await page.route('https://dolarapi.com/**', arsOk
    ? fulfillJson([{ casa: 'oficial', venta: 1655 }, { casa: 'tarjeta', venta: 2151.5 }])
    : (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await expect(page.locator('.result-box-label').first()).toHaveText('🟢 en vivo', { timeout: 15000 });
  await expect(page.locator('.ars-status')).toHaveText(arsOk ? 'en vivo' : 'Error', { timeout: 15000 });
};
const line = (page: Page) => page.locator('.cheapest-line');

test('winner in dollars: method, U$D amount and its AR$ equivalent, same as its card', { tag: '@sanity' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(line(page)).toHaveCount(0); // nothing typed yet
  await enterAmount(page, '550000');

  await expect(line(page)).toHaveText('Más barato: Efectivo USD · U$D 89,00 ≈ AR$147.289,64');
  const winner = page.locator('.payment-card.cheapest');
  await expect(winner).toHaveCount(1);
  await expect(winner).toContainText('Efectivo USD');
  await expect(winner.locator('.payment-card-value')).toHaveText('U$D 89,00');

  const input = (await page.locator('#pyg-display').boundingBox())!;
  const text = (await line(page).boundingBox())!;
  expect(text.y - (input.y + input.height)).toBeLessThanOrEqual(12);
});

test('winner in pesos (calibrated DollarApp): AR$ amount, no "≈"', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_dollarapp',
    JSON.stringify({ rate: 6250, measuredAt: '2026-12-20', ventaAtCalibration: 6180 })));
  await open(page);
  await enterAmount(page, '550000');
  await expect(line(page)).toHaveText('Más barato: ARQ / DollarApp · AR$145.640,00');
  await expect(page.locator('.payment-card.cheapest .payment-card-value')).toHaveText('AR$145.640,00');
});

test('no winner (AR$ rates missing) → no line', async ({ page }) => {
  await open(page, false);
  await enterAmount(page, '550000');
  await expect(page.locator('.result-box-value').first()).toHaveText('89,00');
  await expect(line(page)).toHaveCount(0);
});

test('payment cards come before the USD → ARS rates; a long amount fits at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page);
  await enterAmount(page, '55000000');
  const cards = (await page.locator('.payment-card').last().boundingBox())!;
  const rates = (await page.locator('.ars-section').boundingBox())!;
  expect(cards.y + cards.height).toBeLessThanOrEqual(rates.y);
  expect(await line(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
