import { test, expect, RATE_OK, fulfillJson, enterAmount, haveWallets, openMoreOptions, openMyWallets, waitForRates, amountIn } from './helpers';
import type { Page } from '@playwright/test';

// ─── HELPERS ────────────────────────────────────────────────────────────────
async function waitForEfectivoRateReady(page: Page) {
  const label = page
    .locator('.payment-card')
    .filter({ hasText: 'Efectivo USD' })
    .locator('.payment-card-label');
  // El label es neutral ("La casa te paga ₲X por dólar") sin importar qué casa respondió
  // (Chaco o, si no hay push, Maxicambios) — lo que importa es que deje de
  // mostrar "Falta tasa" y tenga el valor de compra.
  await expect(label).toHaveText(/La casa te paga ₲/, { timeout: 15000 });
}

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 1: CARGA Y ESTADO INICIAL
// ════════════════════════════════════════════════════════════════════════════

test('T01 - La app carga con la marca ¿Cuánto? (título, logo, subtítulo, manifest)', { tag: '@sanity' }, async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('¿Cuánto?');
  await expect(page.locator('h1')).toHaveText('¿Cuánto?');
  await expect(page.locator('.header-subtitle')).toHaveText('guaraníes a pesos y dólares');

  const logo = page.locator('.header-logo');
  await expect(logo).toBeVisible();
  expect(await logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(manifestHref).toBeTruthy();
  const manifest = await (await page.request.get(manifestHref!)).json();
  expect(manifest.name).toBe('¿Cuánto?');
  expect(manifest.short_name).toBe('¿Cuánto?');
  // What the iPhone proposes as the Home Screen name.
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', '¿Cuánto?');
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /guaraníes a pesos y dólares/i);
  for (const icon of manifest.icons) {
    const res = await page.request.get(icon.src);
    expect(res.status(), `manifest icon ${icon.src}`).toBe(200);
    expect(res.headers()['content-type']).toMatch(/^image\//);
  }
});

test('T02 - El input de guaraníes está visible y acepta números', async ({ page }) => {
  await page.goto('/');
  const input = page.locator('[placeholder="0"]').first();
  await expect(input).toBeVisible();
  await input.fill('150000');
  await expect(input).toHaveValue(/150/);
});

test('T03 - Las tasas ARS cargan y muestran valores reales (no ceros)', async ({ page }) => {
  await page.goto('/');
  // Wait for the "en vivo" badge to appear
  await expect(page.locator('.ars-status')).toHaveText('en vivo', { timeout: 15000 });
  // Oficial rate (primer item compacto) debe ser un número real > 1000
  await openMoreOptions(page);
  const oficial = page.locator('.ars-rate-compact-value').first();
  await expect(oficial).toBeVisible();
  const text = (await oficial.textContent()) ?? '';
  const num = parseFloat(text.replace(/[^\d,]/g, '').replace(',', '.'));
  expect(num).toBeGreaterThan(1000);
});

test('T04 - El indicador de estado muestra "en vivo" o "🔄 Actualizar"', async ({ page }) => {
  await page.goto('/');
  // Acotado a .pyg-auto-section: "en vivo" también aparece en el estado de las
  // tasas ARS, que no es este indicador.
  await expect(page.locator('.pyg-auto-section')).toContainText(/en vivo|Actualizar|sin conexión/);
});

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 2: CÁLCULOS PRINCIPALES
// ════════════════════════════════════════════════════════════════════════════

test('T05 - Ingresando ₲100.000 muestra resultado USD > 0', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  const usdBox = page.locator('.result-box').first();
  await expect(usdBox).toContainText('U$D');
  // Value should be between 10 and 30 (sanity check for ₲100.000)
  const usd = await amountIn(usdBox.locator('.result-box-value'));
  expect(usd).toBeGreaterThan(10);
  expect(usd).toBeLessThan(30);
});

test('T06 - El resultado AR$ Oficial es mayor que el USD resultado', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  // Leemos solo .result-box-value: el texto completo de la card incluye el
  // label (ej. "Tarjeta +30%"), cuyos dígitos contaminarían un parseo global.
  const values = page.locator('.result-box-value');
  await expect(values).toHaveCount(3); // USD, Oficial, Tarjeta
  expect(await amountIn(values.nth(1))).toBeGreaterThan(await amountIn(values.nth(0)));
});

