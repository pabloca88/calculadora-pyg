import type { Page } from '@playwright/test';
import { test, expect, fulfillJson, enterAmount, haveWallets, openMoreOptions, openMyWallets, waitForRates, winners, REFERENCE_PYG } from './helpers';

/**
 * One test per mistake in "Lessons learned" (CLAUDE.md). Two of those lessons are
 * covered elsewhere: the iPhone Duo in safe-area.spec.ts, and old rates and bad
 * calibrations in rate-states.spec.ts.
 */

const open = async (page: Page) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
};
const titles = (page: Page) => page.locator('.payment-card-title');
const tourist = (page: Page) => page.getByRole('switch', { name: 'Descuento turista (sin IVA)' });

test('one dollar value on the whole page, whatever is marked or typed', { tag: '@sanity' }, async ({ page }) => {
  const dollars = async () => [...new Set((await page.locator('body').innerText()).match(/U\$D\s*[\d.,]+/g)?.map((s) => s.replace(/\s+/, ' ')))];

  await open(page);
  expect(await dollars()).toEqual(['U$D 93,22']);

  // The methods that pay with other dollars: every wallet, and a shop at its own rate.
  await openMyWallets(page);
  for (const box of await page.locator('.my-wallets').getByRole('checkbox').all()) await box.check();
  await openMoreOptions(page);
  await page.getByLabel('Tasa del local (opcional)').fill('5500');
  await expect(titles(page)).toHaveCount(7);
  for (const header of await page.locator('.payment-card-header').all()) await header.click();
  expect(await dollars()).toEqual(['U$D 93,22']);

  await tourist(page).click();
  await expect(page.locator('.result-box-value').first()).toHaveText('84,75');
  expect(await dollars()).toEqual(['U$D 84,75']);
  // A shop that refuses the discount to whoever pays cash: the top follows.
  await page.locator('.tourist-methods').getByRole('checkbox', { name: 'Efectivo USD', exact: true }).uncheck();
  await expect(page.locator('.result-box-value').first()).toHaveText('93,22');
  expect(await dollars()).toEqual(['U$D 93,22']);
});

test('nothing but the answer above the payment cards', { tag: '@sanity' }, async ({ page }) => {
  await haveWallets(page, 'wallbit');
  await open(page);
  // Every visible text drawn above the first card, in order.
  const above = await page.evaluate(() => {
    const limit = document.querySelector('.payment-card')!.getBoundingClientRect().top;
    const walker = document.createTreeWalker(document.querySelector('.calculator-body')!, NodeFilter.SHOW_TEXT);
    const texts: string[] = [];
    while (walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      const box = range.getBoundingClientRect();
      const text = walker.currentNode.textContent!.trim();
      if (text && box.height > 0 && box.top < limit) texts.push(text);
    }
    return texts;
  });
  expect(above).toEqual([
    'Monto en Guaraníes', '₲',
    'U$D', '93,22', '🟢 en vivo',
    'Dólar oficial', 'AR$', '154.279,66',
    'Con tarjeta', 'AR$', '191.476,54',
    '¿Cómo vas a pagar?',
  ]);
});

test('"Más barato" is only a badge on a card, and only with two options to compare', async ({ page }) => {
  await open(page);
  await expect(page.getByText('Más barato')).toHaveCount(1);
  await expect(winners(page)).toHaveText(['Efectivo USD']);

  // Without the compra, cash has no amount: the bank card has nothing to beat.
  await page.route('**/api/pyg-rates', fulfillJson({ ...REFERENCE_PYG, rate: { ...REFERENCE_PYG.rate, compra: null } }));
  await page.reload();
  await expect(page.locator('.payment-card-value')).toHaveText(['AR$191.476,54', 'U$D -']);
  await expect(page.getByText('Más barato')).toHaveCount(0);
});

test.describe('on a phone in dark mode', () => {
  test.use({ colorScheme: 'dark' });
  test('the page looks exactly as in light mode', { tag: '@sanity' }, async ({ page }) => {
    const cdp = await page.context().newCDPSession(page);
    const look = async (dark: boolean) => {
      await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
      // The browser's own darkening of pages that don't declare a theme.
      await cdp.send('Emulation.setAutoDarkModeOverride', { enabled: dark });
      return (await page.screenshot({ animations: 'disabled', fullPage: true })).toString('base64');
    };
    for (const path of ['/', '/manual.html', '/offline.html']) {
      if (path === '/') {
        await open(page);
        await openMyWallets(page);
        await openMoreOptions(page);
        await page.locator('h1').click(); // no blinking cursor
      } else await page.goto(path);
      const light = await look(false);
      expect(await look(true) === light, `${path} changes in dark mode`).toBe(true);
    }
  });
});

