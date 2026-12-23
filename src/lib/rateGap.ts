/**
 * Gap between the Chaco venta (pushed from the Mac) and the Maxicambios
 * venta, as a percentage of Maxi's. Chaco is only ever read from the
 * maintainer's Mac, so Maxi is the independent second source:
 *   - POST /api/pyg-rates/push rejects a push above MAX_CHACO_MAXI_GAP_PCT;
 *   - the live monitor fails above the same value (alert only).
 */
export const MAX_CHACO_MAXI_GAP_PCT = 5;

export const ventaGapPct = (chacoVenta: number, maxiVenta: number): number =>
  (Math.abs(chacoVenta - maxiVenta) / maxiVenta) * 100;

/** One push compared with Maxicambios (see rateGapCheck). */
export interface RateGapEntry {
  /** When the comparison ran (ISO). */
  at: string;
  /** When the Mac read Chaco (ISO, from the push). */
  readAt: string;
  chacoCompra: number;
  chacoVenta: number;
  maxiCompra: number | null;
  /** null when Maxi couldn't be read (status "unchecked"). */
  maxiVenta: number | null;
  /** Maxi's own timestamp ("DD/MM/YYYY HH:MM"); its HTML is cached up to 30 min. */
  maxiUpdatedAt: string | null;
  /** null when there was nothing to compare with (status "unchecked"). */
  gapPct: number | null;
  /** Absent in entries logged before 22/12/2026, which were all accepted. */
  status?: 'accepted' | 'rejected' | 'unchecked';
  /** Why the push was accepted without a comparison. */
  reason?: string;
}

export const RATE_GAP_WINDOW_DAYS = 30;
const GAP_BUCKETS = [1, 2, 3, 5] as const;

export interface RateGapSummary {
  /** Pushes actually compared with Maxi, rejected ones included. */
  count: number;
  rejected: number;
  /** Accepted without a comparison (Maxi down, unreadable or too slow). */
  unchecked: number;
  firstAt: string | null;
  lastAt: string | null;
  medianPct: number | null;
  p95Pct: number | null;
  maxPct: number | null;
  /** How many pushes exceeded each gap (1, 2, 3 and 5 %). */
  over: Record<(typeof GAP_BUCKETS)[number], number>;
}

/** Nearest-rank percentile of an ascending list. */
const percentile = (sorted: number[], p: number): number =>
  sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)];

/** Summary of the entries within the last RATE_GAP_WINDOW_DAYS. */
export const summarizeGaps = (entries: RateGapEntry[], now = Date.now()): RateGapSummary => {
  const since = now - RATE_GAP_WINDOW_DAYS * 86_400_000;
  const inWindow = entries.filter((e) => Date.parse(e.at) >= since);
  const recent = inWindow
    .filter((e): e is RateGapEntry & { gapPct: number } => e.gapPct !== null)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const gaps = recent.map((e) => e.gapPct).sort((a, b) => a - b);
  const over = Object.fromEntries(GAP_BUCKETS.map((b) => [b, gaps.filter((g) => g > b).length])) as RateGapSummary['over'];
  return {
    count: recent.length,
    rejected: recent.filter((e) => e.status === 'rejected').length,
    unchecked: inWindow.length - recent.length,
    firstAt: recent[0]?.at ?? null,
    lastAt: recent[recent.length - 1]?.at ?? null,
    medianPct: gaps.length ? percentile(gaps, 50) : null,
    p95Pct: gaps.length ? percentile(gaps, 95) : null,
    maxPct: gaps.length ? gaps[gaps.length - 1] : null,
    over,
  };
};