test('T07 - AR$ Tarjeta +30% es mayor que AR$ Oficial', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  const values = page.locator('.result-box-value');
  // The dólar tarjeta is 30% over the oficial, but a bank card converts at the
  // venta and cash dollars at the compra, a few percent apart.
  const ratio = (await amountIn(values.nth(2))) / (await amountIn(values.nth(1)));
  expect(ratio).toBeGreaterThan(1.15);
  expect(ratio).toBeLessThan(1.35);
});

test('T08 - El monto cero no muestra resultados de conversión', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '0');
  // Sin monto no hay USD que calcular — el recuadro muestra "-" (sin tasa
  // de mercado de respaldo que invente un valor).
  await expect(page.locator('.result-box-value').first()).toHaveText('-');
});

test('T09 - Cambiar el monto actualiza los resultados', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  const usd = page.locator('.result-box-value').first();
  await enterAmount(page, '100000');
  const first = await amountIn(usd);

  await enterAmount(page, '200000');
  await expect(usd).not.toHaveText(first.toFixed(2).replace('.', ','));
  expect((await amountIn(usd)) / first).toBeCloseTo(2, 0);
});

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 3: TASAS DE CASAS DE CAMBIO (SCRAPING)
// ════════════════════════════════════════════════════════════════════════════

test('T10 - La API /api/pyg-rates devuelve una tasa válida (Chaco o, si no responde, Maxicambios)', async ({ page }) => {
  const response = await page.request.get('/api/pyg-rates');
  expect(response.status()).toBe(200);
  const data = await response.json();

  // La fuente debe ser una de las dos casas de cambio — si fuera 'none' acá
  // (corriendo contra un dev server local, no contra Vercel) algo más grave
  // está roto, así que el test falla en vez de pasar en silencio.
  expect(['chaco', 'maxi']).toContain(data.source);
  expect(data.rate?.venta).toBeGreaterThan(4000);
  expect(data.rate?.venta).toBeLessThan(10000);
  expect(data.rate?.venta).toBeGreaterThan(data.rate?.compra);
});

test('T10b - La API /api/v1/rates (apps nativas) respeta el contrato y coincide con /api/pyg-rates', async ({ page }) => {
  const [v1Res, webRes] = await Promise.all([
    page.request.get('/api/v1/rates'),
    page.request.get('/api/pyg-rates'),
  ]);
  expect(v1Res.status()).toBe(200);
  const v1 = await v1Res.json();
  const web = await webRes.json();

  expect(v1.schemaVersion).toBe(1);
  expect(Object.keys(v1).sort()).toEqual(['ars', 'generatedAt', 'pyg', 'schemaVersion']);
  expect(v1.pyg, 'v1 pyg null con un dev server local: algo más grave está roto').not.toBeNull();
  expect(v1.pyg.venta).toBeGreaterThan(v1.pyg.compra);
  expect(v1.pyg.venta).toBe(web.rate.venta);
  expect(v1.pyg.houseUpdatedAt ?? '').toMatch(/^$|^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00[+-]\d{2}:\d{2}$/);
  expect(v1.ars?.oficial).toBeGreaterThan(0);
  expect(v1.ars?.tarjeta).toBeGreaterThan(v1.ars?.oficial);
});

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 4: CARDS DE MÉTODOS DE PAGO
// ════════════════════════════════════════════════════════════════════════════

test('T12 - Sin billeteras marcadas se muestran 2 cards: tarjeta del banco y efectivo', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  const cards = page.locator('.payment-card');
  await expect(cards.locator('.payment-card-title')).toHaveText(['Tarjeta banco argentino', 'Efectivo USD']);
});

test('T13 - La card Tarjeta banco argentino muestra Dólar Tarjeta +30%', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  const card = page.locator('.payment-card').first();
  await expect(card).toContainText(/Tarjeta banco argentino/i);
  await expect(card).toContainText(/Tarjeta \+30%|Dólar Tarjeta/i);
});