test('only what a tourist can use: no Paraguayan bank card or local bank promo', async ({ page }) => {
  await haveWallets(page, 'mercado-pago', 'arq-dolarapp', 'payoneer', 'wallbit');
  await open(page);
  await openMoreOptions(page);
  await page.getByLabel('Tasa del local (opcional)').fill('5900');
  // Everything the page can offer. Adding one here means a tourist can have it.
  await expect(titles(page)).toHaveText([
    'Tarjeta banco argentino', 'Mercado Pago', 'ARQ / DollarApp', 'Payoneer', 'Wallbit',
    'Efectivo USD', 'Efectivo USD (tasa del local)',
  ]);
  for (const header of await page.locator('.payment-card-header').all()) await header.click();
  await expect(page.locator('body')).not.toContainText(/banco paraguayo|tarjeta paraguaya|cuotas|reintegro|promo/i);
});

test('the tourist discount is off on the first open, and on every later one', { tag: '@sanity' }, async ({ page }) => {
  await open(page);
  for (let i = 0; i < 2; i++) {
    await expect(page.locator('.result-box-value').first()).toHaveText('93,22');
    await expect(page.locator('body')).not.toContainText(/· sin IVA/);
    await openMoreOptions(page);
    await expect(tourist(page)).not.toBeChecked();
    if (i === 0) {
      await tourist(page).click();
      await expect(page.locator('.result-box-value').first()).toHaveText('84,75');
      await page.reload();
      await waitForRates(page);
    }
  }
});

test('only the wallets marked as "las tengo" are shown and compared', async ({ page }) => {
  await open(page);
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Efectivo USD']);
  // Wallbit loses to Payoneer, which isn't marked: it can't take the badge away.
  await openMyWallets(page);
  await page.getByRole('checkbox', { name: 'Wallbit', exact: true }).check();
  await expect(titles(page)).toHaveText(['Tarjeta banco argentino', 'Wallbit', 'Efectivo USD']);
  await expect(winners(page)).toHaveText(['Wallbit']);
});

test('₲120.000 in cash is U$D 20,34, and the page says it is what the house pays', { tag: '@sanity' }, async ({ page }) => {
  // Reported as a bug on 26/12/2026: "Compra ₲5.900" read as the price of buying a
  // dollar, so the venta (6.180, U$D 19,42) looked like the right one. At 5.900,
  // U$D 19,42 only gets ₲114.578.
  await open(page);
  await enterAmount(page, '120000');
  await expect(page.locator('.answer .result-box-value')).toHaveText(['20,34', '33.661,02', '41.776,70']);
  const cash = page.locator('.payment-card').filter({ hasText: 'Efectivo USD' });
  await expect(cash.locator('.payment-card-value')).toHaveText('U$D 20,34');
  await expect(cash.locator('.payment-card-label')).toHaveText('La casa te paga ₲5.900 por dólar');
  await cash.locator('.payment-card-header').click();
  await expect(cash.locator('.payment-expand')).toContainText('La casa te paga ₲5.900 por dólar · act.');
  await openMoreOptions(page);
  const text = await page.locator('body').innerText();
  expect(text).toContain('₲6.180'); // the venta is loaded, just not used for cash
  expect(text).not.toContain('19,42');
  expect(text).not.toMatch(/compra\s*₲/i);
});

test('cash is valued at the compra, never at the venta', async ({ page }) => {
  const cash = page.locator('.payment-card').last();
  await open(page);
  await expect(cash.locator('.payment-card-label')).toHaveText('La casa te paga ₲5.900 por dólar');
  await expect(cash.locator('.payment-card-value')).toHaveText('U$D 93,22'); // the venta gives 89,00
  await page.route('**/api/pyg-rates', fulfillJson({ ...REFERENCE_PYG, rate: { ...REFERENCE_PYG.rate, compra: null } }));
  await page.reload();
  await expect(cash.locator('.payment-card-label')).toHaveText('Falta la tasa de compra');
  await expect(cash.locator('.payment-card-value')).toHaveText('U$D -');
});
