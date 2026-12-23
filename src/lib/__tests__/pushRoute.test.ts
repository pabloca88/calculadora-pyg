import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const writePushedChaco = vi.fn();
const isPushRateLimited = vi.fn();
const appendRateGap = vi.fn();
vi.mock('@/lib/chacoPushStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../chacoPushStore')>();
  return { ...actual, isStoreConfigured: () => true, writePushedChaco, isPushRateLimited, appendRateGap };
});

// Gap logging runs in next/server's after(); capture the callbacks to run them
// on demand. The comparison itself is real; only the Maxicambios read is mocked.
const afterCallbacks: Array<() => unknown> = [];
const afterMock = vi.fn((fn: () => unknown) => { afterCallbacks.push(fn); });
vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: (fn: () => unknown) => afterMock(fn),
}));
const runAfter = () => Promise.all(afterCallbacks.map((fn) => fn()));
const fetchMaxiRate = vi.fn();
vi.mock('@/lib/liveRates', () => ({ fetchMaxiRate }));
const MAXI = { compra: 5600, venta: 5700, updatedAt: '12/10/2026 16:26' };

const { POST } = await import('../../app/api/pyg-rates/push/route');

const BODY = { compra: 5630, venta: 5740, updatedAt: '12/10/2026 17:25', readAt: new Date().toISOString() };
const req = (body: unknown, token?: string) =>
  new Request('http://localhost/api/pyg-rates/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

describe('POST /api/pyg-rates/push', () => {
  beforeEach(() => {
    vi.stubEnv('PUSH_TOKEN', 'secret-token');
    writePushedChaco.mockReset().mockResolvedValue(undefined);
    afterCallbacks.length = 0;
    afterMock.mockClear().mockImplementation((fn: () => unknown) => { afterCallbacks.push(fn); });
    appendRateGap.mockReset().mockResolvedValue(undefined);
    fetchMaxiRate.mockReset().mockResolvedValue(MAXI);
    isPushRateLimited.mockReset().mockResolvedValue(false);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('401 sin token o con token incorrecto', async () => {
    expect((await POST(req(BODY))).status).toBe(401);
    expect((await POST(req(BODY, 'wrong'))).status).toBe(401);
    expect(writePushedChaco).not.toHaveBeenCalled();
  });

  it('400 si la tasa no pasa la cordura', async () => {
    const res = await POST(req({ ...BODY, compra: 3000 }, 'secret-token'));
    expect(res.status).toBe(400);
    expect(writePushedChaco).not.toHaveBeenCalled();
  });

  it('400 con JSON inválido', async () => {
    expect((await POST(req('{no json', 'secret-token'))).status).toBe(400);
  });

  it('200 y guarda el valor con token correcto', async () => {
    const res = await POST(req(BODY, 'secret-token'));
    expect(res.status).toBe(200);
    expect(writePushedChaco).toHaveBeenCalledWith(BODY);
  });

  it('503 si PUSH_TOKEN no está configurado', async () => {
    vi.stubEnv('PUSH_TOKEN', '');
    expect((await POST(req(BODY, 'secret-token'))).status).toBe(503);
  });

  it('413 when the body exceeds 2 KB (declared or actual size), without storing', async () => {
    const big = { ...BODY, updatedAt: 'x'.repeat(4000) };
    expect((await POST(req(big, 'secret-token'))).status).toBe(413);

    const lying = new Request('http://localhost/api/pyg-rates/push', {
      method: 'POST',
      headers: { Authorization: 'Bearer secret-token', 'Content-Length': '99999' },
      body: JSON.stringify(BODY),
    });
    expect((await POST(lying)).status).toBe(413);
    expect(writePushedChaco).not.toHaveBeenCalled();
  });

  it('429 when the client is rate limited, before checking the token', async () => {
    isPushRateLimited.mockResolvedValue(true);
    expect((await POST(req(BODY, 'secret-token'))).status).toBe(429);
    expect((await POST(req(BODY))).status).toBe(429);
    expect(writePushedChaco).not.toHaveBeenCalled();
  });

  describe('gap vs Maxicambios (rejects over 5 %)', () => {
    it('over 5 % → 400 with the numbers, not stored, logged as rejected', async () => {
      // 6.000 vs 5.700 → 300 / 5.700 = 5,26 %
      const res = await POST(req({ ...BODY, venta: 6000 }, 'secret-token'));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'gap_too_large', chacoVenta: 6000, maxiVenta: 5700, gapPct: 5.26 });
      expect(writePushedChaco).not.toHaveBeenCalled();
      await runAfter();
      expect(appendRateGap).toHaveBeenCalledTimes(1);
      expect(appendRateGap).toHaveBeenCalledWith(expect.objectContaining({ status: 'rejected', gapPct: 5.26, chacoVenta: 6000 }));
    });

    it.each([[5740, 0.7], [5985, 5]])('at or under 5 %% (venta %i) → stored, same response as before, logged', async (venta, gapPct) => {
      const body = { ...BODY, venta };
      const res = await POST(req(body, 'secret-token'));
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true, stored: body });
      expect(writePushedChaco).toHaveBeenCalledWith(body);
      expect(appendRateGap).not.toHaveBeenCalled(); // runs after the response
      await runAfter();
      expect(appendRateGap).toHaveBeenCalledTimes(1);
      expect(appendRateGap).toHaveBeenCalledWith(expect.objectContaining({ status: 'accepted', gapPct }));
    });

    it('Maxi down → stored, logged as unchecked', async () => {
      fetchMaxiRate.mockRejectedValue(new Error('HTTP 503'));
      const res = await POST(req({ ...BODY, venta: 6000 }, 'secret-token'));
      expect(res.status).toBe(200);
      expect(writePushedChaco).toHaveBeenCalledTimes(1);
      await runAfter();
      expect(appendRateGap).toHaveBeenCalledWith(expect.objectContaining({ status: 'unchecked', reason: 'Maxicambios: HTTP 503' }));
    });

    it('Maxi slower than 4 s → stored, logged as unchecked', async () => {
      vi.useFakeTimers({ now: Date.now() });
      try {
        fetchMaxiRate.mockReturnValue(new Promise(() => {}));
        const pending = POST(req(BODY, 'secret-token'));
        await vi.advanceTimersByTimeAsync(3900);
        expect(writePushedChaco).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(200);
        expect((await pending).status).toBe(200);
      } finally {
        vi.useRealTimers();
      }
      expect(writePushedChaco).toHaveBeenCalledTimes(1);
      await runAfter();
      expect(appendRateGap).toHaveBeenCalledWith(expect.objectContaining({ status: 'unchecked', reason: 'Maxicambios: timeout after 4000 ms' }));
    });

    it('earlier rejections (auth, sanity) never reach the comparison', async () => {
      await POST(req({ ...BODY, compra: 3000 }, 'secret-token'));
      await POST(req(BODY, 'wrong'));
      expect(fetchMaxiRate).not.toHaveBeenCalled();
      expect(afterMock).not.toHaveBeenCalled();
    });

    it('a failure to schedule the log never changes the response', async () => {
      afterMock.mockImplementation(() => { throw new Error('after unavailable'); });
      expect((await POST(req(BODY, 'secret-token'))).status).toBe(200);
      expect((await POST(req({ ...BODY, venta: 6000 }, 'secret-token'))).status).toBe(400);
    });
  });
});
