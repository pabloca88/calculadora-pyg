import { beforeEach, describe, expect, it } from 'vitest';
import { MY_WALLETS_KEY, WALLETS, readMyWallets, saveMyWallets } from '../wallets';

beforeEach(() => localStorage.clear());

describe('my wallets', () => {
  it('none is marked until the user does it', () => {
    expect(readMyWallets()).toEqual([]);
  });

  it('round-trips, in the order the cards appear', () => {
    saveMyWallets(['wallbit', 'mercado-pago']);
    expect(readMyWallets()).toEqual(['mercado-pago', 'wallbit']);
  });

  it('drops unknown ids and malformed data', () => {
    saveMyWallets(['wallbit', 'una-que-ya-no-existe']);
    expect(readMyWallets()).toEqual(['wallbit']);
    for (const bad of ['not json', '{"wallbit":true}', 'null', '"wallbit"']) {
      localStorage.setItem(MY_WALLETS_KEY, bad);
      expect(readMyWallets()).toEqual([]);
    }
  });

  it('offers the four wallets', () => {
    expect(WALLETS.map((w) => w.name)).toEqual(['Mercado Pago', 'ARQ / DollarApp', 'Payoneer', 'Wallbit']);
  });
});
