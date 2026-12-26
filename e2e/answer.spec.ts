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
    const sizes = await page.locator('.answer span, .answer p').evaluateAll((els) => els.map((el) => parseFloat(getComputedStyle(el).fontSize)));
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
  });
}

for (const width of [382, 390, 669]) { // 382 and 669 px: the iPhone Duo's page, closed and open
  test(`${width}px: the dollars stand out, and the three numbers line up on the right`, async ({ page }) => {
    await page.setViewportSize({ width, height: 678 });
    await page.goto('/');
    await waitForRates(page);
    // "1" is the narrowest digit: without tabular figures the columns would drift.
    for (const amount of ['550000', '1111111']) {
      await enterAmount(page, amount);
      const card = await page.locator('.answer').evaluate((answer) => {
        const style = (el: Element) => { const { fontSize, fontWeight, fontFamily } = getComputedStyle(el); return { fontSize, fontWeight, fontFamily }; };
        const texts = [...answer.querySelectorAll('.result-box-symbol, .result-box-value, .result-box-label, .answer-status')];
        // The width of one digit, for each digit of the two AR$ amounts.
        const digits = [...answer.querySelectorAll('.result-box:not(.result-box--main) .result-box-value')].flatMap((el) =>
          [...el.textContent!].flatMap((char, i) => {
            const range = document.createRange();
            range.setStart(el.firstChild!, i);
            range.setEnd(el.firstChild!, i + 1);
            return /\d/.test(char) ? [Math.round(range.getBoundingClientRect().width * 10)] : [];
          }));
        return {
          rights: [...answer.querySelectorAll('.result-box-value')].map((el) => Math.round(el.getBoundingClientRect().right)),
          values: [...answer.querySelectorAll('.result-box-value')].map(style),
          labels: [...answer.querySelectorAll('.result-box-label')].map(style),
          families: new Set(texts.map((el) => style(el).fontFamily)).size,
          weights: new Set(texts.map((el) => style(el).fontWeight)).size,
          digitWidths: new Set(digits).size,
          heroTexts: answer.querySelector('.result-box--main')!.textContent!.split(' ').length,
        };
      });
      const [hero, oficial, tarjeta] = card.values;
      expect(new Set(card.rights).size, 'numbers not aligned').toBe(1);
      expect(card.digitWidths, 'digits of different widths').toBe(1);
      expect(parseFloat(hero.fontSize)).toBeGreaterThanOrEqual(1.5 * parseFloat(oficial.fontSize));
      expect(tarjeta).toEqual(oficial);
      expect(card.labels[0]).toEqual(card.labels[1]);
      expect(card.families).toBe(1);
      expect(card.weights).toBeLessThanOrEqual(2);
      expect(card.heroTexts, 'the dollars are not alone on their row').toBe(2);
    }
    for (const row of (await page.locator('.answer .result-box').all()).slice(1)) {
      const amount = (await row.locator('.result-box-amount').boundingBox())!;
      const label = (await row.locator('.result-box-label').boundingBox())!;
      expect(label.y).toBeLessThan(amount.y + amount.height);
      // Room to spare: Safari draws the text a little wider than Chromium.
      expect(amount.x - (label.x + label.width)).toBeGreaterThanOrEqual(14);
    }
    const lastRow = (await page.locator('.answer .result-box').last().boundingBox())!;
    expect((await page.locator('.answer-status').boundingBox())!.y).toBeGreaterThanOrEqual(lastRow.y + lastRow.height);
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
