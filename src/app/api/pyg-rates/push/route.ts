import { NextResponse, after } from 'next/server';
import { appendRateGap, isPushRateLimited, isStoreConfigured, validatePushBody, writePushedChaco } from '@/lib/chacoPushStore';
import { checkPushBearer, clientKey } from '@/lib/pushAuth';
import type { RateGapEntry } from '@/lib/rateGap';
import { checkRateGap } from '@/lib/rateGapCheck';

export const dynamic = 'force-dynamic';

// The real payload is ~120 bytes; anything far larger is rejected unread.
const MAX_BODY_BYTES = 2048;

/** Logs the comparison after the response is sent; it never affects the push. */
const logGap = (entry: RateGapEntry) => {
  try {
    after(() => appendRateGap(entry));
  } catch (error) {
    console.error('[pyg-rates/push] could not schedule gap logging:', error);
  }
};

/**
 * Receives the Cambios Chaco rate read on the maintainer's Mac
 * (scripts/push-chaco.ts). Body: { compra, venta, updatedAt, readAt },
 * validated with the same sanity rules as the parsers (400 otherwise).
 * Order: rate limit (429) → auth (401) → body size (413) → JSON/validation (400).
 * Last, the venta is compared with Maxicambios: a gap over
 * MAX_CHACO_MAXI_GAP_PCT is rejected (400 gap_too_large) and not stored; if
 * Maxi can't be read in time the push is accepted (fails open).
 */
export async function POST(request: Request) {
  if (await isPushRateLimited(clientKey(request))) {
    return NextResponse.json({ error: 'too many requests' }, { status: 429 });
  }

  const auth = checkPushBearer(request);
  if (auth === 'not_configured') {
    return NextResponse.json({ error: 'PUSH_TOKEN not configured' }, { status: 503 });
  }
  if (auth === 'unauthorized') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }
  const raw = await request.text();
  if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
    return NextResponse.json({ error: 'payload too large' }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: 'invalid JSON' }, { status: 400 });
  }

  const validation = validatePushBody(body);
  if (!validation.ok) {
    return NextResponse.json({ error: validation.error }, { status: 400 });
  }

  if (!isStoreConfigured()) {
    return NextResponse.json({ error: 'store not configured' }, { status: 503 });
  }

  const gap = await checkRateGap(validation.value);
  if (gap.status === 'rejected') {
    logGap(gap);
    return NextResponse.json(
      { error: 'gap_too_large', chacoVenta: gap.chacoVenta, maxiVenta: gap.maxiVenta, gapPct: gap.gapPct },
      { status: 400 }
    );
  }

  try {
    await writePushedChaco(validation.value);
  } catch (error) {
    console.error('[pyg-rates/push] store write failed:', error);
    return NextResponse.json({ error: 'store write failed' }, { status: 502 });
  }

  logGap(gap);
  return NextResponse.json({ ok: true, stored: validation.value });
}
