import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount, waitForRates, REFERENCE_PYG } from './helpers';

/** One switch takes the IVA (÷ 1,1) out of every amount on the page. */

const tourist = (page: Page) => page.getByRole('switch', { name: 'Descuento turista (sin IVA)' });
const cheapest = (page: Page) => page.locator('.cheapest-card > *');
const boxes = (page: Page) => page.locator('.result-box-value');
const values = (page: Page) => page.locator('.payment-card-value');
const OFF = ['AR$191.476,54', 'AR$191.476,54', 'AR$151.934,97', 'U$D 93,22', 'U$D 93,22'];

const open = async (page: Page) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
  await page.getByLabel('Tasa del local (opcional)').fill('5900');
};

test('every method, the shop included, is ÷ 1,1 with one tap, and back', async ({ page }) => {
  await open(page);
  await expect(tourist(page)).not.toBeChecked();
  await expect(values(page)).toHaveText(OFF);
  expect((await tourist(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await tourist(page).click();
  await expect(tourist(page)).toBeChecked();
  await expect(tourist(page)).toContainText('₲550.000 → ₲500.000');
  // ₲500.000 at each method's own rate.
  await expect(values(page)).toHaveText(['AR$174.069,58', 'AR$174.069,58', 'AR$138.122,70', 'U$D 84,75', 'U$D 84,75']);
  await expect(boxes(page)).toHaveText(['80,91', '133.899,68', '174.069,58']);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin IVA', 'Efectivo USD y Efectivo USD (tasa del local) · U$D 84,75', '≈ AR$140.254']);

  await tourist(page).click();
  await expect(values(page)).toHaveText(OFF);
  await expect(boxes(page)).toHaveText(['89,00', '147.289,64', '191.476,54']);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Efectivo USD y Efectivo USD (tasa del local) · U$D 93,22', '≈ AR$154.280']);
});

test('Adidas with the discount: ₲5.900 still wins over a house that buys at ₲5.460', async ({ page }) => {
  await page.route('**/api/pyg-rates', fulfillJson({ ...REFERENCE_PYG, rate: { ...REFERENCE_PYG.rate, compra: 5460, venta: 5740 } }));
  await open(page);
  await tourist(page).click();
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin IVA', 'Efectivo USD (tasa del local) · U$D 84,75', '≈ AR$140.254']);
});

test('it is off again after reopening the app', async ({ page }) => {
  await open(page);
  await tourist(page).click();
  await expect(tourist(page)).toBeChecked();
  await page.reload();
  await waitForRates(page);
  await expect(tourist(page)).not.toBeChecked();
  await expect(values(page)).toHaveText(OFF);
});
