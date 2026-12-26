import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount, haveWallets, openMoreOptions, openMyWallets, winners } from './helpers';

/** What the page says about its rates: live, saved, the shop's or missing. */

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
  test('fresh rates say "en vivo" and nothing says LIVE', { tag: '@sanity' }, async ({ page }) => {
    await mockOnline(page);
    await page.goto('/');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
    await expect(page.locator('.ars-status')).toHaveText('en vivo');
    await expect(page.locator('body')).not.toContainText('LIVE');
  });

  test('offline with old saved rates: numbers stay, dated, never "en vivo"', { tag: '@sanity' }, async ({ page }) => {
    await seedOldRates(page);
    await mockOffline(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await enterAmount(page, '550000');

    await expect(box(page, 0).locator('.result-box-value')).toHaveText('93,22');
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

  test('with no rate at all the shop rate is used, and says so', async ({ page }) => {
    await page.route('**/api/pyg-rates', (route) => route.abort('internetdisconnected'));
    await page.goto('/');
    await enterAmount(page, '550000');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🔴 sin conexión');
    await openMoreOptions(page);
    await page.getByLabel('Tasa del local (opcional)').fill('5950');
    await expect(box(page, 0).locator('.result-box-value')).toHaveText('92,44');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('✏️ tasa del local');
    await expect(page.locator('.payment-card').last().locator('.payment-card-label')).toHaveText('Tasa del local ₲5.950 · a dólar oficial');
    await expect(winners(page)).toHaveText(['Efectivo USD (tasa del local)']);
    await expect(page.locator('.payment-card-title')).toHaveText(['Tarjeta banco argentino', 'Efectivo USD (tasa del local)']);

    // The house's rate takes over as soon as there is one.
    await page.route('**/api/pyg-rates', fulfillJson(PYG));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(box(page, 0).locator('.result-box-value')).toHaveText('93,22');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
  });
});

test.describe('DollarApp calibration guard', () => {
  test.beforeEach(({ page }) => haveWallets(page, 'arq-dolarapp'));
  const CALIBRATION_KEY = 'pyg_calc_effective_dollarapp';
  const stored = (page: Page) => page.evaluate((key) => localStorage.getItem(key), CALIBRATION_KEY);
  const arqCard = (page: Page) => page.locator('.payment-card').filter({ hasText: 'DollarApp' });
  const cashBadge = (page: Page) => page.locator('.payment-card').filter({ hasText: 'Efectivo USD' }).locator('.cheapest-badge');

  test('₲100.000 / U$D 1,5 is rejected, explained and never saved', async ({ page }) => {
    await mockOnline(page);
    await page.goto('/');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
    await enterAmount(page, '550000');
    await openMyWallets(page);

    const calib = page.locator('#calib-arq');
    await calib.getByRole('button', { name: /Registrar operación real/ }).click();
    await calib.getByRole('button', { name: 'Guardar tasa' }).click();
    await expect(calib.getByRole('alert')).toContainText('Completá los dos montos');

    await calib.getByPlaceholder('Monto pagado en Gs').fill('100000');
    await calib.getByPlaceholder('USD debitados en la app').fill('1,5');
    await calib.getByRole('button', { name: 'Guardar tasa' }).click();
    await expect(calib.getByRole('alert')).toHaveText(
      'Esa operación da ₲66.666,67 por dólar. Tiene que estar entre ₲4.000 y ₲10.000. Revisá los montos.'
    );
    await expect(calib.getByPlaceholder('Monto pagado en Gs')).toHaveValue('100.000');
    expect(await stored(page)).toBeNull();
    await expect(cashBadge(page)).toBeVisible();
    await expect(arqCard(page).locator('.cheapest-badge')).toHaveCount(0);
  });

  test('a bad calibration saved earlier is ignored, says so, and can be deleted', async ({ page }) => {
    await page.addInitScript((key) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(key, JSON.stringify({ rate: 66666.67, measuredAt: '2026-12-20', ventaAtCalibration: 6180 }));
    }, CALIBRATION_KEY);
    await mockOnline(page);
    await page.goto('/');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
    await enterAmount(page, '550000');
    await openMyWallets(page);

    await expect(page.locator('#calib-arq').getByRole('status')).toContainText('fuera de rango');
    await expect(arqCard(page)).toContainText('fuera de rango');
    await expect(arqCard(page).locator('.payment-card-label')).toContainText('valor de referencia');
    await expect(cashBadge(page)).toBeVisible();

    const remove = page.getByRole('button', { name: 'Borrar calibración' });
    expect((await remove.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    page.once('dialog', (dialog) => dialog.accept());
    await remove.click();
    await expect(remove).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('fuera de rango');
    expect(await stored(page)).toBeNull();
    await page.reload();
    await expect(page.locator('body')).not.toContainText('fuera de rango');
  });

  test('a good calibration can be deleted; cancelling keeps it', async ({ page }) => {
    await mockOnline(page);
    await page.goto('/');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
    await enterAmount(page, '550000');
    await openMyWallets(page);
    const calib = page.locator('#calib-arq');
    const remove = calib.getByRole('button', { name: 'Borrar calibración' });
    await expect(remove).toHaveCount(0);
    await calib.getByRole('button', { name: /Registrar operación real/ }).click();
    await calib.getByPlaceholder('Monto pagado en Gs').fill('100000');
    await calib.getByPlaceholder('USD debitados en la app').fill('16,00');
    await calib.getByRole('button', { name: 'Guardar tasa' }).click();
    await expect(arqCard(page).locator('.cheapest-badge')).toBeVisible();

    page.once('dialog', (dialog) => dialog.dismiss());
    await remove.click();
    expect(await stored(page)).not.toBeNull();
    page.once('dialog', (dialog) => dialog.accept());
    await remove.click();
    expect(await stored(page)).toBeNull();
    await expect(arqCard(page).locator('.payment-card-label')).toContainText('valor de referencia');
    await expect(cashBadge(page)).toBeVisible();
  });
});

test.describe('Wallbit calibration', () => {
  const KEY = 'pyg_calc_effective_wallbit';
  const stored = (page: Page, key = KEY) => page.evaluate((k) => localStorage.getItem(k), key);
  const card = (page: Page) => page.locator('.payment-card').filter({ hasText: 'Wallbit' });
  const calib = (page: Page) => page.locator('#calib-wallbit');
  const label = (page: Page) => card(page).locator('.payment-card-label');

  const open = async (page: Page) => {
    await haveWallets(page, 'arq-dolarapp', 'wallbit');
    await mockOnline(page);
    await page.goto('/');
    await expect(box(page, 0).locator('.result-box-label')).toHaveText('🟢 en vivo');
    await enterAmount(page, '550000');
    await openMyWallets(page);
  };
  const register = async (page: Page, gs: string, usd: string) => {
    const form = calib(page).getByPlaceholder('Monto pagado en Gs');
    if (!(await form.isVisible())) await calib(page).getByRole('button', { name: /Registrar operación real/ }).click();
    await form.fill(gs);
    await calib(page).getByPlaceholder('USD debitados en la app').fill(usd);
    await calib(page).getByRole('button', { name: 'Guardar tasa' }).click();
  };

  test('a real purchase replaces the estimate, survives a reload, and can be deleted', async ({ page }) => {
    await open(page);
    await expect(label(page)).toContainText('₲6.058,82/USD · estimado, +2% incluido');
    await expect(calib(page).getByRole('button', { name: 'Borrar calibración' })).toHaveCount(0);

    // Out of range: explained, never saved, the estimate stays.
    await register(page, '100000', '1,6');
    await expect(calib(page).getByRole('alert')).toHaveText(
      'Esa operación da ₲62.500 por dólar. Tiene que estar entre ₲4.000 y ₲10.000. Revisá los montos.'
    );
    expect(await stored(page)).toBeNull();
    await expect(card(page).locator('.payment-card-value')).toHaveText('AR$150.235,44');

    await register(page, '100000', '16');
    await expect(label(page)).toContainText('₲6.250/USD · estimado desde tu calibración del');
    await expect(card(page).locator('.payment-card-value')).toHaveText('AR$145.640,00');
    await expect(card(page)).toContainText('Visa · comisión incluida');
    expect(await stored(page, 'pyg_calc_effective_dollarapp')).toBeNull(); // DollarApp's own is untouched

    await page.reload();
    await enterAmount(page, '550000');
    await openMyWallets(page);
    await expect(card(page).locator('.payment-card-value')).toHaveText('AR$145.640,00');

    page.once('dialog', async (dialog) => {
      expect(dialog.message()).toBe('¿Borrar la calibración de Wallbit?');
      await dialog.accept();
    });
    await calib(page).getByRole('button', { name: 'Borrar calibración' }).click();
    await expect(label(page)).toContainText('estimado, +2% incluido');
    expect(await stored(page)).toBeNull();
  });

  test('one saved out of range is ignored and says so; the estimate still competes', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key,
      JSON.stringify({ rate: 62500, measuredAt: '2026-12-20', ventaAtCalibration: 6180 })), KEY);
    await open(page);
    await expect(calib(page).getByRole('status')).toContainText('fuera de rango');
    await expect(card(page)).toContainText('fuera de rango');
    await expect(card(page).locator('.payment-card-value')).toHaveText('AR$150.235,44');
    await expect(card(page).locator('.cheapest-badge')).toBeVisible();
  });

  test('each wallet has its own form: amounts typed in one never reach the other', async ({ page }) => {
    await open(page);
    const arq = page.locator('#calib-arq');
    await calib(page).getByRole('button', { name: /Registrar operación real/ }).click();
    await calib(page).getByPlaceholder('Monto pagado en Gs').fill('100000');
    await arq.getByRole('button', { name: /Registrar operación real/ }).click();
    await expect(arq.getByPlaceholder('Monto pagado en Gs')).toHaveValue('');
    await expect(calib(page).getByPlaceholder('Monto pagado en Gs')).toHaveCount(0); // one form at a time
  });
});

