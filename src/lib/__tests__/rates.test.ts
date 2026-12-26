import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchARSRates, getARSStatus, fetchPygExchangeHouseRates, isRateLive } from '../rates';
import * as storage from '../storage';

beforeEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

const mockApiResponse = [
  { casa: 'oficial', nombre: 'Oficial', compra: 980, venta: 1000 },
  { casa: 'tarjeta', nombre: 'Tarjeta', compra: 1270, venta: 1300 },
  { casa: 'bolsa', nombre: 'Bolsa/MEP', compra: 1240, venta: 1250 },
  { casa: 'cripto', nombre: 'Cripto', compra: 1260, venta: 1280 },
];

describe('fetchARSRates', () => {
  it('returns parsed rates from API on success', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockApiResponse,
    }));

    const rates = await fetchARSRates();

    expect(rates.oficial).toBe(1000);
    expect(rates.tarjeta).toBe(1300);
    expect(rates.mep).toBe(1250);
    expect(rates.cripto).toBe(1280);
    expect(rates.custom).toBeNull();
  });

  it('caches rates to localStorage after successful fetch', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockApiResponse,
    }));

    await fetchARSRates();

    const cached = storage.loadARSCache();
    expect(cached?.tarjeta).toBe(1300);
  });

  it('falls back to cached rates when fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));

    storage.saveARSCache({ oficial: 999, tarjeta: 1299, mep: null, cripto: null, custom: null });

    const rates = await fetchARSRates();

    expect(rates.tarjeta).toBe(1299);
  });

  it('returns empty rates when fetch fails and no cache exists', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));

    const rates = await fetchARSRates();

    expect(rates.oficial).toBeNull();
    expect(rates.tarjeta).toBeNull();
    expect(rates.mep).toBeNull();
    expect(rates.cripto).toBeNull();
  });

  it('falls back to cache when API returns non-ok status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));

    storage.saveARSCache({ oficial: 999, tarjeta: 1299, mep: null, cripto: null, custom: null });

    const rates = await fetchARSRates();

    expect(rates.tarjeta).toBe(1299);
  });
});

describe('getARSStatus', () => {
  it('returns "Cargando..." while loading', () => {
    expect(getARSStatus(true, false)).toBe('Cargando...');
  });

  it('returns "Error" when there is an error', () => {
    expect(getARSStatus(false, true)).toBe('Error');
  });

  it('returns "en vivo" on success', () => {
    expect(getARSStatus(false, false)).toBe('en vivo');
  });
});

describe('fetchPygExchangeHouseRates', () => {
  const mockChacoResponse = {
    rate: { compra: 5580, venta: 5730, updatedAt: '08/10/2026 17:00' },
    source: 'chaco',
    cachedAt: '2026-10-08T19:00:00.000Z',
  };

  it('returns parsed rates from /api/pyg-rates on success, tagged as api source', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => mockChacoResponse,
    }));

    const rates = await fetchPygExchangeHouseRates(true);

    expect(rates.rate.venta).toBe(5730);
    expect(rates.rate.source).toBe('api');
    expect(rates.houseSource).toBe('chaco');
  });

  it('surfaces houseSource "maxi" and chacoError when the API fell back', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        rate: { compra: 5500, venta: 5750, updatedAt: null },
        source: 'maxi',
        chacoError: 'HTTP 403',
        cachedAt: '2026-10-08T19:00:00.000Z',
      }),
    }));

    const rates = await fetchPygExchangeHouseRates(true);

    expect(rates.rate.venta).toBe(5750);
    expect(rates.houseSource).toBe('maxi');
    expect(rates.chacoError).toBe('HTTP 403');
  });

  it('falls back to all-null rates when fetch fails and there is no cache', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));

    const rates = await fetchPygExchangeHouseRates(true);

    expect(rates.rate.venta).toBeNull();
    expect(rates.rate.source).toBe('none');
    expect(rates.houseSource).toBe('none');
  });

  it('marks rate as source "none" when neither Chaco nor Maxi returned a venta value', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        rate: { compra: null, venta: null, updatedAt: null },
        source: 'none',
        cachedAt: '2026-10-08T19:00:00.000Z',
      }),
    }));

    const rates = await fetchPygExchangeHouseRates(true);

    expect(rates.rate.source).toBe('none');
    expect(rates.houseSource).toBe('none');
  });
});

describe('freshness: what may be called "en vivo"', () => {
  const NINE_DAYS = 9 * 86_400_000;
  const ok = (json: unknown) => vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => json }));
  const offline = () => vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network error')));
  const pygResponse = { rate: { compra: 5900, venta: 6180, updatedAt: '17/12/2026 12:05' }, source: 'chaco', cachedAt: '' };

  it('isRateLive: fetched, not from the cache, and under 45 minutes old', () => {
    const now = Date.now();
    const limit = 45 * 60 * 1000; // written out: comparing with LIVE_MAX_AGE_MS would accept any limit
    expect(isRateLive({ fetchedAt: now, fromCache: false }, now)).toBe(true);
    expect(isRateLive({ fetchedAt: now - limit + 1, fromCache: false }, now)).toBe(true);
    expect(isRateLive({ fetchedAt: now - limit, fromCache: false }, now)).toBe(false);
    expect(isRateLive({ fetchedAt: now, fromCache: true }, now)).toBe(false);
    expect(isRateLive({ fetchedAt: null, fromCache: false }, now)).toBe(false);
  });

  it('ARS: a fresh fetch is live; the offline copy keeps the time it was saved', async () => {
    ok(mockApiResponse);
    expect(isRateLive(await fetchARSRates())).toBe(true);

    const savedAt = Date.now() - NINE_DAYS;
    localStorage.setItem('pyg_calc_v7_ars', JSON.stringify({ rates: { oficial: 999, tarjeta: 1299 }, timestamp: savedAt }));
    offline();
    const rates = await fetchARSRates();
    expect(rates).toMatchObject({ oficial: 999, fetchedAt: savedAt, fromCache: true });
    expect(isRateLive(rates)).toBe(false);
  });

  it('PYG: a fresh fetch is live; the offline copy keeps the time it was saved', async () => {
    ok(pygResponse);
    expect(isRateLive(await fetchPygExchangeHouseRates(true))).toBe(true);

    offline();
    const cached = await fetchPygExchangeHouseRates(true);
    expect(cached.rate.venta).toBe(6180);
    expect(cached.fromCache).toBe(true);
    expect(isRateLive(cached)).toBe(false);
  });

  it('bypasses the HTTP cache, which would make an old copy look fresh', async () => {
    ok(mockApiResponse);
    await fetchARSRates();
    expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ cache: 'no-store' }));
  });
});
