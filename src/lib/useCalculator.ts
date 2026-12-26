'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ARSRates, CalibratedWallet, Conversion, EffectiveRate } from './types';
import {
  loadCalculatorData,
  saveCalculatorData,
  clearCalibration,
  isStoredCalibrationOutOfRange,
  loadCalibration,
  saveCalibration,
} from './storage';
import {
  fetchARSRates,
  getARSStatus,
  fetchPygExchangeHouseRates,
  isRateLive,
  type PygExchangeHouseRates,
  type RateFreshness,
} from './rates';
import { calculateConversions, hasValidInputs } from './calculator';
import { formatNumber, parseNumber } from './format';
import { isRateInRange } from './pygScraping';
import { parseShopRate, readShopRate, saveShopRate } from './shopRate';
import { readTouristChoices, saveTouristChoices, type TouristChoices } from './touristDiscount';
import { readMyWallets, saveMyWallets } from './wallets';

const DEFAULT_ARS_RATES: ARSRates = {
  oficial: null,
  tarjeta: null,
  mep: null,
  cripto: null,
  custom: null,
};

const DEFAULT_HOUSE_RATES: PygExchangeHouseRates = {
  rate: { compra: null, venta: null, updatedAt: null, source: 'none' },
  houseSource: 'none',
  cachedAt: '',
  fetchedAt: null,
  fromCache: false,
};

/** Coming back to the app refreshes the rates if the last try is older than this. */
const FOREGROUND_REFRESH_AFTER_MS = 5 * 60 * 1000;