test('T14 - La card Efectivo USD muestra un label neutral ("La casa te paga ₲X por dólar"), nunca Chaco/Maxi ni la tasa de mercado', async ({ page }) => {
  // El copy es neutral sin importar qué casa respondió por detrás (Chaco,
  // o Maxi si Cloudflare bloqueó a Chaco) — ese detalle solo vive dentro de
  // "Ver cotizaciones de casas de cambio".
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  await waitForEfectivoRateReady(page);
  const efectivoCard = page.locator('.payment-card').filter({ hasText: 'Efectivo USD' });
  await expect(efectivoCard).toBeVisible();

  const labelText = (await efectivoCard.locator('.payment-card-label').textContent()) ?? '';
  expect(labelText).toMatch(/^La casa te paga ₲[\d.]+ por dólar/);
  expect(labelText).not.toMatch(/venta/i);
  expect(labelText).not.toMatch(/Chaco|Maxi/i);

  // Un solo campo de tasa ("Tasa del local"), dentro de "Más opciones"; la venta de la
  // casa se muestra pero no se edita.
  await expect(page.locator('.rate-input')).toHaveCount(1);
  await openMoreOptions(page);
  await expect(page.getByLabel('Tasa del local (opcional)')).toBeVisible();
  await expect(page.locator('.casa-cambio-input-label')).toHaveText(/^Venta USD ₲/);

  const usdText = (await efectivoCard.textContent()) ?? '';
  // Con ₲100.000 y la tasa VENTA real (Chaco o Maxi, ambas ~5.500-5.900),
  // el resultado real está en ~17-18 USD. La tasa de mercado (~5836) daría
  // 17,13 — distinto a lo que debería mostrar esta card.
  const match = usdText.match(/U\$D\s*([\d]+[,.][\d]+)/);
  expect(match).not.toBeNull();
  if (match) {
    const val = parseFloat(match[1].replace(',', '.'));
    expect(val).toBeGreaterThan(14);
    expect(val).toBeLessThan(22);
  }
});

test('T15 - Badge "⭐ Más barato" aparece en al menos una card', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  const badge = page.locator('.cheapest-badge').first();
  await expect(badge).toBeVisible();
});

test('T16 - Marcar una billetera agrega su card; desmarcarla la saca', async ({ page }) => {
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '100000');
  const payoneer = page.locator('.payment-card').filter({ hasText: 'Payoneer' });
  await expect(payoneer).toHaveCount(0);

  await openMyWallets(page);
  const checkbox = page.getByRole('checkbox', { name: 'Payoneer' });
  await checkbox.check();
  await expect(payoneer).toContainText('Tasa Mastercard +1.8%');
  await checkbox.uncheck();
  await expect(payoneer).toHaveCount(0);
});

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 6: REGRESIONES CRÍTICAS
// ════════════════════════════════════════════════════════════════════════════

test('T19 - REGRESIÓN: ₲100.000 efectivo NO muestra 17,13 USD (bug viejo)', async ({ page }) => {
  await page.goto('/');
  await enterAmount(page, '100000');
  await waitForEfectivoRateReady(page);

  // El bug viejo mostraba U$D 17,13 usando la tasa de mercado (5.836).
  // Con la tasa COMPRA de la casa el resultado debe ser distinto.
  const efectivoCard = page.locator('.payment-card').filter({ hasText: 'Efectivo USD' });
  const text = (await efectivoCard.textContent()) ?? '';
  const match = text.match(/U\$D\s*([\d]+[,.][\d]+)/);
  expect(match).not.toBeNull();
  if (match) {
    const val = parseFloat(match[1].replace(',', '.'));
    // 17,13 era el valor con el bug — el valor real con la tasa de Chaco no
    // debería coincidir con eso (±0.10 de tolerancia)
    const isBuggyValue = Math.abs(val - 17.13) < 0.15;
    expect(isBuggyValue).toBe(false);
  }
});

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 7: FALLBACK CHACO → MAXI (mockeado, no depende de qué fuente esté
// disponible en el momento de correr el test) — el copy es neutral: la UI
// principal nunca debe filtrar si la tasa vino de Chaco o de Maxi.
// ════════════════════════════════════════════════════════════════════════════

test('T20 - Label neutral "La casa te paga ₲X por dólar" cuando la API reporta source=chaco (sin mencionar Chaco)', async ({ page }) => {
  await page.route('**/api/pyg-rates', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rate: { compra: 5580, venta: 5730, updatedAt: '08/10/2026 17:00' },
        source: 'chaco',
        cachedAt: new Date().toISOString(),
      }),
    })
  );

  await page.goto('/');
  await enterAmount(page, '100000');
  const label = page.locator('.payment-card').filter({ hasText: 'Efectivo USD' }).locator('.payment-card-label');
  await expect(label).toHaveText('La casa te paga ₲5.580 por dólar', { timeout: 15000 });
});

