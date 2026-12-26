import { beforeEach, describe, expect, it } from 'vitest';
import { loadCalculatorData, saveCalculatorData } from '../storage';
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

  it.each([['arq', 'arq-dolarapp'], ['payoneer', 'payoneer'], ['wallbit', 'wallbit']])(
    'first open: the old selector\'s "%s" starts marked, and stays so once the old data is overwritten', (old, id) => {
      localStorage.setItem('pyg_calc_v7', JSON.stringify({ amount: 550000, selectedWallet: old }));
      expect(readMyWallets()).toEqual([id]);
      saveCalculatorData({ amount: 1 });
      expect(loadCalculatorData()!.selectedWallet).toBeUndefined();
      expect(readMyWallets()).toEqual([id]);
    });

  it('carries it over only once: a list already saved wins, even an empty one', () => {
    localStorage.setItem('pyg_calc_v7', JSON.stringify({ selectedWallet: 'payoneer' }));
    saveMyWallets([]);
    expect(readMyWallets()).toEqual([]);
    saveMyWallets(['wallbit']);
    expect(readMyWallets()).toEqual(['wallbit']);
  });

  it('an unknown or malformed old choice marks nothing', () => {
    for (const old of ['{"selectedWallet":"otra"}', '{"selectedWallet":7}', '{}', 'null', 'not json']) {
      localStorage.clear();
      localStorage.setItem('pyg_calc_v7', old);
      expect(readMyWallets()).toEqual([]);
    }
  });

  it('offers the four wallets', () => {
    expect(WALLETS.map((w) => w.name)).toEqual(['Mercado Pago', 'ARQ / DollarApp', 'Payoneer', 'Wallbit']);
  });
});