export const useCalculator = () => {
  const [pygAmount, setPygAmount] = useState('');
  const [rateChaco, setRateChaco] = useState('');
  const [shopRate, setShopRateText] = useState('');
  const [touristChoices, setTouristChoices] = useState<TouristChoices>({});
  const [selectedFee, setSelectedFee] = useState<number | 'custom'>(0);
  const [feeCustomValue, setFeeCustomValue] = useState('');
  const [myWallets, setMyWallets] = useState<string[]>([]);
  const [selectedExchange, setSelectedExchange] = useState<'chaco' | 'custom'>('chaco');
  const [arsRates, setArsRates] = useState<ARSRates>(DEFAULT_ARS_RATES);
  const [arsFreshness, setArsFreshness] = useState<RateFreshness>({ fetchedAt: null, fromCache: false });
  const [arsStatus, setArsStatus] = useState('Cargando...');
  const [isArsLoading, setIsArsLoading] = useState(true);
  const [pygHouseRates, setPygHouseRates] = useState<PygExchangeHouseRates>(DEFAULT_HOUSE_RATES);
  const [isHouseRatesLoading, setIsHouseRatesLoading] = useState(true);
  // True once the first try has ended: only then can a rate be called missing.
  const [houseRatesTried, setHouseRatesTried] = useState(false);
  const [arsRatesTried, setArsRatesTried] = useState(false);
  // null until the user calibrates that wallet with a real purchase.
  const [calibrations, setCalibrations] = useState<Record<CalibratedWallet, EffectiveRate | null>>({ arq: null, wallbit: null });
  // A saved calibration outside 4.000–10.000 is ignored, and the page says so.
  const [ignoredCalibrations, setIgnoredCalibrations] = useState<Record<CalibratedWallet, boolean>>({ arq: false, wallbit: false });
  const [showOptionalArs, setShowOptionalArs] = useState(false);
  const [showCustomFee, setShowCustomFee] = useState(false);
  const [expansions, setExpansions] = useState<Record<string, boolean>>({ chaco: false });
  const [results, setResults] = useState<Conversion[]>([]);
  const [showEmptyState, setShowEmptyState] = useState(true);
  const [isError, setIsError] = useState(false);
  // Ticks every minute so an open page stops saying "en vivo" once a rate ages.
  const [now, setNow] = useState(() => Date.now());
  const lastRefreshRef = useRef(0);
  const houseIsLiveRef = useRef(false);

  const loadSavedData = useCallback(() => {
    setCalibrations({ arq: loadCalibration('arq'), wallbit: loadCalibration('wallbit') });
    setIgnoredCalibrations({ arq: isStoredCalibrationOutOfRange('arq'), wallbit: isStoredCalibrationOutOfRange('wallbit') });
    setShopRateText(readShopRate() ?? '');
    setTouristChoices(readTouristChoices());
    setMyWallets(readMyWallets());

    const saved = loadCalculatorData();
    if (!saved) return;

    if (saved.amount) setPygAmount(saved.amount.toLocaleString('es-PY'));
    if (saved.rateChaco) setRateChaco(saved.rateChaco.toLocaleString('es-PY'));
    if (saved.selectedFee !== undefined) {
      if (saved.selectedFee === 'custom') {
        setSelectedFee('custom');
        setShowCustomFee(true);
        if (saved.customFeeValue) setFeeCustomValue(saved.customFeeValue);
      } else {
        setSelectedFee(saved.selectedFee);
      }
    }
    if (saved.selectedExchange) setSelectedExchange(saved.selectedExchange);
  }, []);

  // Always asks the network: a saved copy is only a dated fallback.
  const fetchHouseRates = useCallback(async () => {
    setIsHouseRatesLoading(true);
    const data = await fetchPygExchangeHouseRates(true);
    houseIsLiveRef.current = isRateLive(data);
    setPygHouseRates(data);
    setNow(Date.now());
    setIsHouseRatesLoading(false);
    setHouseRatesTried(true);
  }, []);

  /** Saves a real purchase as the wallet's calibration, with the reference
   *  venta of that moment so later estimates can follow the market. A rate
   *  outside 4.000–10.000 (a typo) is not saved: returns false. */
  const calibrateWallet = useCallback((wallet: CalibratedWallet, pygPaid: number, usdDebited: number, ventaNow: number | null): boolean => {
    const measured = pygPaid / usdDebited;
    if (!isRateInRange(measured)) return false;
    const rate: EffectiveRate = {
      rate: measured,
      measuredAt: new Date().toISOString().slice(0, 10),
    };
    if (ventaNow && ventaNow > 0) rate.ventaAtCalibration = ventaNow;
    saveCalibration(wallet, rate);
    setCalibrations((prev) => ({ ...prev, [wallet]: rate }));
    setIgnoredCalibrations((prev) => ({ ...prev, [wallet]: false }));
    return true;
  }, []);

  const deleteCalibration = useCallback((wallet: CalibratedWallet) => {
    clearCalibration(wallet);
    setCalibrations((prev) => ({ ...prev, [wallet]: null }));
    setIgnoredCalibrations((prev) => ({ ...prev, [wallet]: false }));
  }, []);

  const fetchRates = useCallback(async () => {
    setIsArsLoading(true);
    setIsError(false);
    setArsStatus('Cargando...');

    const { fetchedAt, fromCache, ...data } = await fetchARSRates();
    const error = !data.tarjeta && !data.oficial;
    setArsRates(data);
    setArsFreshness({ fetchedAt, fromCache });
    setNow(Date.now());
    setIsError(error);
    setIsArsLoading(false);
    setArsRatesTried(true);
    setArsStatus(getARSStatus(false, error));
  }, []);

  const calculate = useCallback(() => {
    const conversions = calculateConversions(
      pygAmount,
      rateChaco,
      shopRate,
      '',
      arsRates,
      selectedFee
    );
    setResults(conversions);
    setShowEmptyState(!hasValidInputs(pygAmount, rateChaco, shopRate));
    saveCalculatorData({
      amount: parseNumber(pygAmount),
      rateChaco: parseNumber(rateChaco),
      selectedFee,
      customFeeValue: feeCustomValue,
      selectedExchange,
    });
  }, [pygAmount, rateChaco, shopRate, arsRates, selectedFee, feeCustomValue, selectedExchange]);

  const refreshAll = useCallback(async () => {
    lastRefreshRef.current = Date.now();
    await Promise.all([fetchRates(), fetchHouseRates()]);
  }, [fetchRates, fetchHouseRates]);

  useEffect(() => {
    loadSavedData();
    refreshAll();
    const arsInterval = setInterval(() => {
      fetchRates();
      // A failed guaraní fetch shouldn't wait for its own 30-min turn.
      if (!houseIsLiveRef.current) fetchHouseRates();
    }, 5 * 60 * 1000);
    const houseInterval = setInterval(fetchHouseRates, 30 * 60 * 1000);
    return () => {
      clearInterval(arsInterval);
      clearInterval(houseInterval);
    };
  }, [loadSavedData, refreshAll, fetchRates, fetchHouseRates]);

  // Phones freeze timers in the background: re-check the age (and refresh) when
  // the app comes back to the front or the connection returns.
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      setNow(Date.now());
      if (Date.now() - lastRefreshRef.current > FOREGROUND_REFRESH_AFTER_MS) refreshAll();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', refreshAll);
    return () => {
      clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', refreshAll);
    };
  }, [refreshAll]);

  useEffect(() => {
    calculate();
  }, [calculate]);

  // A page left open past the 12 h must not keep comparing yesterday's shop.
  useEffect(() => {
    if (parseShopRate(shopRate) !== null && readShopRate(now) === null) setShopRateText('');
  }, [now, shopRate]);

  /** Out-of-range text stays in the field to be fixed, but is never saved. */
  const setShopRate = (value: string) => {
    const text = formatNumber(value);
    setShopRateText(text);
    saveShopRate(text);
  };

  const setTouristChoice = (methodId: string, hasDiscount: boolean) => {
    const choices = { ...touristChoices, [methodId]: hasDiscount };
    setTouristChoices(choices);
    saveTouristChoices(choices);
  };

  const setHasWallet = (methodId: string, hasIt: boolean) => {
    const ids = hasIt ? [...myWallets, methodId] : myWallets.filter((id) => id !== methodId);
    setMyWallets(ids);
    saveMyWallets(ids);
  };

  const toggleExpansion = (widget: string) => {
    setExpansions((prev) => ({ ...prev, [widget]: !prev[widget] }));
  };

  const handleFeeSelect = (fee: number | 'custom') => {
    setSelectedFee(fee);
    setShowCustomFee(fee === 'custom');
  };

  const handleFeeCustomChange = (value: string) => {
    setFeeCustomValue(value);
    setSelectedFee(parseFloat(value) || 0);
  };

  return {
    pygAmount,
    setPygAmount,
    rateChaco,
    setRateChaco,
    shopRate,
    setShopRate,
    touristChoices,
    setTouristChoice,
    selectedFee,
    feeCustomValue,
    arsRates,
    arsStatus,
    isArsLoading,
    arsIsLive: isRateLive(arsFreshness, now),
    arsFetchedAt: arsFreshness.fetchedAt,
    pygHouseRates,
    pygIsLive: isRateLive(pygHouseRates, now),
    isHouseRatesLoading,
    houseRatesTried,
    arsRatesTried,
    refreshAll,
    calibrations,
    calibrateWallet,
    ignoredCalibrations,
    deleteCalibration,
    showOptionalArs,
    setShowOptionalArs,
    showCustomFee,
    expansions,
    results,
    showEmptyState,
    toggleExpansion,
    handleFeeSelect,
    handleFeeCustomChange,
    setSelectedFee,
    setShowCustomFee,
    setResults,
    setShowEmptyState,
    setArsRates,
    isError,
    myWallets,
    setHasWallet,
    selectedExchange,
    setSelectedExchange,
  };
};
