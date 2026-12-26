import type { Page } from '@playwright/test';
import { test, expect, enterAmount, openMyWallets, waitForRates } from './helpers';

/** "Mis billeteras": only the marked wallets are shown, and all of them compete. */

const titles = (page: Page) => page.locator('.payment-card-title');
const cheapest = (page: Page) => page.locator('.cheapest-card > *');
const wallet = (page: Page, name: string) => page.locator('.my-wallets').getByRole('checkbox', { name, exact: true });

const open = async (page: Page) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
};

test('none marked: no wallet card, only the bank card and cash', { tag: '@sanity' }, async ({ page }) => {
  await open(page);
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Efectivo USD']);
  await expect(page.locator('.payment-card-value')).toHaveText(['AR$191.476,54', 'U$D 93,22']);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Efectivo USD · U$D 93,22', '≈ AR$154.280']);

  await expect(page.locator('.wallets-toggle')).toContainText('Marcá las que tenés para compararlas');
  await openMyWallets(page);
  for (const box of await page.locator('.my-wallets').getByRole('checkbox').all()) await expect(box).not.toBeChecked();
  await expect(page.locator('.my-wallets .check-row')).toHaveText(['Mercado Pago', 'ARQ / DollarApp', 'Payoneer', 'Wallbit']);
});

test('one marked: its card appears, competes, and is remembered until unmarked', { tag: '@sanity' }, async ({ page }) => {
  await open(page);
  await openMyWallets(page);
  await wallet(page, 'Wallbit').check();
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Wallbit', 'Efectivo USD']);
  await expect(page.locator('.payment-card-value')).toHaveText(['AR$191.476,54', 'U$D 90,78', 'U$D 93,22']);
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Wallbit · U$D 90,78', '≈ AR$150.235']);

  await page.reload();
  await waitForRates(page);
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Wallbit', 'Efectivo USD']);
  await expect(page.locator('.wallets-toggle')).toContainText('Wallbit');

  await openMyWallets(page);
  await wallet(page, 'Wallbit').uncheck();
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Efectivo USD']);
  await page.reload();
  await waitForRates(page);
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Efectivo USD']);
});

test('two marked: Payoneer and Wallbit compete with each other', { tag: '@sanity' }, async ({ page }) => {
  await open(page);
  await openMyWallets(page);
  await wallet(page, 'Wallbit').check();
  await wallet(page, 'Payoneer').check();
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Payoneer', 'Wallbit', 'Efectivo USD']);
  await expect(page.locator('.payment-card-value')).toHaveText(['AR$191.476,54', 'AR$149.940,86', 'U$D 90,78', 'U$D 93,22']);
  // Payoneer adds 1,8% to the same rate Wallbit's estimate adds 2% to.
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Payoneer · AR$149.940,86']);

  // A real purchase at ₲6.250 per dollar turns it around: U$D 88,00 = AR$145.640.
  const calib = page.locator('#calib-wallbit');
  await calib.getByRole('button', { name: /Registrar operación real/ }).click();
  await calib.getByPlaceholder('Monto pagado en Gs').fill('100000');
  await calib.getByPlaceholder('USD debitados en la app').fill('16');
  await calib.getByRole('button', { name: 'Guardar tasa' }).click();
  await expect(cheapest(page)).toHaveText(['⭐ Más barato', 'Wallbit · U$D 88,00', '≈ AR$145.640']);
  await expect(page.locator('.payment-card.cheapest .payment-card-title')).toHaveText(['Wallbit']);
});

/** What the version before 26/12/2026 left on the phone, there only on the first open. */
const seedOldVersion = (page: Page, selectedWallet: string) =>
  page.addInitScript((wallet) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('pyg_calc_v7', JSON.stringify({
      amount: 550000, rateChaco: 0, customRate: 0, selectedFee: 0, customFeeValue: '',
      selectedWallet: wallet, selectedExchange: 'chaco', lastSave: '2026-12-20T12:00:00.000Z',
    }));
  }, selectedWallet);

for (const [old, name] of [['payoneer', 'Payoneer'], ['arq', 'ARQ / DollarApp']]) {
  test(`updating the app: the old selector's ${name} starts marked, and unmarking it lasts`, { tag: '@sanity' }, async ({ page }) => {
    await seedOldVersion(page, old);
    const mine = ['Tarjeta banco argentino', name, 'Efectivo USD'];
    await page.goto('/');
    await waitForRates(page);
    await expect(page.locator('#pyg-display')).toHaveValue('550.000');
    await expect(titles(page)).toHaveText(mine);
    await expect(page.locator('.wallets-toggle')).toContainText(name);
    await page.reload();
    await waitForRates(page);
    await expect(titles(page)).toHaveText(mine);

    await openMyWallets(page);
    await expect(wallet(page, name)).toBeChecked();
    await wallet(page, name).uncheck();
    await page.reload();
    await waitForRates(page);
    await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Efectivo USD']);
  });
}

test('unmarking a wallet keeps its calibration', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_wallbit',
    JSON.stringify({ rate: 6250, measuredAt: '2026-12-26', ventaAtCalibration: 6180 })));
  await open(page);
  await openMyWallets(page);
  await expect(page.locator('.payment-card')).toHaveCount(2); // calibrated isn't marked
  for (let i = 0; i < 2; i++) {
    await wallet(page, 'Wallbit').check();
    await expect(cheapest(page).nth(1)).toHaveText('Wallbit · U$D 88,00');
    await wallet(page, 'Wallbit').uncheck();
    await expect(cheapest(page).nth(1)).toHaveText('Efectivo USD · U$D 93,22');
  }
});

for (const width of [322, 390]) { // 322 px: the closed Duo's 298 px card
  test(`the open list fits at ${width}px, with rows of at least 44px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await open(page);
    await openMyWallets(page);
    for (const box of await page.locator('.my-wallets').getByRole('checkbox').all()) await box.check();
    for (const row of await page.locator('.wallets-toggle, .my-wallets .check-row').all()) {
      expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
}
