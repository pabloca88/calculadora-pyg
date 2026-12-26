import { beforeEach, describe, expect, it } from 'vitest';
import { TOURIST_METHODS_KEY, hasTouristDiscount, readTouristChoices, saveTouristChoices } from '../touristDiscount';

beforeEach(() => localStorage.clear());

describe('tourist discount per method', () => {
  it('defaults to every method, dollars at the shop rate included', () => {
    for (const id of ['tarjeta-banco', 'mercado-pago', 'arq-dolarapp', 'payoneer', 'wallbit', 'efectivo-usd', 'efectivo-local']) {
      expect(hasTouristDiscount(id, {}), id).toBe(true);
    }
  });

  it('the saved choices win over the default', () => {
    saveTouristChoices({ 'efectivo-local': false, wallbit: false });
    const choices = readTouristChoices();
    expect(hasTouristDiscount('efectivo-local', choices)).toBe(false);
    expect(hasTouristDiscount('wallbit', choices)).toBe(false);
    expect(hasTouristDiscount('payoneer', choices)).toBe(true);
  });

  it.each(['not json', 'null', '"x"', '{"wallbit":"no"}'])('ignores malformed storage: %s', (saved) => {
    localStorage.setItem(TOURIST_METHODS_KEY, saved);
    expect(hasTouristDiscount('wallbit', readTouristChoices())).toBe(true);
  });
});