test.describe('no rate at all', () => {
  const retry = (page: Page) => page.getByRole('button', { name: /^Reintent/ });
  const cardsMessage = (page: Page) => page.locator('.empty-state-mini');

  test('amount typed: says the rate is missing, and one big "Reintentar" brings it back', { tag: '@sanity' }, async ({ page }) => {
    await mockOffline(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(retry(page)).toHaveText('Reintentar');
    await expect(cardsMessage(page)).toHaveText('Ingresá un monto en guaraníes para calcular');
    await enterAmount(page, '550000');
    await expect(cardsMessage(page)).toHaveText('Falta la tasa de cambio');
    await expect(retry(page)).toHaveCount(1);
    expect((await retry(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);

    // Still offline: the tap shows it is working and the button stays there.
    await retry(page).click();
    await expect(retry(page)).toHaveText('Reintentando…');
    await expect(cardsMessage(page)).toHaveText('Falta la tasa de cambio');
    await expect(retry(page)).toHaveText('Reintentar');

    await page.unrouteAll();
    await mockOnline(page);
    await retry(page).click();
    await expect(box(page, 0).locator('.result-box-value')).toHaveText('93,22');
    await expect(page.locator('.payment-card')).toHaveCount(2);
    await expect(winners(page)).toHaveText(['Efectivo USD']);
    await expect(retry(page)).toHaveCount(0);
  });

  test('while the first request is pending it says "Cargando", not that the rate is missing', async ({ page }) => {
    await page.route('https://dolarapi.com/**', fulfillJson(ARS));
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    await page.route('**/api/pyg-rates', async (route) => { await gate; await fulfillJson(PYG)(route); });
    await page.goto('/');
    await enterAmount(page, '550000');
    await expect(cardsMessage(page)).toHaveText('Cargando la tasa de cambio…');
    await expect(retry(page)).toHaveCount(0);
    release();
    await expect(box(page, 0).locator('.result-box-value')).toHaveText('93,22');
  });

  test('only the AR$ rates missing: same button, and it recovers', async ({ page }) => {
    await page.route('**/api/pyg-rates', fulfillJson(PYG));
    await page.route('https://dolarapi.com/**', (route) => route.abort('internetdisconnected'));
    await page.goto('/');
    await enterAmount(page, '550000');
    await expect(page.locator('.ars-missing-hint')).toContainText('Falta la tasa de cambio a pesos');
    await expect(retry(page)).toHaveCount(1);
    await expect(box(page, 0).locator('.result-box-value')).toHaveText('93,22');

    await page.unrouteAll();
    await mockOnline(page);
    await retry(page).click();
    await expect(box(page, 1).locator('.result-box-value')).toHaveText('154.279,66');
    await expect(retry(page)).toHaveCount(0);
  });

  test('a shop rate out of range asks to check it instead of offering a retry', async ({ page }) => {
    await mockOffline(page);
    await page.goto('/');
    await enterAmount(page, '550000');
    await expect(retry(page)).toBeVisible();
    await openMoreOptions(page);
    const shopRate = page.getByLabel('Tasa del local (opcional)');
    await shopRate.fill('618');
    await expect(cardsMessage(page)).toHaveText('Revisá la tasa del local');
    await expect(retry(page)).toHaveCount(0);
    await shopRate.fill('6180');
    await expect(box(page, 0).locator('.result-box-value')).toHaveText('89,00');
  });
});
