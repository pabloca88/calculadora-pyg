import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount, haveWallets } from './helpers';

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
const card = (page: Page) => page.locator('.cheapest-card');
const rows = (page: Page) => page.locator('.cheapest-card > *');

/** Lines each amount in the card is drawn on (1 = never broken), and whether it stays inside. */
const amountLines = (page: Page) => page.evaluate(() => {
  const box = document.querySelector('.cheapest-card')!.getBoundingClientRect();
  return [...document.querySelectorAll('.cheapest-card-label, .cheapest-card-amount, .cheapest-card-ars')].map((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const { height } = el.getBoundingClientRect();
    return {
      lines: Math.round(height / parseFloat(getComputedStyle(el).lineHeight)),
      inside: range.getBoundingClientRect().right <= box.right,
    };
  });
});

test('winner in dollars: method, U$D amount and its AR$ equivalent, same as its card', { tag: '@sanity' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(card(page)).toHaveCount(0); // nothing typed yet
  await enterAmount(page, '550000');

  await expect(rows(page)).toHaveText(['⭐ Más barato', 'Efectivo USD · U$D 93,22', '≈ AR$154.280']);
  const winner = page.locator('.payment-card.cheapest');
  await expect(winner).toHaveCount(1);
  await expect(winner).toContainText('Efectivo USD');
  await expect(winner.locator('.payment-card-value')).toHaveText('U$D 93,22');

  const input = (await page.locator('#pyg-display').boundingBox())!;
  const text = (await card(page).boundingBox())!;
  expect(text.y - (input.y + input.height)).toBeLessThanOrEqual(12);
});

test('winner in pesos (calibrated DollarApp): AR$ amount, no "≈" row', async ({ page }) => {
  await haveWallets(page, 'arq-dolarapp');
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_dollarapp',
    JSON.stringify({ rate: 6250, measuredAt: '2026-12-20', ventaAtCalibration: 6180 })));
  await open(page);
  await enterAmount(page, '550000');
  await expect(rows(page)).toHaveText(['⭐ Más barato', 'ARQ / DollarApp · AR$145.640,00']);
  await expect(page.locator('.payment-card.cheapest .payment-card-value')).toHaveText('AR$145.640,00');
});

test('no winner (AR$ rates missing) → no card', async ({ page }) => {
  await open(page, false);
  await enterAmount(page, '550000');
  await expect(page.locator('.result-box-value').first()).toHaveText('89,00');
  await expect(card(page)).toHaveCount(0);
});

test('payment cards come before the USD → ARS rates; a long amount fits at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await open(page);
  await enterAmount(page, '55000000');
  const cards = (await page.locator('.payment-card').last().boundingBox())!;
  const rates = (await page.locator('.ars-section').boundingBox())!;
  expect(cards.y + cards.height).toBeLessThanOrEqual(rates.y);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('closed iPhone Duo (298px card): method and amount share a row', async ({ page }) => {
  await page.setViewportSize({ width: 382, height: 678 });
  await open(page);
  await enterAmount(page, '550000');
  await page.addStyleTag({ content: ':root { --strip-right: 84px }' });
  expect((await page.locator('.calculator-body').boundingBox())!.width).toBe(298);
  const method = (await page.locator('.cheapest-card-method').boundingBox())!;
  const amount = (await page.locator('.cheapest-card-amount').boundingBox())!;
  expect(amount.y).toBe(method.y);
});

test('a tie shows both methods', async ({ page }) => {
  // A calibrated DollarApp at exactly the compra costs the same as cash dollars.
  await haveWallets(page, 'arq-dolarapp');
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_dollarapp',
    JSON.stringify({ rate: 5900, measuredAt: '2026-12-20', ventaAtCalibration: 6180 })));
  await open(page);
  await enterAmount(page, '550000');
  await expect(rows(page)).toHaveText(['⭐ Más barato', 'ARQ / DollarApp y Efectivo USD · AR$154.279,66']);
  await expect(page.locator('.payment-card.cheapest')).toHaveCount(2);
});

for (const width of [320, 390, 480]) {
  test(`the card never breaks an amount and its text is at least 12px (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    for (const amount of ['550000', '55000000', '999999999']) {
      await enterAmount(page, amount);
      expect(await amountLines(page), amount).toEqual(Array(3).fill({ lines: 1, inside: true }));
    }
    const sizes = await rows(page).evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });
}
