import { describe, it, expect, beforeEach } from 'vitest';
import {
  saveCalculatorData,
  loadCalculatorData,
  saveARSCache,
  loadARSCache,
  saveCalibration,
  loadCalibration,
  isStoredCalibrationOutOfRange,
  clearCalibration,
  clearStorage,
} from '../storage';
import type { ARSRates } from '../types';

beforeEach(() => {
  localStorage.clear();
});

describe('saveCalculatorData / loadCalculatorData', () => {
  it('returns null when nothing is saved', () => {
    expect(loadCalculatorData()).toBeNull();
  });

  it('round-trips numeric fields', () => {
    saveCalculatorData({
      amount: 620000,
      rateChaco: 6200,
      customRate: 6100,
      selectedFee: 3,
      customFeeValue: '',
    });

    const loaded = loadCalculatorData();
    expect(loaded).not.toBeNull();
    expect(loaded!.amount).toBe(620000);
    expect(loaded!.rateChaco).toBe(6200);
    expect(loaded!.customRate).toBe(6100);
    expect(loaded!.selectedFee).toBe(3);
  });

  it('persists selectedFee as "custom"', () => {
    saveCalculatorData({ selectedFee: 'custom', customFeeValue: '2.5' });
    const loaded = loadCalculatorData();
    expect(loaded!.selectedFee).toBe('custom');
    expect(loaded!.customFeeValue).toBe('2.5');
  });

  it('saves a lastSave timestamp', () => {
    saveCalculatorData({ amount: 100 });
    const loaded = loadCalculatorData();
    expect(loaded!.lastSave).toBeTruthy();
    expect(new Date(loaded!.lastSave!).getTime()).not.toBeNaN();
  });
});

describe('saveARSCache / loadARSCache', () => {
  const rates: ARSRates = { oficial: 1000, tarjeta: 1300, mep: 1250, cripto: 1280, custom: null };

  it('returns null when cache is empty', () => {
    expect(loadARSCache()).toBeNull();
  });

  it('round-trips ARS rates', () => {
    saveARSCache(rates);
    const loaded = loadARSCache();
    expect(loaded).toEqual(rates);
  });
});

describe('saveCalibration / loadCalibration', () => {
  it('returns null when nothing was measured yet (the reference value never counts as a calibration)', () => {
    expect(loadCalibration('arq')).toBeNull();
  });

  it('round-trips a calibration with the venta of that day', () => {
    saveCalibration('arq', { rate: 6020.5, measuredAt: '2026-11-10', ventaAtCalibration: 6200 });
    expect(loadCalibration('arq')).toEqual({ rate: 6020.5, measuredAt: '2026-11-10', ventaAtCalibration: 6200 });
  });

  it('loads a calibration saved before 16/11/2026 (no venta) as legacy', () => {
    localStorage.setItem('pyg_calc_effective_dollarapp', JSON.stringify({ rate: 6020.5, measuredAt: '2026-10-01' }));
    expect(loadCalibration('arq')).toEqual({ rate: 6020.5, measuredAt: '2026-10-01' });
  });

  it('ignores malformed data', () => {
    localStorage.setItem('pyg_calc_effective_dollarapp', '{"rate":"x"}');
    expect(loadCalibration('arq')).toBeNull();
    localStorage.setItem('pyg_calc_effective_dollarapp', 'not json');
    expect(loadCalibration('arq')).toBeNull();
  });
});

describe('calibration range (4.000–10.000 ₲ per USD)', () => {
  const save = (rate: number) => saveCalibration('arq', { rate, measuredAt: '2026-12-20', ventaAtCalibration: 6180 });

  it('ignores a stored typo (₲100.000 / U$D 1,5) and reports it', () => {
    save(100_000 / 1.5);
    expect(loadCalibration('arq')).toBeNull();
    expect(isStoredCalibrationOutOfRange('arq')).toBe(true);
    save(3999.99);
    expect(loadCalibration('arq')).toBeNull();
  });

  it('accepts both limits', () => {
    for (const rate of [4000, 10_000]) {
      save(rate);
      expect(loadCalibration('arq')?.rate).toBe(rate);
      expect(isStoredCalibrationOutOfRange('arq')).toBe(false);
    }
  });

  it('nothing stored, or malformed data, is not reported as out of range', () => {
    expect(isStoredCalibrationOutOfRange('arq')).toBe(false);
    localStorage.setItem('pyg_calc_effective_dollarapp', 'not json');
    expect(isStoredCalibrationOutOfRange('arq')).toBe(false);
  });

  it('clearCalibration removes only the calibration', () => {
    saveCalculatorData({ amount: 1 });
    save(6000);
    clearCalibration('arq');
    expect(loadCalibration('arq')).toBeNull();
    expect(loadCalculatorData()).not.toBeNull();
  });

  it('keeps each wallet apart', () => {
    save(6000);
    saveCalibration('wallbit', { rate: 6250, measuredAt: '2026-12-26', ventaAtCalibration: 6180 });
    expect(loadCalibration('arq')?.rate).toBe(6000);
    clearCalibration('arq');
    expect(loadCalibration('wallbit')?.rate).toBe(6250);
    clearStorage();
    expect(loadCalibration('wallbit')).toBeNull();
  });
});

describe('clearStorage', () => {
  it('removes all storage keys, including the DollarApp calibration', () => {
    saveCalculatorData({ amount: 1 });
    saveARSCache({ oficial: 1000, tarjeta: 1300, mep: null, cripto: null, custom: null });
    saveCalibration('arq', { rate: 6020.5, measuredAt: '2026-10-01' });

    clearStorage();

    expect(loadCalculatorData()).toBeNull();
    expect(loadARSCache()).toBeNull();
    expect(loadCalibration('arq')).toBeNull();
  });
});