test('T21 - Label neutral "La casa te paga ₲X por dólar" cuando la API reporta source=maxi (sin mencionar Maxi/Chaco)', async ({ page }) => {
  await page.route('**/api/pyg-rates', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rate: { compra: 5500, venta: 5750, updatedAt: null },
        source: 'maxi',
        chacoError: 'HTTP 403',
        cachedAt: new Date().toISOString(),
      }),
    })
  );

  await page.goto('/');
  await enterAmount(page, '100000');
  const label = page.locator('.payment-card').filter({ hasText: 'Efectivo USD' }).locator('.payment-card-label');
  // Mismo copy que con source=chaco: el fallback a Maxi es invisible para
  // el usuario en la card principal.
  await expect(label).toHaveText('La casa te paga ₲5.500 por dólar', { timeout: 15000 });
});

test('T21b - "act." muestra el updatedAt de la casa ("12/10 17:25"), no la hora del fetch', async ({ page }) => {
  await page.route('**/api/pyg-rates', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rate: { compra: 5630, venta: 5740, updatedAt: '12/10/2026 17:25' },
        source: 'chaco',
        chacoVia: 'push',
        readAt: '2026-10-12T21:00:00.000Z',
        cachedAt: '2026-10-13T01:19:16.036Z',
      }),
    })
  );

  await page.goto('/');
  const label = page.locator('.casa-cambio-input-label');
  await expect(label).toHaveText('Venta USD ₲5.740 · act. 12/10 17:25', { timeout: 15000 });
});

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 8: TASA DE REFERENCIA (sin fallback a tasa de mercado)
// ════════════════════════════════════════════════════════════════════════════

test('T22 - REGRESIÓN: ₲550.000 con compra Chaco ₲5.600 muestra U$D 98,21 arriba y en Efectivo USD (nunca la venta, 96,49)', async ({ page }) => {
  // Mockeado para que el resultado sea determinístico. Un solo valor en dólares
  // en toda la página: la COMPRA, porque se venden dólares (decidido 26/12/2026).
  await page.route('**/api/pyg-rates', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rate: { compra: 5600, venta: 5700, updatedAt: '13/10/2026 17:00' },
        source: 'chaco',
        chacoVia: 'push',
        cachedAt: new Date().toISOString(),
      }),
    })
  );

  await page.goto('/');
  await enterAmount(page, '550000');

  const usdBox = page.locator('.result-box').first();
  await expect(usdBox.locator('.result-box-value')).toHaveText('98,21', { timeout: 15000 });
  await expect(page.locator('.casa-cambio-input-label')).toHaveText('Venta USD ₲5.700 · act. 13/10 17:00');
  const efectivo = page.locator('.payment-card').filter({ hasText: 'Efectivo USD' });
  await expect(efectivo.locator('.payment-card-label')).toHaveText('La casa te paga ₲5.600 por dólar');
  await expect(efectivo.locator('.payment-card-value')).toHaveText('U$D 98,21');
});

test('T22a - Sin tasa de compra, Efectivo USD muestra "-" y no compite (nunca usa la venta)', async ({ page }) => {
  await page.route('**/api/pyg-rates', fulfillJson({ ...RATE_OK, rate: { ...RATE_OK.rate, compra: null } }));
  await page.goto('/');
  await expect(page.locator('.ars-status')).toHaveText('en vivo', { timeout: 15000 });
  await enterAmount(page, '550000');

  const efectivo = page.locator('.payment-card').filter({ hasText: 'Efectivo USD' });
  await expect(efectivo.locator('.payment-card-value')).toHaveText('U$D -');
  await expect(efectivo.locator('.payment-card-label')).toHaveText('Falta la tasa de compra');
  await expect(efectivo.locator('.cheapest-badge')).toHaveCount(0);
  // Tampoco arriba: ahí falta el dólar, y lo dice.
  await expect(page.locator('.result-box-value').first()).toHaveText('-');
  await expect(page.locator('.answer-status').first()).toHaveText('Falta la tasa de compra');
});

