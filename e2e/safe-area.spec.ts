import { test, expect } from '@playwright/test';
import { RATE_OK, fulfillJson, enterAmount } from './helpers';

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
];

for (const { width, height, left, right } of CASES) {
  test(`${width}x${height}, insets left ${left} / right ${right}: centered and clear of the cutout`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, bottom: 0, left, right } });
    await page.route('**/api/pyg-rates', fulfillJson(RATE_OK));
    await page.goto('/');
    await expect(page.locator('.result-box').first().locator('.result-box-label')).toHaveText('🟢 en vivo', { timeout: 30000 });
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
      expect(Math.abs(box.x - rightMargin), `${selector} off-center`).toBeLessThanOrEqual(2);
      expect(box.x, `${selector} under the left cutout`).toBeGreaterThanOrEqual(left);
      expect(rightMargin, `${selector} under the right cutout`).toBeGreaterThanOrEqual(right);
    }
    // Equal side padding narrows the card: no price may run out of its box.
    const cut = await page.evaluate(() =>
      [...document.querySelectorAll('.result-box-value, .payment-card-value')]
        .filter((el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          const box = el.closest('.result-box, .payment-card')!.getBoundingClientRect();
          return el.scrollWidth > el.clientWidth || range.getBoundingClientRect().right > box.right;
        })
        .map((el) => el.textContent)
    );
    expect(cut).toEqual([]);

    const { scrollWidth, clientWidth } = await page.evaluate(() => document.documentElement);
    expect(scrollWidth).toBe(clientWidth);
  });
}
