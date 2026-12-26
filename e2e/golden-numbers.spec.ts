import { test, expect, enterAmount, haveWallets, openMoreOptions, waitForRates, winners } from './helpers';

/**
 * Every figure shown for ₲550.000 with the reference rates (venta 6.180,
 * compra 5.900, oficial 1.655, tarjeta 2.151,50). If one changes, the app now tells a shopper
 * something different: only edit this table when that change was decided. (The
 * "Con -10% turista" line of each card became a switch on 26/12/2026, see
 * tourist-switch.spec.ts. Efectivo USD moved from the venta, U$D 89,00, to the
 * compra, U$D 93,22, the same day: it is the only method that sells dollars. The
 * top moved with it hours later, from U$D 89,00 and AR$147.289,64 to one dollar
 * value for the whole page, and Wallbit and the shop's rate went from U$D to AR$.)
 */
const BANK = ['Tarjeta banco argentino', 'AR$191.476,54', 'Dólar Tarjeta +30%'];
const CASH = ['Efectivo USD', 'U$D 93,22', 'La casa te paga ₲5.900 por dólar'];
const WALLETS = {
  'mercado-pago': ['Mercado Pago', 'AR$191.476,54', 'Dólar Tarjeta +30%'],
  'arq-dolarapp': ['ARQ / DollarApp', 'AR$151.934,97', '₲5.991,05/USD · valor de referencia'],
  payoneer: ['Payoneer', 'AR$149.940,86', 'Tasa Mastercard +1.8%'],
  wallbit: ['Wallbit', 'AR$150.235,44', '₲6.058,82/USD · estimado, +2% incluido · a dólar oficial'],
};
type Wallet = keyof typeof WALLETS;
/** Dollars at the compra, what they are in pesos at the oficial, and the bank card. */
const TOP = ['93,22', '154.279,66', '191.476,54'];

/** The bank card and cash read the same whatever wallets are marked. */
const CASES: { marked: Wallet[]; winner: string }[] = [
  { marked: [], winner: 'Efectivo USD' },
  { marked: ['mercado-pago'], winner: 'Efectivo USD' },
  { marked: ['arq-dolarapp'], winner: 'Efectivo USD' },
  { marked: ['payoneer'], winner: 'Payoneer' },
  { marked: ['wallbit'], winner: 'Wallbit' },
  { marked: ['mercado-pago', 'arq-dolarapp', 'payoneer', 'wallbit'], winner: 'Payoneer' },
];

for (const { marked, winner } of CASES) {
  test(`₲550.000 reference table (${marked.join(', ') || 'no wallets'})`, { tag: '@sanity' }, async ({ page }) => {
    await haveWallets(page, ...marked);
    await page.goto('/');
    await waitForRates(page);
    await enterAmount(page, '550000');
    for (const header of await page.locator('.payment-card-header').all()) await header.click();

    const boxes = page.locator('.result-box-value');
    await expect(boxes).toHaveText(TOP);

    const cards = page.locator('.payment-card');
    const table = [BANK, ...marked.map((id) => WALLETS[id]), CASH];
    const column = (i: number) => table.map((row) => row[i]);
    await expect(cards.locator('.payment-card-title')).toHaveText(column(0));
    await expect(cards.locator('.payment-card-value')).toHaveText(column(1));
    await expect(cards.locator('.payment-card-label')).toHaveText(column(2));
    await expect(winners(page)).toHaveText([winner]);

    await expect(page.locator('.ars-section').locator('.ars-rate-compact-value, .ars-rate-value'))
      .toHaveText(['AR$1.655,00', 'AR$2.151,50', 'AR$1.700,00', 'AR$1.720,00']);

    // "Tasa del local": ₲5.900 adds one card and changes no other figure.
    await openMoreOptions(page);
    await page.getByLabel('Tasa del local (opcional)').fill('5900');
    await expect(cards.locator('.payment-card-value')).toHaveText([...column(1), 'AR$154.279,66']);
    await expect(cards.locator('.payment-card-label')).toHaveText([...column(2), 'Tasa del local ₲5.900 · a dólar oficial']);
    await expect(boxes).toHaveText(TOP);
  });
}

test('₲100.000 at the top of the page', { tag: '@sanity' }, async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  await expect(page.locator('.result-box-value')).toHaveText(['16,95', '28.050,85', '34.813,92']);
});
