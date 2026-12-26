import { test, expect, enterAmount, waitForRates } from './helpers';

/**
 * Every figure shown for ₲550.000 with the reference rates (venta 6.180,
 * oficial 1.655, tarjeta 2.151,50). If one changes, the app now tells a shopper
 * something different: only edit this table when that change was decided.
 */
const TARJETA = ['AR$191.476,54', 'Dólar Tarjeta +30%', '💰 Con -10% turista: AR$172.328,88'];
const WALLETS = {
  arq: ['ARQ / DollarApp', 'AR$151.934,97', '₲5.991,05/USD · valor de referencia', '💰 Con -10% turista: AR$136.741,47'],
  payoneer: ['Payoneer', 'AR$149.940,86', 'Tasa Mastercard +1.8%', '💰 Con -10% turista: AR$134.946,77'],
};

for (const [wallet, walletCard] of Object.entries(WALLETS)) {
  test(`₲550.000 reference table (${wallet})`, { tag: '@sanity' }, async ({ page }) => {
    await page.goto('/');
    await waitForRates(page);
    await enterAmount(page, '550000');
    await page.locator('#wallet-select').selectOption(wallet);
    for (const header of await page.locator('.payment-card-header').all()) await header.click();

    const boxes = page.locator('.result-box-value');
    await expect(boxes).toHaveText(['89,00', '147.289,64', '191.476,54']);
    await expect(page.locator('.cheapest-card > *')).toHaveText(['⭐ Más barato', 'Efectivo USD · U$D 89,00', '≈ AR$147.290']);

    const cards = page.locator('.payment-card');
    const table = [
      ['Tarjeta banco argentino', ...TARJETA],
      ['Mercado Pago', ...TARJETA],
      walletCard,
      ['Efectivo USD', 'U$D 89,00', 'Venta ₲6.180', '💰 Con -10% turista: U$D 80,10'],
    ];
    const column = (i: number) => table.map((row) => row[i]);
    await expect(cards.locator('.payment-card-title')).toHaveText(column(0));
    await expect(cards.locator('.payment-card-value')).toHaveText(column(1));
    await expect(cards.locator('.payment-card-label')).toHaveText(column(2));
    await expect(cards.locator('.payment-expand-tourist')).toHaveText(column(3));
    await expect(page.locator('.cheapest-badge')).toHaveCount(1);
    await expect(cards.last().locator('.cheapest-badge')).toBeVisible();

    await expect(page.locator('.ars-section').locator('.ars-rate-compact-value, .ars-rate-value'))
      .toHaveText(['AR$1.655,00', 'AR$2.151,50', 'AR$1.700,00', 'AR$1.720,00']);

    // "Tasa del local": ₲5.900 adds a fifth card and changes no other figure.
    await page.getByLabel('Tasa del local (opcional)').fill('5900');
    await expect(cards.locator('.payment-card-value')).toHaveText([...column(1), 'U$D 93,22']);
    await expect(cards.locator('.payment-card-label')).toHaveText([...column(2), 'Tasa del local ₲5.900 · ≈ AR$154.279,66']);
    await expect(boxes).toHaveText(['89,00', '147.289,64', '191.476,54']);
  });
}
