import { test, expect, enterAmount, haveWallets, openMoreOptions, waitForRates, winners } from './helpers';

/** The answer at the top, and what was moved out of its way. */

for (const width of [322, 390, 480]) {
  test(`the answer never breaks or cuts an amount, and its text is at least 12px (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    await waitForRates(page);
    for (const amount of ['550000', '55000000', '999999999']) {
      await enterAmount(page, amount);
      const rows = await page.locator('.answer .result-box-value').evaluateAll((els) => els.map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const inside = range.getBoundingClientRect().right <= el.closest('.answer')!.getBoundingClientRect().right;
        return { lines: range.getClientRects().length, inside, cut: el.scrollWidth > el.clientWidth };
      }));
      expect(rows, amount).toEqual(Array(3).fill({ lines: 1, inside: true, cut: false }));
    }
    const sizes = await page.locator('.answer span').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });
}

for (const width of [382, 390]) { // 382 px: the closed Duo's page
  test(`${width}px: each label shares the row with its amount, and the amounts line up`, async ({ page }) => {
    await page.setViewportSize({ width, height: 678 });
    await page.goto('/');
    await waitForRates(page);
    await enterAmount(page, '550000');
    const starts = new Set<number>();
    for (const row of await page.locator('.answer .result-box').all()) {
      const amount = (await row.locator('.result-box-value').boundingBox())!;
      const label = (await row.locator('.result-box-label').boundingBox())!;
      starts.add(amount.x);
      expect(label.y).toBeLessThan(amount.y + amount.height);
      // Room to spare: Safari draws the text a little wider than Chromium.
      expect(label.x - (amount.x + amount.width)).toBeGreaterThanOrEqual(14);
    }
    expect([...starts], 'the amounts start at different places').toHaveLength(1);
  });
}

test('AR$ rates missing: the dollars stay, and nothing is called cheapest', async ({ page }) => {
  await page.route('https://dolarapi.com/**', (route) => route.abort('internetdisconnected'));
  await page.goto('/');
  await enterAmount(page, '550000');
  await expect(page.locator('.answer .result-box-value')).toHaveText(['93,22', '-', '-']);
  await expect(page.locator('.ars-missing-hint')).toBeVisible();
  await expect(page.locator('.cheapest-badge')).toHaveCount(0);
});

test('a tie puts the badge on both cards', async ({ page }) => {
  // A calibrated DollarApp at exactly the compra costs the same as cash dollars.
  await haveWallets(page, 'arq-dolarapp');
  await page.addInitScript(() => localStorage.setItem('pyg_calc_effective_dollarapp',
    JSON.stringify({ rate: 5900, measuredAt: '2026-12-20', ventaAtCalibration: 6180 })));
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
  await expect(winners(page)).toHaveText(['ARQ / DollarApp', 'Efectivo USD']);
});

test('"Más opciones" holds the rest: closed on every open, below the payment cards', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
  const toggle = page.getByRole('button', { name: /Más opciones/ });
  const inside = [
    page.getByLabel('Tasa del local (opcional)'),
    page.getByRole('switch', { name: 'Descuento turista (sin IVA)' }),
    page.getByText('Tasas USD → ARS'),
    page.getByRole('button', { name: /Ver cotizaciones/ }),
  ];
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  for (const option of inside) await expect(option).toBeHidden();
  const lastCard = (await page.locator('.payment-card').last().boundingBox())!;
  const box = (await toggle.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(lastCard.y + lastCard.height);
  expect(box.height).toBeGreaterThanOrEqual(44);

  await openMoreOptions(page);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  for (const option of inside) await expect(option).toBeVisible();
  await page.reload();
  await waitForRates(page);
  for (const option of inside) await expect(option).toBeHidden();
});
