import { isRateInRange } from './pygScraping';
import { parseNumber } from './format';

/**
 * "Tasa del local": the ₲ per dollar a shop takes. It replaced two fields on
 * 26/12/2026: "El local usa otra tasa" (saved forever, no range check) and a
 * typed "Venta USD" that overrode the reference rate. Their saved values meant
 * something else, so they are deleted instead of being read as a shop's rate.
 */
export const SHOP_RATE_KEY = 'shop_rate_v1';
export const LEGACY_RATE_KEYS = ['chaco_rate_venta_v1', 'chaco_rate', 'maxi_rate'];
/** After this it is probably another shop, or another day's rate. */
export const SHOP_RATE_TTL_MS = 12 * 60 * 60 * 1000;

/**
 * A typed rate ("5.900") → its number, or null outside the same 4.000–10.000
 * range the API enforces: a typo like "59" must never win the comparison.
 */
export const parseShopRate = (value: string): number | null => {
  const rate = parseNumber(value);
  return isRateInRange(rate) ? rate : null;
};

/** Saved rate, or null if malformed, 12 h old or out of range (then deleted). */
export const readShopRate = (now = Date.now()): string | null => {
  for (const key of LEGACY_RATE_KEYS) localStorage.removeItem(key);
  try {
    const { value, savedAt } = JSON.parse(localStorage.getItem(SHOP_RATE_KEY) ?? '{}');
    if (
      typeof value === 'string' &&
      typeof savedAt === 'number' &&
      now - savedAt < SHOP_RATE_TTL_MS &&
      parseShopRate(value) !== null
    ) {
      return value;
    }
  } catch {
    // Not JSON: deleted below.
  }
  localStorage.removeItem(SHOP_RATE_KEY);
  return null;
};

/** Keeps a valid rate for 12 h; anything else clears the saved one. */
export const saveShopRate = (value: string, now = Date.now()): void => {
  if (parseShopRate(value) === null) localStorage.removeItem(SHOP_RATE_KEY);
  else localStorage.setItem(SHOP_RATE_KEY, JSON.stringify({ value, savedAt: now }));
};
