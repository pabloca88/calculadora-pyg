import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sideStripScript } from '../../app/sideStrip';

/**
 * iOS can keep a sideways scroll after the phone is folded (seen in the iPhone
 * Duo simulator), and Chromium can't recreate it. The posture tests themselves
 * are in e2e/safe-area.spec.ts.
 */
describe('sideStripScript: leftover sideways scroll', () => {
  const scrollTo = vi.fn();
  const set = (target: object, name: string, value: unknown) =>
    Object.defineProperty(target, name, { value, configurable: true, writable: true });

  beforeEach(() => {
    vi.useFakeTimers();
    scrollTo.mockClear();
    set(navigator, 'standalone', true);
    set(window, 'scrollTo', scrollTo);
    set(window, 'scrollX', 84);
    set(window, 'scrollY', 120);
    set(window, 'visualViewport', { scale: 1 });
  });
  afterEach(() => {
    vi.useRealTimers();
    set(navigator, 'standalone', undefined);
  });
  const run = () => window.eval(sideStripScript);

  it('goes back to the left edge and keeps the vertical position', () => {
    run();
    expect(scrollTo).toHaveBeenCalledWith(0, 120);
  });

  it('checks again once the phone has settled', () => {
    set(window, 'scrollX', 0);
    run();
    expect(scrollTo).not.toHaveBeenCalled();
    set(window, 'scrollX', 84);
    vi.advanceTimersByTime(600);
    expect(scrollTo).toHaveBeenCalledWith(0, 120);
  });

  it.each([
    ['zoomed in', () => set(window, 'visualViewport', { scale: 2 })],
    ['in a browser tab', () => set(navigator, 'standalone', false)],
  ])('leaves the scroll alone %s', (_, prepare) => {
    prepare();
    run();
    vi.advanceTimersByTime(600);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
