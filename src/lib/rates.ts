import type { ARSRates, DolarAPIResponse, ExchangeHouseRate } from './types';
import { saveARSCache, loadARSCacheEntry } from './storage';

const DOLAR_API_URL = 'https://dolarapi.com/v1/dolares';

/** When a rate was really fetched, and whether it had to come from localStorage. */
export interface RateFreshness {
  fetchedAt: number | null;
  fromCache: boolean;
}

/**
 * "en vivo" is only true for a rate fetched successfully in this session less
 * than 45 min ago (the guaraní rate refreshes every 30 min). Anything else is
 * shown with its date.
 */
export const LIVE_MAX_AGE_MS = 45 * 60 * 1000;

export const isRateLive = ({ fetchedAt, fromCache }: RateFreshness, now = Date.now()): boolean =>
  !fromCache && fetchedAt !== null && now - fetchedAt < LIVE_MAX_AGE_MS;

/**
 * no-store: a copy from the browser's HTTP cache would look freshly fetched.
 * The timeout keeps a weak signal from showing "cargando" forever instead of
 * the dated saved rate (AbortSignal.timeout is missing before iOS 16).
 */
const FETCH_TIMEOUT_MS = 10_000;
const freshRequest = (): RequestInit => ({
  cache: 'no-store',
  signal: AbortSignal.timeout?.(FETCH_TIMEOUT_MS),
});

/**
 * Fetch de tasas ARS desde DolarAPI con fallback a caché
 */
export const fetchARSRates = async (): Promise<ARSRates & RateFreshness> => {
  try {
    const response = await fetch(DOLAR_API_URL, freshRequest());

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    const data: DolarAPIResponse[] = await response.json();

    const oficial = data.find((d) => d.casa === 'oficial');
    const tarjeta = data.find((d) => d.casa === 'tarjeta');
    const bolsa = data.find((d) => d.casa === 'bolsa');
    const cripto = data.find((d) => d.casa === 'cripto');

    const rates: ARSRates = {
      oficial: oficial?.venta ?? null,
      tarjeta: tarjeta?.venta ?? null,
      mep: bolsa?.venta ?? null,
      cripto: cripto?.venta ?? null,
      custom: null,
    };

    // Guarda en caché para fallback offline
    saveARSCache(rates);

    return { ...rates, fetchedAt: Date.now(), fromCache: false };
  } catch (error) {
    console.error('Error fetching ARS rates:', error);

    // Intenta cargar desde caché en caso de error
    const cached = loadARSCacheEntry();
    if (cached) {
      console.log('Using cached ARS rates due to fetch error');
      return { ...cached.rates, fetchedAt: cached.timestamp, fromCache: true };
    }

    // Retorna rates vacías si no hay caché
    return {
      oficial: null,
      tarjeta: null,
      mep: null,
      cripto: null,
      custom: null,
      fetchedAt: null,
      fromCache: false,
    };
  }
};

/**
 * Status del fetch (para mostrar en UI)
 */
export const getARSStatus = (isLoading: boolean, error: boolean): string => {
  if (isLoading) return 'Cargando...';
  if (error) return 'Error';
  return 'en vivo';
};

export type HouseSource = 'chaco' | 'maxi' | 'none';

export interface PygExchangeHouseRates extends RateFreshness {
  rate: ExchangeHouseRate;
  houseSource: HouseSource;
  chacoError?: string;
  cachedAt: string;
}

// _v3: la respuesta de /api/pyg-rates pasa de { chaco } a { rate, source }
// (Chaco con fallback a Maxicambios) — una key nueva evita que un cliente
// con la caché _v2 (que trae `chaco` en vez de `rate`) siga leyendo ese
// formato viejo.
const PYG_HOUSE_CACHE_KEY = 'pyg_calc_house_rates_cache_v3';
const PYG_HOUSE_CACHE_TTL = 30 * 60 * 1000;

interface PygHouseRatesCache {
  data: PygExchangeHouseRates;
  timestamp: number;
}

const NONE_RATES: PygExchangeHouseRates = {
  rate: { compra: null, venta: null, updatedAt: null, source: 'none' },
  houseSource: 'none',
  cachedAt: '',
  fetchedAt: null,
  fromCache: false,
};

/**
 * Fetch de la tasa PYG/USD vía /api/pyg-rates — Cambios Chaco primero, con
 * fallback automático a Maxicambios si Chaco no respondió (Cloudflare
 * bloquea las IPs de Vercel) — con fallback a caché local de 30 minutos.
 */
export const fetchPygExchangeHouseRates = async (force = false): Promise<PygExchangeHouseRates> => {
  if (!force && typeof window !== 'undefined') {
    const cached = localStorage.getItem(PYG_HOUSE_CACHE_KEY);
    if (cached) {
      try {
        const { data, timestamp }: PygHouseRatesCache = JSON.parse(cached);
        if (Date.now() - timestamp < PYG_HOUSE_CACHE_TTL) {
          return { ...data, fetchedAt: timestamp, fromCache: true };
        }
      } catch {
        // sigue al fetch
      }
    }
  }

  try {
    const response = await fetch('/api/pyg-rates', freshRequest());
    if (!response.ok) {
      throw new Error(`API error: ${response.status}`);
    }

    const json = await response.json();
    const data: PygExchangeHouseRates = {
      rate: { ...json.rate, source: json.rate.venta ? 'api' : 'none' },
      houseSource: json.source,
      chacoError: json.chacoError,
      cachedAt: json.cachedAt,
      fetchedAt: Date.now(),
      fromCache: false,
    };

    if (typeof window !== 'undefined') {
      const cache: PygHouseRatesCache = { data, timestamp: Date.now() };
      localStorage.setItem(PYG_HOUSE_CACHE_KEY, JSON.stringify(cache));
    }

    return data;
  } catch (error) {
    console.error('Error fetching PYG exchange house rates:', error);

    if (typeof window !== 'undefined') {
      const cached = localStorage.getItem(PYG_HOUSE_CACHE_KEY);
      if (cached) {
        try {
          const { data, timestamp }: PygHouseRatesCache = JSON.parse(cached);
          return { ...data, fetchedAt: timestamp, fromCache: true };
        } catch {
          // sigue al fallback final
        }
      }
    }

    return NONE_RATES;
  }
};
