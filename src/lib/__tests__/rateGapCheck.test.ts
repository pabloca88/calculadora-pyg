import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { checkRateGap, type RateGapDeps } from '../rateGapCheck';

const PUSHED = { compra: 6020, venta: 6180, updatedAt: '16/11/2026 17:00', readAt: '2026-11-16T21:30:07.468Z' };
const MAXI = { compra: 5900, venta: 6150, updatedAt: '16/11/2026 16:26' };
const deps = (over: Partial<RateGapDeps> = {}): RateGapDeps => ({
  fetchMaxi: vi.fn().mockResolvedValue(MAXI),
  now: () => new Date('2026-11-16T21:30:09.000Z'),
  timeoutMs: 50,
  ...over,
});
const maxiVenta = (venta: number) => deps({ fetchMaxi: vi.fn().mockResolvedValue({ ...MAXI, venta }) });

describe('checkRateGap', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it('accepts a normal gap and reports it in %', async () => {
    expect(await checkRateGap(PUSHED, deps())).toEqual({
      at: '2026-11-16T21:30:09.000Z',
      readAt: PUSHED.readAt,
      chacoCompra: 6020,
      chacoVenta: 6180,
      maxiCompra: 5900,
      maxiVenta: 6150,
      maxiUpdatedAt: '16/11/2026 16:26',
      gapPct: 0.49, // 30 / 6150 = 0,4878 % → 0,49
      status: 'accepted',
    });
  });

  it('exactly 5 % is accepted; just over is rejected, in both directions', async () => {
    // Maxi 6.000: 5 % = 300 Gs
    expect((await checkRateGap({ ...PUSHED, venta: 6300 }, maxiVenta(6000))).status).toBe('accepted');
    expect((await checkRateGap({ ...PUSHED, venta: 6301 }, maxiVenta(6000))).status).toBe('rejected');
    expect((await checkRateGap({ ...PUSHED, venta: 5700 }, maxiVenta(6000))).status).toBe('accepted');
    expect((await checkRateGap({ ...PUSHED, venta: 5699 }, maxiVenta(6000))).status).toBe('rejected');
  });

  it('decides on the exact gap, not the rounded one', async () => {
    // 300,2 / 6000 = 5,0033 % → shown as 5, but over the line
    expect(await checkRateGap({ ...PUSHED, venta: 6300.2 }, maxiVenta(6000))).toMatchObject({ gapPct: 5, status: 'rejected' });
  });

  it.each([
    ['Maxi down', vi.fn().mockRejectedValue(new Error('HTTP 503')), 'Maxicambios: HTTP 503'],
    ['no valid venta', vi.fn().mockResolvedValue({ compra: null, venta: null, updatedAt: null }), 'Maxicambios: no valid venta in the page'],
    ['timeout', vi.fn(() => new Promise<never>(() => {})), 'Maxicambios: timeout after 50 ms'],
  ])('fails open and logs why: %s', async (_name, fetchMaxi, reason) => {
    expect(await checkRateGap(PUSHED, deps({ fetchMaxi }))).toMatchObject({
      chacoVenta: 6180, maxiVenta: null, gapPct: null, status: 'unchecked', reason,
    });
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining(reason));
  });
});
