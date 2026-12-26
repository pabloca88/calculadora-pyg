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
  test(`${width}px: the dollars stand out on the left, and the two AR$ amounts line up on the right`, async ({ page }) => {
    await page.setViewportSize({ width, height: 678 });
    await page.goto('/');
    await waitForRates(page);
    // "1" is the narrowest digit: without tabular figures the columns would drift.
    for (const amount of ['550000', '1111111']) {
      await enterAmount(page, amount);
      const card = await page.locator('.answer').evaluate((answer) => {
        const style = (el: Element) => { const { fontSize, fontWeight, fontFamily, color } = getComputedStyle(el); return { fontSize, fontWeight, fontFamily, color }; };
        const texts = [...answer.querySelectorAll('.result-box-symbol, .result-box-value, .result-box-label, .answer-status, .answer-ars-date')];
        // The width of one digit, for each digit of the two AR$ amounts.
        const digits = [...answer.querySelectorAll('.result-box:not(.result-box--main) .result-box-value')].flatMap((el) =>
          [...el.textContent!].flatMap((char, i) => {
            const range = document.createRange();
            range.setStart(el.firstChild!, i);
            range.setEnd(el.firstChild!, i + 1);
            return /\d/.test(char) ? [range.getBoundingClientRect().width] : [];
          }));
        return {
          rights: [...answer.querySelectorAll('.result-box-value')].map((el) => Math.round(el.getBoundingClientRect().right)),
          symbols: [...answer.querySelectorAll('.result-box-symbol')].map(style),
          values: [...answer.querySelectorAll('.result-box-value')].map(style),
          labels: [...answer.querySelectorAll('.result-box-label')].map(style),
          families: new Set(texts.map((el) => style(el).fontFamily)).size,
          weights: new Set(texts.map((el) => style(el).fontWeight)).size,
          digitSpread: Math.max(...digits) - Math.min(...digits),
        };
      });
      const [hero, oficial, tarjeta] = card.values;
      expect(card.rights[1], 'AR$ amounts not aligned').toBe(card.rights[2]);
      // Up to 1px is rounding (Linux in CI); without tabular figures it is 4px or more.
      expect(card.digitSpread, 'digits of different widths').toBeLessThan(2);
      expect(parseFloat(hero.fontSize) / parseFloat(oficial.fontSize)).toBeCloseTo(1.6, 2);
      expect(tarjeta).toEqual(oficial);
      card.symbols.forEach((symbol, i) => {
        expect(symbol.color).toBe(card.values[i].color);
        expect(symbol.fontWeight).toBe(card.values[i].fontWeight);
      });
      expect(card.labels[0]).toEqual(card.labels[1]);
      expect(card.families).toBe(1);
      expect(card.weights).toBeLessThanOrEqual(2);
    }
    for (const row of (await page.locator('.answer .result-box').all()).slice(1)) {
      const amount = (await row.locator('.result-box-amount').boundingBox())!;
      const label = (await row.locator('.result-box-label').boundingBox())!;
      expect(label.y).toBeLessThan(amount.y + amount.height);
      // Room to spare: Safari draws the text a little wider than Chromium.
      expect(amount.x - (label.x + label.width)).toBeGreaterThanOrEqual(14);
    }
    // No gap on the left of the dollars, and "en vivo" on their row, at the right edge.
    const hero = (await page.locator('.result-box--main .result-box-amount').boundingBox())!;
    const label = (await page.locator('.result-box-label').first().boundingBox())!;
    const status = (await page.locator('.answer-status').boundingBox())!;
    const amount = (await page.locator('.result-box-amount').last().boundingBox())!;
    expect(Math.abs(hero.x - label.x)).toBeLessThanOrEqual(1);
    expect(status.y).toBeGreaterThanOrEqual(hero.y);
    expect(status.y + status.height).toBeLessThanOrEqual(hero.y + hero.height);
    expect(Math.abs(status.x + status.width - amount.x - amount.width)).toBeLessThanOrEqual(1);
  });
}

test('three text sizes on the whole page, with everything open', async ({ page }) => {
  await haveWallets(page, 'mercado-pago', 'arq-dolarapp', 'payoneer', 'wallbit');
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
  await openMoreOptions(page);
  await page.getByRole('switch', { name: 'Descuento turista (sin IVA)' }).click();
  await page.getByLabel('Tasa del local (opcional)').fill('5950');
  await page.getByText('Mostrar MEP y Cripto').click();
  await page.getByRole('button', { name: /Ver cotizaciones/ }).click();
  await page.getByRole('button', { name: /Mis billeteras/ }).click();
  await page.locator('.calib-section .pyg-auto-custom-toggle').first().click();
  for (const card of await page.locator('.payment-card-header').all()) await card.click();

  const { texts, symbols } = await page.evaluate(() => {
    const px = (el: Element, pseudo?: string) => parseFloat(getComputedStyle(el, pseudo).fontSize);
    const rem = px(document.documentElement);
    const name = (value: number) => ({ 1.9: 'large', 1.1875: 'medium', 0.8125: 'small' })[Math.round((value / rem) * 1e4) / 1e4] ?? `${value}px`;
    const texts: { text: string; size: string }[] = [];
    const symbols: { text: string; ratio: number; sameLook: boolean }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const el = walker.currentNode.parentElement!;
      const text = walker.currentNode.textContent!.trim();
      if (!text || !el.getClientRects().length || el.closest('script, style')) continue;
      if (el.matches('.result-box-symbol, .currency-symbol')) {
        const number = el.matches('.currency-symbol') ? el.parentElement!.querySelector('input')! : el.parentElement!;
        const [mine, its] = [getComputedStyle(el), getComputedStyle(number)];
        symbols.push({ text, ratio: Math.round((px(el) / px(number)) * 100) / 100, sameLook: mine.color === its.color && mine.fontWeight === its.fontWeight });
      } else texts.push({ text, size: name(px(el)) });
    }
    for (const input of document.querySelectorAll('input[type=text]')) {
      texts.push({ text: `input ${input.id}`, size: name(px(input)) });
      if (px(input) < 16) texts.push({ text: `input ${input.id}`, size: 'under 16px: iOS zooms in' });
    }
    return { texts, symbols };
  });
  const withSize = (size: string) => texts.filter((t) => t.size === size).map((t) => t.text);
  expect(texts.length).toBeGreaterThan(60);
  expect(texts.filter((t) => !['large', 'medium', 'small'].includes(t.size))).toEqual([]);
  expect(withSize('large')).toEqual(['84,75']);
  // Every amount is medium: the two AR$ rows, the seven payment methods and the four rates.
  expect(withSize('medium').filter((text) => /\d,\d\d$/.test(text))).toHaveLength(13);
  expect(withSize('small').filter((text) => /^\S*\d,\d\d$/.test(text))).toEqual([]);
  expect(symbols.length).toBeGreaterThanOrEqual(17);
  expect(symbols.filter((s) => s.ratio !== 0.75 || !s.sameLook)).toEqual([]);
});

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
