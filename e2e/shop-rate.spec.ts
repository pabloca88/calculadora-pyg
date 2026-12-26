import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount, waitForRates, REFERENCE_PYG } from './helpers';

/** The shop's own rate takes part in "Más barato" like any other method. */

const SHOP = 'Efectivo USD (tasa del local)';
const rateField = (page: Page) => page.getByLabel('Tasa del local (opcional)');
const cheapest = (page: Page) => page.locator('.cheapest-card > *');
const winners = (page: Page) => page.locator('.payment-card.cheapest .payment-card-title');

const open = async (page: Page, venta = REFERENCE_PYG.rate.venta) => {
  await page.route('**/api/pyg-rates', fulfillJson({ ...REFERENCE_PYG, rate: { ...REFERENCE_PYG.rate, compra: venta - 280, venta } }));
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
};

/**
 * The shop wins when it takes each dollar for more guaraníes than the house:
 * ₲5.900 wins against a house at ₲5.740 (12/10/2026)...
 */
test('Adidas: a shop at ₲5.900 wins over a house at ₲5.740', { tag: '@sanity' }, async ({ page }) => {
  await open(page, 5740);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Efectivo USD · U$D 95,82', '≈ AR$158.580']);

  await rateField(page).fill('5900');
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', `${SHOP} · U$D 93,22`, '≈ AR$154.280']);
  await expect(winners(page)).toHaveText([SHOP]);
  const card = page.locator('.payment-card').last();
  await expect(card.locator('.payment-card-value')).toHaveText('U$D 93,22');
  await expect(card.locator('.payment-card-label')).toHaveText('Tasa del local ₲5.900 · ≈ AR$154.279,66');
});

/** ...and loses against one at ₲6.180 (26/12/2026): the same dollars buy less. */
test('Adidas: a shop at ₲5.900 loses to a house at ₲6.180', async ({ page }) => {
  await open(page);
  await rateField(page).fill('5900');
  await expect(page.locator('.payment-card')).toHaveCount(5);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Efectivo USD · U$D 89,00', '≈ AR$147.290']);
  await expect(winners(page)).toHaveText(['Efectivo USD']);
});

test('the shop also competes with a calibrated DollarApp', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_dollarapp',
    JSON.stringify({ rate: 6250, measuredAt: '2026-12-20', ventaAtCalibration: 6180 })));
  await open(page);
  await expect(winners(page)).toHaveText(['ARQ / DollarApp']);
  await rateField(page).fill('6249');
  await expect(winners(page)).toHaveText(['ARQ / DollarApp']);
  await rateField(page).fill('6300');
  await expect(winners(page)).toHaveText([SHOP]);
  // The shop's rate says nothing about the market: DollarApp's estimate stays.
  await expect(page.locator('.payment-card').nth(2).locator('.payment-card-value')).toHaveText('AR$145.640,00');
});

test('same rate as the house → both are shown as cheapest', async ({ page }) => {
  await open(page);
  await rateField(page).fill('6180');
  await expect(cheapest(page).nth(1)).toHaveText(`Efectivo USD y ${SHOP} · U$D 89,00`);
  await expect(winners(page)).toHaveText(['Efectivo USD', SHOP]);
});

test('clearing the field, or a rate out of range, takes the shop out', async ({ page }) => {
  await open(page, 5740);
  await rateField(page).fill('5900');
  await expect(winners(page)).toHaveText([SHOP]);
  await rateField(page).fill('59000');
  await expect(winners(page)).toHaveText(['Efectivo USD']);
  await expect(page.locator('.payment-card')).toHaveCount(4);
  await rateField(page).fill('5900');
  await page.getByRole('button', { name: 'Borrar' }).click();
  await expect(rateField(page)).toHaveValue('');
  await expect(page.locator('.payment-card')).toHaveCount(4);
  await expect(winners(page)).toHaveText(['Efectivo USD']);
});

for (const width of [298, 320, 390]) {
  test(`a winning shop fits at ${width}px without breaking an amount`, async ({ page }) => {
    await page.setViewportSize({ width: width === 298 ? 322 : width, height: 844 }); // 298px card: closed Duo
    await open(page, 5740);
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
