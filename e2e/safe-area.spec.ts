import type { Page } from '@playwright/test';
import { test, expect, RATE_OK, fulfillJson, enterAmount, waitForRates } from './helpers';

/**
 * Cutouts on one side only (landscape notch, foldables). At zero insets a
 * swapped or one-sided padding looks fine, so the insets are emulated through
 * CDP. 466 and 84 are the closed iPhone Duo's screen width and side strip,
 * measured in the iOS 27.2 simulator (which itself reports zero insets).
 */
const CASES = [
  { width: 390, height: 844, left: 0, right: 0 },
  { width: 1280, height: 800, left: 0, right: 0 },
  { width: 466, height: 678, left: 0, right: 84 },
  { width: 466, height: 678, left: 84, right: 0 },
  { width: 844, height: 390, left: 0, right: 59 },
  { width: 844, height: 390, left: 47, right: 47 },
  { width: 951, height: 669, left: 0, right: 84 },
  { width: 951, height: 669, left: 84, right: 0 },
];

/** Amounts that run out of their box. */
const cutAmounts = (page: Page) => page.evaluate(() =>
  [...document.querySelectorAll('.result-box-value, .payment-card-value')]
    .filter((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      const box = el.closest('.result-box, .payment-card')!.getBoundingClientRect();
      return el.scrollWidth > el.clientWidth || range.getBoundingClientRect().right > box.right;
    })
    .map((el) => el.textContent)
);

for (const { width, height, left, right } of CASES) {
  // Too narrow for the whole card with the inset on both sides: it fills what is left.
  const isNarrow = width < 480 + 2 * Math.max(left, right);
  test(`${width}x${height}, insets left ${left} / right ${right}: ${isNarrow ? 'no wasted width' : 'centered'} and clear of the cutout`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left, right } });
    await page.route('**/api/pyg-rates', fulfillJson(RATE_OK));
    await page.goto('/');
    await expect(page.locator('.answer-status').first()).toHaveText('🟢 en vivo', { timeout: 30000 });
    await enterAmount(page, '5500000');
    await expect(page.locator('.payment-card').first().locator('.payment-card-value')).toContainText('.', { timeout: 15000 });

    // The emulation itself must be on, or this test would prove nothing.
    const applied = await page.evaluate(() => {
      const probe = document.createElement('div');
      probe.style.cssText = 'position:fixed;padding:0 env(safe-area-inset-right) 0 env(safe-area-inset-left)';
      document.body.append(probe);
      const { paddingLeft, paddingRight } = getComputedStyle(probe);
      probe.remove();
      return { left: parseFloat(paddingLeft), right: parseFloat(paddingRight) };
    });
    expect(applied).toEqual({ left, right });

    for (const selector of ['.header', '.calculator-body', '.payment-card >> nth=0']) {
      const box = (await page.locator(selector).boundingBox())!;
      const rightMargin = width - (box.x + box.width);
      if (!isNarrow) expect(Math.abs(box.x - rightMargin), `${selector} off-center`).toBeLessThanOrEqual(2);
      expect(box.x, `${selector} under the left cutout`).toBeGreaterThanOrEqual(left);
      expect(rightMargin, `${selector} under the right cutout`).toBeGreaterThanOrEqual(right);
    }
    if (isNarrow) {
      const card = (await page.locator('.calculator-body').boundingBox())!;
      expect(card.width, 'wasted width').toBeCloseTo(width - Math.max(left, 12) - Math.max(right, 12), 0);
    }
    // No price may run out of its box.
    expect(await cutAmounts(page)).toEqual([]);

    const { scrollWidth, clientWidth } = await page.evaluate(() => document.documentElement);
    expect(scrollWidth).toBe(clientWidth);
  });
}

/**
 * Installed on an iPhone with the status bar on top, iOS blurs the page under it
 * and 31px further down. Chromium draws no blur, so what is checked is the
 * position. 47 and 78 were measured on a 390px iPhone 17e (iOS 27.2 simulator).
 */
test('390px, installed app: the title starts below the status bar and its blur', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 47, bottom: 34, left: 0, right: 0 } });
  await page.goto('/');
  for (const selector of ['.header-logo', 'h1']) {
    expect((await page.locator(selector).boundingBox())!.y, `${selector} is blurred`).toBeGreaterThanOrEqual(78);
  }
});

