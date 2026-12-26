import { test as base, expect, type Locator, type Page, type Route } from '@playwright/test';

export const RATE_OK = {
  rate: { compra: 5600, venta: 5700, updatedAt: '13/10/2026 17:00' },
  source: 'chaco',
  chacoVia: 'push',
  cachedAt: '2026-10-13T20:00:00.000Z',
};

export const fulfillJson = (body: unknown, status = 200) => (route: Route) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/** The rates behind the reference figures in golden-numbers.spec.ts. */
export const REFERENCE_PYG = {
  rate: { compra: 5900, venta: 6180, updatedAt: '26/12/2026 12:05' },
  source: 'chaco',
  chacoVia: 'push',
  cachedAt: '2026-12-26T15:05:00.000Z',
};
export const REFERENCE_ARS = [
  { casa: 'oficial', venta: 1655 },
  { casa: 'tarjeta', venta: 2151.5 },
  { casa: 'bolsa', venta: 1700 },
  { casa: 'cripto', venta: 1720 },
];

/**
 * Use this `test` in every spec except live-rates: the page gets the reference
 * rates and can't reach the internet, so no result depends on a live API. A
 * route set in a test wins over these. Calls made by the server itself are
 * mocked in mock-upstream.cjs.
 */
export const test = base.extend<{ offTheInternet: void }>({
  offTheInternet: [async ({ context }, use) => {
    await context.route((url) => /^https?:$/.test(url.protocol) && url.hostname !== 'localhost', (route) => route.abort());
    await context.route('**/api/pyg-rates', fulfillJson(REFERENCE_PYG));
    await context.route('https://dolarapi.com/**', fulfillJson(REFERENCE_ARS));
    await use();
  }, { auto: true }],
});
export { expect };

/**
 * Types an amount. The app shows it with thousands separators, which proves it
 * was read: anything typed before the page is interactive is lost, so retry.
 */
export async function enterAmount(page: Page, amount: string) {
  const input = page.locator('[placeholder="0"]').first();
  await expect(async () => {
    await input.fill(amount);
    await expect(input).toHaveValue(Number(amount).toLocaleString('es-AR'), { timeout: 1000 });
  }).toPass({ timeout: 15000 });
}

type WalletId = 'mercado-pago' | 'arq-dolarapp' | 'payoneer' | 'wallbit';

/** Before opening the page: the wallets this user already marked as "las tengo". */
export const haveWallets = (page: Page, ...ids: WalletId[]) =>
  page.addInitScript((saved) => localStorage.setItem('my_wallets_v1', JSON.stringify(saved)), ids);

/** Opens the "Mis billeteras" list, where wallets are marked and calibrated. */
export const openMyWallets = (page: Page) => page.getByRole('button', { name: /Mis billeteras/ }).click();

/** Opens "Más opciones": shop rate, tourist discount, USD → ARS rates and exchange houses. */
export const openMoreOptions = (page: Page) => page.getByRole('button', { name: /Más opciones/ }).click();

/** Names of the cards with the "⭐ Más barato" badge. */
export const winners = (page: Page) =>
  page.locator('.payment-card').filter({ has: page.locator('.cheapest-badge') }).locator('.payment-card-title');

/**
 * Both rates have answered. They come from two separate requests, so waiting
 * for only one leaves the other's amounts at "-" (NaN once parsed).
 */
export async function waitForRates(page: Page) {
  await expect(page.locator('.result-box-label').first()).toHaveText('🟢 en vivo', { timeout: 15000 });
  await expect(page.locator('.ars-status')).toHaveText('en vivo', { timeout: 15000 });
}

/** The amount shown, as a number ("AR$147.289,64" → 147289.64), once there is one. */
export async function amountIn(locator: Locator): Promise<number> {
  await expect(locator).toHaveText(/\d/, { timeout: 15000 });
  return parseFloat(((await locator.textContent()) ?? '').replace(/[^\d,]/g, '').replace(',', '.'));
}

export async function expectFitsViewport(page: Page, width: number) {
  await haveWallets(page, 'mercado-pago', 'arq-dolarapp', 'payoneer', 'wallbit');
  await page.route('**/api/pyg-rates', fulfillJson(RATE_OK));
  await page.goto('/');
  // Wait until the app is hydrated and the mocked rate is applied before
  // typing; on a cold WebKit start, typing earlier gets wiped by hydration.
  await expect(page.locator('.result-box').first().locator('.result-box-label')).toHaveText('🟢 en vivo', { timeout: 30000 });
  await enterAmount(page, '1550000');
  await expect(page.locator('.result-box').first().locator('.result-box-value')).not.toHaveText('-', { timeout: 15000 });

  // Expand every payment card and the exchange-house section (worst case).
  for (const header of await page.locator('.payment-card-header').all()) await header.click();
  await openMoreOptions(page);
  await page.locator('.casa-cambio-header').click();
  await openMyWallets(page);

  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(overflow.scrollWidth, `horizontal scroll at ${width}px`).toBeLessThanOrEqual(overflow.clientWidth);

  const selectors = ['.header', '.header-title-row', '.answer', '.result-box', '.payment-card', '.shop-rate', '.wallets-toggle', '.calib-section', 'input'];
  for (const selector of selectors) {
    for (const el of await page.locator(selector).all()) {
      if (!(await el.isVisible())) continue;
      const box = await el.boundingBox();
      expect(box, selector).not.toBeNull();
      expect(box!.x, `${selector} cut off on the left at ${width}px`).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width, `${selector} cut off on the right at ${width}px`).toBeLessThanOrEqual(width + 0.5);
    }
  }
}
