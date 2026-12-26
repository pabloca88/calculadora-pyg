import { test, expect, enterAmount, waitForRates } from './helpers';

/**
 * Every figure shown for ₲550.000 with the reference rates (venta 6.180,
 * compra 5.900, oficial 1.655, tarjeta 2.151,50). If one changes, the app now tells a shopper
 * something different: only edit this table when that change was decided. (The
 * "Con -10% turista" line of each card became a switch on 26/12/2026, see
 * tourist-switch.spec.ts. Efectivo USD moved from the venta, U$D 89,00, to the
 * compra, U$D 93,22, the same day: it is the only method that sells dollars.)
 */
const TARJETA = ['AR$191.476,54', 'Dólar Tarjeta +30%'];
const CASH = ['Efectivo USD · U$D 93,22', '≈ AR$154.280'];
const WALLETS = {
  arq: { card: ['ARQ / DollarApp', 'AR$151.934,97', '₲5.991,05/USD · valor de referencia'], winner: CASH },
  payoneer: { card: ['Payoneer', 'AR$149.940,86', 'Tasa Mastercard +1.8%'], winner: ['Payoneer · AR$149.940,86'] },
  wallbit: {
    card: ['Wallbit', 'U$D 90,78', '₲6.058,82/USD · estimado, +2% incluido · ≈ AR$150.235,44'],
    winner: ['Wallbit · U$D 90,78', '≈ AR$150.235'],
  },
};

for (const [wallet, { card, winner }] of Object.entries(WALLETS)) {
  test(`₲550.000 reference table (${wallet})`, { tag: '@sanity' }, async ({ page }) => {
    await page.goto('/');
    await waitForRates(page);
    await enterAmount(page, '550000');
    await page.locator('#wallet-select').selectOption(wallet);
    for (const header of await page.locator('.payment-card-header').all()) await header.click();

    const boxes = page.locator('.result-box-value');
    await expect(boxes).toHaveText(['89,00', '147.289,64', '191.476,54']);
    await expect(page.locator('.cheapest-card > *')).toHaveText(['⭐ Más barato', ...winner]);

    const cards = page.locator('.payment-card');
    const table = [
      ['Tarjeta banco argentino', ...TARJETA],
      ['Mercado Pago', ...TARJETA],
      card,
      ['Efectivo USD', 'U$D 93,22', 'Compra ₲5.900'],
    ];
    const column = (i: number) => table.map((row) => row[i]);
    await expect(cards.locator('.payment-card-title')).toHaveText(column(0));
    await expect(cards.locator('.payment-card-value')).toHaveText(column(1));
    await expect(cards.locator('.payment-card-label')).toHaveText(column(2));
    await expect(page.locator('.cheapest-badge')).toHaveCount(1);
    await expect(cards.nth(winner === CASH ? 3 : 2).locator('.cheapest-badge')).toBeVisible();

    await expect(page.locator('.ars-section').locator('.ars-rate-compact-value, .ars-rate-value'))
      .toHaveText(['AR$1.655,00', 'AR$2.151,50', 'AR$1.700,00', 'AR$1.720,00']);

    // "Tasa del local": ₲5.900 adds a fifth card and changes no other figure.
    await page.getByLabel('Tasa del local (opcional)').fill('5900');
    await expect(cards.locator('.payment-card-value')).toHaveText([...column(1), 'U$D 93,22']);
    await expect(cards.locator('.payment-card-label')).toHaveText([...column(2), 'Tasa del local ₲5.900 · ≈ AR$154.279,66']);
    await expect(boxes).toHaveText(['89,00', '147.289,64', '191.476,54']);
  });
}