/**
 * The app opened from the Home Screen of an iPhone Duo: iOS keeps an 84px strip
 * outside the page and reports zero insets. Closed and upright the page is only
 * 382px wide, so the card fills it, 12px from the edge and from the strip. In the
 * other postures the whole card fits, centered in the window, not in the page.
 * Opened upright the strip is on top. Sizes and angles from the iOS 27.2
 * simulator, where `screen` is always the closed one (466x678).
 */
const STRIP = 84;
const DUO = {
  closed: { window: 466, page: 382, height: 678, angle: 0, strip: 'right', top: 0 },
  'closed landscape, camera right': { window: 678, page: 594, height: 466, angle: 270, strip: 'right', top: 0 },
  'closed landscape, camera left': { window: 678, page: 594, height: 466, angle: 90, strip: 'left', top: 0 },
  'open portrait': { window: 669, page: 669, height: 869, angle: 0, strip: 'none', top: 82 },
  'open landscape': { window: 951, page: 867, height: 669, angle: 270, strip: 'right', top: 0 },
  'open landscape, turned the other way': { window: 951, page: 867, height: 669, angle: 90, strip: 'right', top: 0 },
} as const;
type Posture = (typeof DUO)[keyof typeof DUO];

async function setPosture(page: Page, posture: Posture) {
  await page.evaluate(
    ({ window: outer, angle, height, top }) => Object.assign(window, { duo: { outer, angle, outerHeight: height + top } }),
    posture
  );
  await page.setViewportSize({ width: posture.page, height: posture.height });
}

async function openOnDuo(page: Page, posture: Posture, standalone = true) {
  await page.addInitScript(({ outer, angle, outerHeight, installed }) => {
    const duo = { outer, angle, outerHeight };
    Object.assign(window, { duo });
    const current = () => (window as unknown as { duo: typeof duo }).duo;
    const define = (target: object, name: string, get: () => unknown) => Object.defineProperty(target, name, { get, configurable: true });
    define(navigator, 'standalone', () => installed);
    define(window, 'outerWidth', () => current().outer);
    define(window, 'outerHeight', () => current().outerHeight);
    define(screen, 'width', () => 466);
    define(screen, 'height', () => 678);
    define(screen.orientation, 'angle', () => current().angle);
  }, { outer: posture.window, angle: posture.angle, outerHeight: posture.height + posture.top, installed: standalone });
  await page.setViewportSize({ width: posture.page, height: posture.height });
  await page.goto('/');
  await waitForRates(page);
  await enterAmount(page, '5500000');
}

/** Closed: the card fills the page, with the header over it. Otherwise: centered in the window. */
async function expectWellPlaced(page: Page, posture: Posture) {
  const isClosed = posture === DUO.closed;
  const pageLeft = posture.strip === 'left' && !isClosed ? STRIP : 0;
  const area = isClosed ? posture.page : posture.window;
  for (const selector of ['.header', '.calculator-body', '.payment-card >> nth=0']) {
    await expect(async () => {
      const box = (await page.locator(selector).boundingBox())!;
      const left = pageLeft + box.x;
      const right = area - left - box.width;
      expect(Math.abs(left - right), `${selector} off-center`).toBeLessThanOrEqual(2);
      expect(left, `${selector} too close to the edge`).toBeGreaterThanOrEqual(12);
      expect(box.x, `${selector} outside the page`).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width, `${selector} outside the page`).toBeLessThanOrEqual(posture.page);
    }).toPass({ timeout: 5000 });
  }
  const card = (await page.locator('.calculator-body').boundingBox())!;
  expect(card.width, 'wasted width').toBe(Math.min(480, posture.page - 24));
  expect(await cutAmounts(page)).toEqual([]);
  const { scrollWidth, clientWidth } = await page.evaluate(() => document.documentElement);
  expect(scrollWidth).toBe(clientWidth);
}

for (const [name, posture] of Object.entries(DUO)) {
  test(`iPhone Duo, installed app, ${name}: ${posture === DUO.closed ? 'the card uses the width next to the strip' : 'centered in the window'}`, async ({ page }) => {
    await openOnDuo(page, posture);
    await expectWellPlaced(page, posture);
  });
}

test('iPhone Duo, installed app, closed: the title has room on top, without wasting it', async ({ page }) => {
  await openOnDuo(page, DUO.closed);
  for (const selector of ['.header-logo', 'h1', '.header-subtitle']) {
    const box = (await page.locator(selector).boundingBox())!;
    expect(box.x + box.width, `${selector} under the strip`).toBeLessThanOrEqual(DUO.closed.window - STRIP);
    expect(box.y, `${selector} too close to the top edge`).toBeGreaterThanOrEqual(18);
  }
  // The status bar is in the side strip: the price must not start lower than needed.
  expect((await page.locator('.header').boundingBox())!.y).toBeLessThanOrEqual(24);
});

