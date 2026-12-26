import { describe, it, expect, beforeEach } from 'vitest';
import { LEGACY_RATE_KEYS, SHOP_RATE_KEY, SHOP_RATE_TTL_MS, parseShopRate, readShopRate, saveShopRate } from '../shopRate';

const NOW = Date.parse('2026-12-26T17:00:00.000Z');
const store = (value: unknown, savedAt: unknown = NOW) =>
  localStorage.setItem(SHOP_RATE_KEY, JSON.stringify({ value, savedAt }));

beforeEach(() => localStorage.clear());

describe('parseShopRate (same 4.000–10.000 range as the API)', () => {
  it.each([['5.900', 5900], ['4.000', 4000], ['10.000', 10000]])('accepts %s', (typed, rate) => {
    expect(parseShopRate(typed)).toBe(rate);
  });

  it.each(['', '59', '3.999', '10.001', '59.000'])('rejects "%s"', (typed) => {
    expect(parseShopRate(typed)).toBeNull();
  });
});

describe('saveShopRate / readShopRate', () => {
  it('keeps a valid rate for 12 h and then deletes it', () => {
    saveShopRate('5.900', NOW);
    expect(readShopRate(NOW + SHOP_RATE_TTL_MS - 1)).toBe('5.900');
    expect(readShopRate(NOW + SHOP_RATE_TTL_MS)).toBeNull();
    expect(localStorage.getItem(SHOP_RATE_KEY)).toBeNull();
  });

  it.each(['59', ''])('typing "%s" clears the saved rate', (typed) => {
    saveShopRate('5.900', NOW);
    saveShopRate(typed, NOW);
    expect(localStorage.getItem(SHOP_RATE_KEY)).toBeNull();
  });

  it('drops malformed or out-of-range saved data', () => {
    for (const seed of [() => store('59'), () => store(5900), () => store('5.900', 'today'), () => localStorage.setItem(SHOP_RATE_KEY, '5.900'), () => localStorage.setItem(SHOP_RATE_KEY, 'null')]) {
      seed();
      expect(readShopRate(NOW)).toBeNull();
      expect(localStorage.getItem(SHOP_RATE_KEY)).toBeNull();
    }
  });

  it('never reads the rates of the two old fields, and deletes them', () => {
    for (const key of LEGACY_RATE_KEYS) localStorage.setItem(key, JSON.stringify({ value: '5.600', savedAt: NOW }));
    expect(readShopRate(NOW)).toBeNull();
    for (const key of LEGACY_RATE_KEYS) expect(localStorage.getItem(key)).toBeNull();
  });
});
