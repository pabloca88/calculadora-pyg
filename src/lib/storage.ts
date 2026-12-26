import type { ARSRates, SavedCalculatorData, CachedARSData, CalibratedWallet, EffectiveRate } from './types';
import { isRateInRange } from './pygScraping';

const STORAGE_KEY = 'pyg_calc_v7';
const STORAGE_KEY_ARS = 'pyg_calc_v7_ars';
const CALIBRATION_KEYS: Record<CalibratedWallet, string> = {
  arq: 'pyg_calc_effective_dollarapp',
  wallbit: 'pyg_calc_effective_wallbit',
};

/**
 * Guarda datos de la calculadora en localStorage
 */
export const saveCalculatorData = (data: Partial<SavedCalculatorData>): void => {
  try {
    const fullData: SavedCalculatorData = {
      amount: data.amount ?? 0,
      rateChaco: data.rateChaco ?? 0,
      customRate: data.customRate ?? 0,
      selectedFee: data.selectedFee ?? 0,
      customFeeValue: data.customFeeValue ?? '',
      selectedWallet: data.selectedWallet ?? 'arq',
      selectedExchange: data.selectedExchange ?? 'chaco',
      lastSave: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(fullData));
  } catch (e) {
    console.error('Error saving calculator data:', e);
  }
};

/**
 * Carga datos de la calculadora desde localStorage
 */
export const loadCalculatorData = (): Partial<SavedCalculatorData> | null => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch (e) {
    console.error('Error loading calculator data:', e);
    return null;
  }
};

/**
 * Guarda tasas ARS en caché con timestamp
 */
export const saveARSCache = (rates: ARSRates): void => {
  try {
    const data: CachedARSData = {
      rates,
      timestamp: Date.now(),
    };
    localStorage.setItem(STORAGE_KEY_ARS, JSON.stringify(data));
  } catch (e) {
    console.error('Error saving ARS cache:', e);
  }
};

/**
 * ARS cache with the time it was saved, so a stale rate can show its date.
 */
export const loadARSCacheEntry = (): CachedARSData | null => {
  try {
    const cached = localStorage.getItem(STORAGE_KEY_ARS);
    return cached ? JSON.parse(cached) : null;
  } catch (e) {
    console.error('Error loading ARS cache:', e);
    return null;
  }
};

/**
 * Carga tasas ARS desde caché
 */
export const loadARSCache = (): ARSRates | null => loadARSCacheEntry()?.rates ?? null;

/**
 * Saves the user's calibration of a wallet.
 */
export const saveCalibration = (wallet: CalibratedWallet, rate: EffectiveRate): void => {
  try {
    localStorage.setItem(CALIBRATION_KEYS[wallet], JSON.stringify(rate));
  } catch (e) {
    console.error('Error saving the calibration:', e);
  }
};

export const clearCalibration = (wallet: CalibratedWallet): void => {
  try {
    localStorage.removeItem(CALIBRATION_KEYS[wallet]);
  } catch (e) {
    console.error('Error clearing the calibration:', e);
  }
};

/** Whatever well-formed calibration is stored, in range or not. */
const readStoredCalibration = (wallet: CalibratedWallet): EffectiveRate | null => {
  try {
    const saved = localStorage.getItem(CALIBRATION_KEYS[wallet]);
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed.rate !== 'number' || !(parsed.rate > 0) || typeof parsed.measuredAt !== 'string') {
      return null;
    }
    const calibration: EffectiveRate = { rate: parsed.rate, measuredAt: parsed.measuredAt };
    if (typeof parsed.ventaAtCalibration === 'number') calibration.ventaAtCalibration = parsed.ventaAtCalibration;
    return calibration;
  } catch (e) {
    console.error('Error loading the calibration:', e);
    return null;
  }
};

/**
 * The user's own calibration of a wallet, or null if they never measured one
 * (see estimateDollarAppRate and estimateWallbitRate for what is used then). Calibrations saved before 16/11/2026 have no
 * ventaAtCalibration and load as legacy (unadjusted). One outside
 * 4.000–10.000 (a typo saved before the range check existed) is ignored.
 */
export const loadCalibration = (wallet: CalibratedWallet): EffectiveRate | null => {
  const stored = readStoredCalibration(wallet);
  return stored && isRateInRange(stored.rate) ? stored : null;
};

/** True when a saved calibration is being ignored, so the page can say so. */
export const isStoredCalibrationOutOfRange = (wallet: CalibratedWallet): boolean => {
  const stored = readStoredCalibration(wallet);
  return stored !== null && !isRateInRange(stored.rate);
};

/**
 * Limpia todos los datos guardados (para debugging)
 */
export const clearStorage = (): void => {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORAGE_KEY_ARS);
    for (const key of Object.values(CALIBRATION_KEYS)) localStorage.removeItem(key);
  } catch (e) {
    console.error('Error clearing storage:', e);
  }
};
