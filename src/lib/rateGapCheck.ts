import type { PushedChacoRate } from './chacoPushStore';
import { fetchMaxiRate } from './liveRates';
import type { ExchangeHouseRate } from './pygScraping';
import { MAX_CHACO_MAXI_GAP_PCT, ventaGapPct, type RateGapEntry } from './rateGap';

/**
 * How long a push waits for Maxicambios. Shorter than the scraper's own 8 s
 * timeout: past this the push is accepted unchecked.
 */
export const MAXI_CHECK_TIMEOUT_MS = 4000;

export interface RateGapDeps {
  fetchMaxi: () => Promise<ExchangeHouseRate>;
  now: () => Date;
  timeoutMs: number;
}

const defaultDeps: RateGapDeps = { fetchMaxi: fetchMaxiRate, now: () => new Date(), timeoutMs: MAXI_CHECK_TIMEOUT_MS };

const withTimeout = async <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout after ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Compares a push with Maxicambios. `rejected` when the venta gap is over
 * MAX_CHACO_MAXI_GAP_PCT. Fails open: if Maxi can't be read, parsed or is too
 * slow, the result is `unchecked` (with the reason) and the push is accepted.
 * Never throws.
 */
export async function checkRateGap(pushed: PushedChacoRate, deps: RateGapDeps = defaultDeps): Promise<RateGapEntry> {
  const base = {
    at: deps.now().toISOString(),
    readAt: pushed.readAt,
    chacoCompra: pushed.compra,
    chacoVenta: pushed.venta,
  };
  try {
    const maxi = await withTimeout(deps.fetchMaxi(), deps.timeoutMs);
    if (maxi.venta === null) throw new Error('no valid venta in the page');
    // Decide on the exact gap; only the reported value is rounded.
    const gapPct = ventaGapPct(pushed.venta, maxi.venta);
    const entry: RateGapEntry = {
      ...base,
      maxiCompra: maxi.compra,
      maxiVenta: maxi.venta,
      maxiUpdatedAt: maxi.updatedAt,
      gapPct: Math.round(gapPct * 100) / 100,
      status: gapPct > MAX_CHACO_MAXI_GAP_PCT ? 'rejected' : 'accepted',
    };
    console[entry.status === 'rejected' ? 'warn' : 'info']('[rate-gap]', JSON.stringify(entry));
    return entry;
  } catch (error) {
    const reason = `Maxicambios: ${error instanceof Error ? error.message : String(error)}`;
    console.warn(`[rate-gap] push accepted unchecked (${reason})`);
    return { ...base, maxiCompra: null, maxiVenta: null, maxiUpdatedAt: null, gapPct: null, status: 'unchecked', reason };
  }
}