test('T22b - Las tasas guardadas por los dos campos viejos se descartan (significaban otra cosa)', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return;
    for (const key of ['chaco_rate', 'chaco_rate_venta_v1']) {
      localStorage.setItem(key, JSON.stringify({ value: '5.600', savedAt: Date.now() }));
    }
    localStorage.setItem('pyg_calc_v7', JSON.stringify({ customRate: 5600 }));
    sessionStorage.setItem('seeded', '1');
  });
  await page.route('**/api/pyg-rates', fulfillJson(RATE_OK));

  await page.goto('/');
  await enterAmount(page, '550000');

  await expect(page.locator('.result-box').first().locator('.result-box-value')).toHaveText('98,21', { timeout: 15000 });
  await expect(page.getByLabel('Tasa del local (opcional)')).toHaveValue('');
  expect(await page.evaluate(() => [localStorage.getItem('chaco_rate'), localStorage.getItem('chaco_rate_venta_v1')])).toEqual([null, null]);
});

test('T22c - Una tasa del local fuera de 4.000–10.000 avisa, no se usa y no se guarda', async ({ page }) => {
  await page.route('**/api/pyg-rates', fulfillJson(RATE_OK));
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '550000');
  await openMoreOptions(page);

  const rateInput = page.getByLabel('Tasa del local (opcional)');
  const usdValue = page.locator('.result-box').first().locator('.result-box-value');
  const alert = page.locator('.rate-missing-hint[role="alert"]');
  const saved = () => page.evaluate(() => localStorage.getItem('shop_rate_v1'));

  await rateInput.fill('59');
  await expect(alert).toContainText('entre ₲4.000 y ₲10.000');
  await expect(page.locator('.payment-card')).toHaveCount(2);
  await expect(usdValue).toHaveText('98,21');
  expect(await saved()).toBeNull();

  await rateInput.fill('5900');
  await expect(alert).toHaveCount(0);
  await expect(page.locator('.payment-card')).toHaveCount(3);
  await expect(usdValue).toHaveText('98,21');
  expect(await saved()).toContain('5.900');
});

test('T22d - La tasa del local vuelve al reabrir, pero no después de 12 horas', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-26T15:10:00Z') });
  await page.goto('/');
  await waitForRates(page);
  const rateInput = page.getByLabel('Tasa del local (opcional)');
  await openMoreOptions(page);
  await rateInput.fill('5900');
  await page.reload();
  await expect(rateInput).toHaveValue('5.900');
  // Also on a page that was never closed.
  await page.clock.fastForward(12 * 60 * 60 * 1000);
  await expect(rateInput).toHaveValue('');
});

test('T22e - Calibrar DollarApp con "16.69" USD (punto decimal) da ₲5.991,61/USD, no ₲59,92', async ({ page }) => {
  await haveWallets(page, 'arq-dolarapp');
  await page.route('**/api/pyg-rates', fulfillJson(RATE_OK));
  await page.goto('/');
  await expect(page.locator('.casa-cambio-input-label')).toContainText('5.700', { timeout: 15000 });

  await openMyWallets(page);
  const calib = page.locator('.calib-section');
  await calib.getByRole('button', { name: /Registrar operación real/ }).click();
  await calib.getByPlaceholder('Monto pagado en Gs').fill('100000');
  const usd = calib.getByPlaceholder('USD debitados en la app');
  await usd.fill('16.69');
  await expect(usd).toHaveValue('16,69');
  await calib.getByRole('button', { name: 'Guardar tasa' }).click();

  await expect(calib.locator('.conv-expand-label').first()).toContainText('₲5.991,61/USD');
});

