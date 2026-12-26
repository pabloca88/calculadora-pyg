import { beforeEach, describe, expect, it } from 'vitest';
import { TOURIST_METHODS_KEY, hasTouristDiscount, readTouristChoices, saveTouristChoices } from '../touristDiscount';

beforeEach(() => localStorage.clear());

describe('tourist discount per method', () => {
  it('defaults to every method except dollars at the shop rate', () => {
    for (const id of ['tarjeta-banco', 'mercado-pago', 'arq-dolarapp', 'payoneer', 'wallbit', 'efectivo-usd']) {
      expect(hasTouristDiscount(id, {}), id).toBe(true);
    }
    expect(hasTouristDiscount('efectivo-local', {})).toBe(false);
  });

  it('the saved choices win over the default', () => {
    saveTouristChoices({ 'efectivo-local': true, wallbit: false });
    const choices = readTouristChoices();
    expect(hasTouristDiscount('efectivo-local', choices)).toBe(true);
    expect(hasTouristDiscount('wallbit', choices)).toBe(false);
    expect(hasTouristDiscount('payoneer', choices)).toBe(true);
  });

  it.each(['not json', 'null', '"x"', '{"wallbit":"no"}'])('ignores malformed storage: %s', (saved) => {
    localStorage.setItem(TOURIST_METHODS_KEY, saved);
    expect(hasTouristDiscount('wallbit', readTouristChoices())).toBe(true);
  });
});
