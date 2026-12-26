import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount, haveWallets, waitForRates, REFERENCE_PYG } from './helpers';

/** The shop's own rate takes part in "Más barato" like any other method. */

const SHOP = 'Efectivo USD (tasa del local)';
const rateField = (page: Page) => page.getByLabel('Tasa del local (opcional)');
const cheapest = (page: Page) => page.locator('.cheapest-card > *');
const winners = (page: Page) => page.locator('.payment-card.cheapest .payment-card-title');

const open = async (page: Page, compra = REFERENCE_PYG.rate.compra) => {
  await page.route('**/api/pyg-rates', fulfillJson({ ...REFERENCE_PYG, rate: { ...REFERENCE_PYG.rate, compra, venta: compra + 280 } }));
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
};

/**
 * The shop wins when it takes each dollar for more guaraníes than the house
 * pays for it: ₲5.900 wins against a house that buys at ₲5.460...
 */
test('a shop at ₲5.900 wins over a house that buys at ₲5.460', { tag: '@sanity' }, async ({ page }) => {
  await open(page, 5460);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Efectivo USD · U$D 100,73', '≈ AR$166.712']);

  await rateField(page).fill('5900');
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', `${SHOP} · U$D 93,22`, '≈ AR$154.280']);
  await expect(winners(page)).toHaveText([SHOP]);
  const card = page.locator('.payment-card').last();
  await expect(card.locator('.payment-card-value')).toHaveText('U$D 93,22');
  await expect(card.locator('.payment-card-label')).toHaveText('Tasa del local ₲5.900 · ≈ AR$154.279,66');
});

/** ...and loses against one that buys at ₲6.000: the same dollars buy less. */
test('a shop at ₲5.900 loses to a house that buys at ₲6.000', async ({ page }) => {
  await open(page, 6000);
  await rateField(page).fill('5900');
  await expect(page.locator('.payment-card')).toHaveCount(3);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Efectivo USD · U$D 91,67', '≈ AR$151.708']);
  await expect(winners(page)).toHaveText(['Efectivo USD']);
});

test('the shop also competes with a calibrated DollarApp', async ({ page }) => {
  await haveWallets(page, 'arq-dolarapp');
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_dollarapp',
    JSON.stringify({ rate: 6250, measuredAt: '2026-12-20', ventaAtCalibration: 6180 })));
  await open(page);
  await expect(winners(page)).toHaveText(['ARQ / DollarApp']);
  await rateField(page).fill('6249');
  await expect(winners(page)).toHaveText(['ARQ / DollarApp']);
  await rateField(page).fill('6300');
  await expect(winners(page)).toHaveText([SHOP]);
  // The shop's rate says nothing about the market: DollarApp's estimate stays.
  await expect(page.locator('.payment-card').nth(1).locator('.payment-card-value')).toHaveText('AR$145.640,00');
});

test('same rate as the house pays (₲5.900 on 26/12/2026) → both are shown as cheapest', async ({ page }) => {
  await open(page);
  await rateField(page).fill('5900');
  await expect(cheapest(page).nth(1)).toHaveText(`Efectivo USD y ${SHOP} · U$D 93,22`);
  await expect(winners(page)).toHaveText(['Efectivo USD', SHOP]);
});

test('clearing the field, or a rate out of range, takes the shop out', async ({ page }) => {
  await open(page, 5460);
  await rateField(page).fill('5900');
  await expect(winners(page)).toHaveText([SHOP]);
  await rateField(page).fill('59000');
  await expect(winners(page)).toHaveText(['Efectivo USD']);
  await expect(page.locator('.payment-card')).toHaveCount(2);
  await rateField(page).fill('5900');
  await page.getByRole('button', { name: 'Borrar' }).click();
  await expect(rateField(page)).toHaveValue('');
  await expect(page.locator('.payment-card')).toHaveCount(2);
  await expect(winners(page)).toHaveText(['Efectivo USD']);
});

for (const width of [298, 320, 390]) {
  test(`a winning shop fits at ${width}px without breaking an amount`, async ({ page }) => {
    await page.setViewportSize({ width: width === 298 ? 322 : width, height: 844 }); // 298px card: closed Duo
    await open(page, 5460);
    await rateField(page).fill('5900');
    for (const amount of ['550000', '999999999']) {
      await enterAmount(page, amount);
      await expect(winners(page)).toHaveText([SHOP]);
      const lines = await page.locator('.cheapest-card-amount, .cheapest-card-ars').evaluateAll((els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight))));
      expect(lines, amount).toEqual([1, 1]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    }
  });
}

/**
 * The typical tourist: ₲550.000 at a shop that takes dollars at its own ₲5.900,
 * with the tourist discount, at the 26/12/2026 rates (compra 5.900, venta 6.180,
 * oficial 1.655, tarjeta 2.151,50). Every method pays ₲500.000, so the rate alone
 * decides: Wallbit's dollar buys about ₲6.059 (venta ÷ 1,02), against ₲5.900 at
 * the house and at the shop, which tie.
 */
test('typical tourist: every method without IVA, Wallbit wins', { tag: '@sanity' }, async ({ page }) => {
  await haveWallets(page, 'mercado-pago', 'wallbit');
  await open(page);
  await rateField(page).fill('5900');
  await page.getByRole('switch', { name: 'Descuento turista (sin IVA)' }).click();

  await expect(page.locator('.payment-card-title')).toHaveText(['Tarjeta banco argentino', 'Mercado Pago', 'Wallbit', 'Efectivo USD', SHOP]);
  await expect(page.locator('.payment-card-value')).toHaveText(['AR$174.069,58', 'AR$174.069,58', 'U$D 82,52', 'U$D 84,75', 'U$D 84,75']);
  await expect(page.locator('.payment-card-label').nth(2)).toContainText('≈ AR$136.577,67');
  await expect(page.locator('.payment-card-label').last()).toHaveText('Tasa del local ₲5.900 · ≈ AR$140.254,24 · sin IVA');
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin IVA', 'Wallbit · U$D 82,52', '≈ AR$136.578']);
  await expect(winners(page)).toHaveText(['Wallbit']);

  // Where it turns around: the shop has to beat Wallbit's rate.
  await rateField(page).fill('6050');
  await expect(winners(page)).toHaveText(['Wallbit']);
  await rateField(page).fill('6070');
  await expect(winners(page)).toHaveText([SHOP]);
});

test('typical tourist who calibrated Wallbit at ₲6.250: it wins by more', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_wallbit',
    JSON.stringify({ rate: 6250, measuredAt: new Date().toISOString().slice(0, 10), ventaAtCalibration: 6180 })));
  await haveWallets(page, 'mercado-pago', 'wallbit');
  await open(page);
  await rateField(page).fill('5900');
  await page.getByRole('switch', { name: 'Descuento turista (sin IVA)' }).click();
  await expect(page.locator('.payment-card-value')).toHaveText(['AR$174.069,58', 'AR$174.069,58', 'U$D 80,00', 'U$D 84,75', 'U$D 84,75']);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin IVA', 'Wallbit · U$D 80,00', '≈ AR$132.400']);
});