test('T25 - DollarApp sin calibrar no compite por "Más barato"; calibrado, compite con la tasa estimada', async ({ page }) => {
  await haveWallets(page, 'arq-dolarapp');
  await page.route('**/api/pyg-rates', fulfillJson(RATE_OK));
  await page.route('https://dolarapi.com/**', fulfillJson([
    { casa: 'oficial', compra: 1525, venta: 1575 },
    { casa: 'tarjeta', compra: 1982.5, venta: 2047.5 },
  ]));
  await page.goto('/');
  await expect(page.locator('.casa-cambio-input-label')).toContainText('5.700', { timeout: 15000 });
  await enterAmount(page, '550000');

  const arqCard = page.locator('.payment-card').filter({ hasText: 'DollarApp' });
  const efectivoCard = page.locator('.payment-card').filter({ hasText: 'Efectivo' });
  // Default 5.991,05 would beat Efectivo at venta 5.700, but it's only a reference value.
  await expect(efectivoCard.locator('.cheapest-badge')).toBeVisible({ timeout: 15000 });
  await expect(arqCard.locator('.cheapest-badge')).toHaveCount(0);
  await expect(arqCard.locator('.payment-card-label')).toContainText('valor de referencia');
  await expect(arqCard.locator('.dollarapp-hint-button')).toBeVisible();

  await arqCard.locator('.dollarapp-hint-button').click();
  const calib = page.locator('.calib-section');
  await calib.getByPlaceholder('Monto pagado en Gs').fill('100000');
  await calib.getByPlaceholder('USD debitados en la app').fill('16.69');
  await calib.getByRole('button', { name: 'Guardar tasa' }).click();

  // Calibrated at today's venta → estimate = measured rate, and it competes.
  await expect(arqCard.locator('.payment-card-label')).toContainText('₲5.991,61/USD · estimado desde tu calibración del');
  await expect(arqCard.locator('.cheapest-badge')).toBeVisible();
  await expect(arqCard.locator('.dollarapp-hint-button')).toHaveCount(0);
  const stored = JSON.parse((await page.evaluate(() => localStorage.getItem('pyg_calc_effective_dollarapp'))) ?? '{}');
  expect(stored.ventaAtCalibration).toBe(5700);
});

test('T23 - Sin tasa de referencia, el recuadro U$D muestra "-" (no cae a una tasa de mercado)', async ({ page }) => {
  await page.route('**/api/pyg-rates', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        rate: { compra: null, venta: null, updatedAt: null },
        source: 'none',
        cachedAt: new Date().toISOString(),
      }),
    })
  );

  await page.goto('/');
  await enterAmount(page, '550000');

  const usdBox = page.locator('.result-box').first();
  await expect(usdBox.locator('.result-box-value')).toHaveText('-', { timeout: 15000 });
});

// ════════════════════════════════════════════════════════════════════════════
// GRUPO 9: ICONOS / FAVICON
// ════════════════════════════════════════════════════════════════════════════

test('T24 - /favicon.ico y /icon.png responden 200 con imagen real, y el HTML los referencia', async ({ page }) => {
  const faviconRes = await page.request.get('/favicon.ico');
  expect(faviconRes.status()).toBe(200);
  expect(faviconRes.headers()['content-type']).toMatch(/^image\//);
  expect((await faviconRes.body()).byteLength).toBeGreaterThan(0);

  const iconRes = await page.request.get('/icon.png');
  expect(iconRes.status()).toBe(200);
  expect(iconRes.headers()['content-type']).toMatch(/^image\//);
  expect((await iconRes.body()).byteLength).toBeGreaterThan(0);

  await page.goto('/');
  const iconLinks = page.locator('link[rel="icon"]');
  await expect(iconLinks).toHaveCount(2);

  const hrefs = await iconLinks.evaluateAll((els) => els.map((el) => el.getAttribute('href') ?? ''));
  expect(hrefs.some((h) => h === '/favicon.ico')).toBe(true);
  expect(hrefs.some((h) => h.startsWith('/icon.png'))).toBe(true);

  const appleIcon = page.locator('link[rel="apple-touch-icon"]');
  await expect(appleIcon).toHaveCount(1);
  const appleHref = await appleIcon.getAttribute('href');
  expect(appleHref).toMatch(/^\/apple-icon\.png/);
});