test('iPhone Duo, installed app, open portrait: the title starts below the blur under the status bar', async ({ page }) => {
  await openOnDuo(page, DUO['open portrait']);
  for (const selector of ['.header-logo', 'h1']) {
    expect((await page.locator(selector).boundingBox())!.y, `${selector} is blurred`).toBeGreaterThanOrEqual(31);
  }
});

test('iPhone Duo, installed app: stays well placed while it is opened, turned and closed', async ({ page }) => {
  await openOnDuo(page, DUO.closed);
  for (const name of ['open portrait', 'open landscape', 'closed landscape, camera left', 'closed'] as const) {
    await setPosture(page, DUO[name]);
    await expectWellPlaced(page, DUO[name]);
  }
});

test('iPhone Duo, installed app: folding leaves no sideways scroll behind', async ({ page }) => {
  await openOnDuo(page, DUO['open landscape']);
  // iOS can keep the page scrolled sideways after folding. Chromium can't, so
  // the scroll position is simulated, like the sizes above.
  await page.evaluate(() => {
    let left = 40;
    Object.defineProperty(window, 'scrollX', { get: () => left });
    window.scrollTo = ((x: number) => { left = x; }) as typeof window.scrollTo;
  });
  await setPosture(page, DUO.closed);
  await expect.poll(() => page.evaluate(() => window.scrollX)).toBe(0);
});

test('iPhone Duo, installed app: turning back to landscape leaves no empty band on top', async ({ page }) => {
  await openOnDuo(page, DUO['open portrait']);
  // Measured in the iOS 27.2 simulator: scrolled to -72. Chromium can't, so it is simulated.
  await page.evaluate(() => {
    let top = -72;
    Object.defineProperty(window, 'scrollY', { get: () => top });
    window.scrollTo = ((_: number, y: number) => { top = y; }) as typeof window.scrollTo;
  });
  await setPosture(page, DUO['open landscape']);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await expect.poll(async () => Math.round((await page.locator('.header').boundingBox())!.y)).toBe(20);
});

test('the blocks of the card are evenly spaced', async ({ page }) => {
  await openOnDuo(page, DUO.closed);
  const gaps = await page.evaluate(() => {
    const blocks = ['.input-wrapper', '.answer', '.divider', '.payment-card', '.payment-card ~ .payment-card', '.wallets-section', '.wallets-section ~ .wallets-section']
      .map((selector) => document.querySelector(selector)!.getBoundingClientRect());
    return blocks.slice(1).map((box, i) => Math.round(box.top - blocks[i].bottom));
  });
  // Between the divider and the first card there is a title.
  expect(gaps.filter((_, i) => i !== 2)).toEqual([12, 12, 12, 12, 12]);
});

test('in a browser tab a wider window (toolbars, side panels) moves nothing', async ({ page }) => {
  await openOnDuo(page, DUO['open landscape'], false);
  const box = (await page.locator('.calculator-body').boundingBox())!;
  expect(Math.abs(box.x - (867 - box.x - box.width))).toBeLessThanOrEqual(2);
});

for (const [where, start] of [['at the top', 0], ['further down', 150]] as const) {
  test(`iPhone Duo, installed app: a page ${where} stays there after turning the phone`, async ({ page }) => {
    await openOnDuo(page, DUO['open landscape']);
    await page.evaluate((y) => window.scrollTo(0, y), start);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(start);
    await page.waitForTimeout(1300); // the page has settled
    // Measured in the iOS 27.2 simulator: iOS itself moves the page down 38px
    // while it turns, at the same moment as the new size.
    await page.evaluate(() => window.addEventListener('resize', () => {
      window.scrollBy(0, 38);
      Object.assign(window, { moved: window.scrollY });
    }, { once: true, capture: true }));
    await page.setViewportSize({ width: 669, height: 500 }); // short, so that there is room to scroll
    await expect.poll(() => page.evaluate(() => (window as unknown as { moved?: number }).moved)).toBe(start + 38);
    await page.waitForTimeout(1300);
    expect(await page.evaluate(() => window.scrollY)).toBe(start === 0 ? 0 : start + 38);
  });
}
