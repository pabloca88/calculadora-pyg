import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount, haveWallets, waitForRates, REFERENCE_PYG } from './helpers';

/**
 * One switch takes the IVA (÷ 1,1) out of the price for every payment method; one
 * the shop refuses it with can be unticked.
 */

const tourist = (page: Page) => page.getByRole('switch', { name: 'Descuento turista (sin IVA)' });
const cheapest = (page: Page) => page.locator('.cheapest-card > *');
const boxes = (page: Page) => page.locator('.result-box-value');
const values = (page: Page) => page.locator('.payment-card-value');
const OFF = ['AR$191.476,54', 'AR$191.476,54', 'AR$151.934,97', 'U$D 93,22', 'U$D 93,22'];

const open = async (page: Page, ...wallets: Parameters<typeof haveWallets>[1][]) => {
  await haveWallets(page, 'mercado-pago', 'arq-dolarapp', ...wallets);
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
  await page.getByLabel('Tasa del local (opcional)').fill('5900');
};

const SHOP = 'Efectivo USD (tasa del local)';
const choice = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });

test('one tap discounts every method, the shop rate included, and back', async ({ page }) => {
  await open(page);
  await expect(tourist(page)).not.toBeChecked();
  await expect(page.getByRole('checkbox')).toHaveCount(0);
  await expect(values(page)).toHaveText(OFF);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', `Efectivo USD y ${SHOP} · U$D 93,22`, '≈ AR$154.280']);
  expect((await tourist(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);

  await tourist(page).click();
  await expect(tourist(page)).toBeChecked();
  await expect(tourist(page)).toContainText('₲550.000 → ₲500.000');
  // ₲500.000 at each method's own rate.
  await expect(values(page)).toHaveText(['AR$174.069,58', 'AR$174.069,58', 'AR$138.122,70', 'U$D 84,75', 'U$D 84,75']);
  await expect(page.locator('.payment-card-label')).toHaveText(Array(5).fill(/ · sin IVA$/));
  for (const box of await page.getByRole('checkbox').all()) await expect(box).toBeChecked();
  await expect(boxes(page)).toHaveText(['80,91', '133.899,68', '174.069,58']);
  await expect(page.locator('.result-box-label')).toHaveText(['🟢 en vivo · sin IVA', 'Dólar Oficial · sin IVA', 'Tarjeta +30% · sin IVA']);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin IVA', `Efectivo USD y ${SHOP} · U$D 84,75`, '≈ AR$140.254']);

  await tourist(page).click();
  await expect(values(page)).toHaveText(OFF);
  await expect(boxes(page)).toHaveText(['89,00', '147.289,64', '191.476,54']);
});

test('a shop that refuses it with one method can change the winner', async ({ page }) => {
  // The house buys at ₲5.460, so the shop's ₲5.900 wins, with or without IVA...
  await page.route('**/api/pyg-rates', fulfillJson({ ...REFERENCE_PYG, rate: { ...REFERENCE_PYG.rate, compra: 5460, venta: 5740 } }));
  await open(page);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', `${SHOP} · U$D 93,22`, '≈ AR$154.280']);
  await tourist(page).click();
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin IVA', `${SHOP} · U$D 84,75`, '≈ AR$140.254']);
  // ...but not if it charges the full price to whoever pays in dollars.
  await choice(page, SHOP).uncheck();
  await expect(page.locator('.payment-card-label').last()).toHaveText(/ · sin descuento$/);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin IVA', 'Efectivo USD · U$D 91,58', '≈ AR$151.557']);
  // One that gives it with no method at all is back to the full price.
  for (const box of await page.getByRole('checkbox').all()) await box.uncheck();
  await expect(cheapest(page)).toHaveText(['⭐ Más barato · sin descuento', `${SHOP} · U$D 93,22`, '≈ AR$154.280']);
});

test('the choice per method is remembered, the switch is not', async ({ page }) => {
  await open(page);
  await tourist(page).click();
  await choice(page, 'Mercado Pago').uncheck();
  await expect(values(page).nth(1)).toHaveText('AR$191.476,54');
  await page.reload();
  await waitForRates(page);
  await expect(values(page)).toHaveText(OFF);
  await tourist(page).click();
  await expect(choice(page, 'Mercado Pago')).not.toBeChecked();
  await expect(choice(page, 'Tarjeta banco argentino')).toBeChecked();
  await expect(values(page).nth(1)).toHaveText('AR$191.476,54');
});

for (const width of [322, 390]) { // 322 px: the closed Duo's 298 px card
  test(`the switch on fits at ${width}px, with rows of at least 44px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page, 'payoneer', 'wallbit');
    await enterAmount(page, '999999999');
    await tourist(page).click();
    for (const row of await page.locator('.tourist-methods .check-row').all()) {
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const inside = await page.locator('.result-box-label, .payment-card-label').evaluateAll((els) =>
      els.every((el) => el.getBoundingClientRect().right <= el.closest('.result-box, .payment-card')!.getBoundingClientRect().right));
    expect(inside).toBe(true);
  });
}

test('it is off again after reopening the app', async ({ page }) => {
  await open(page);
  await tourist(page).click();
  await expect(tourist(page)).toBeChecked();
  await page.reload();
  await waitForRates(page);
  await expect(tourist(page)).not.toBeChecked();
  await expect(values(page)).toHaveText(OFF);
});
