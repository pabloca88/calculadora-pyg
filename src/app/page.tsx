'use client';

import { useState } from 'react';
import Image from 'next/image';
import { brand } from '@/config/brand';
import { useCalculator } from '@/lib/useCalculator';
import { formatNumber, formatCurrency, parseNumber, formatARSRate, parseARSRate, formatHouseUpdatedAt, formatParaguayTime } from '@/lib/format';
import {
  PAYMENT_METHODS_AR,
  MERCADO_PAGO_METHOD,
  SHOP_RATE_METHOD,
  WALLET_METHODS,
  calibrateHint,
  calcPaymentMethod,
  calcReferenceUsdAmount,
  comparableMethods,
  estimateDollarAppRate,
  estimateWallbitRate,
  getCheapestMethodIds,
  priceWithoutIva,
  walletRateLabel,
} from '@/lib/calculator';
import { isRateInRange } from '@/lib/pygScraping';
import { parseShopRate } from '@/lib/shopRate';
import { hasTouristDiscount } from '@/lib/touristDiscount';

const WALLETS = [
  { value: 'arq', label: 'ARQ / DollarApp' },
  { value: 'payoneer', label: 'Payoneer' },
  { value: 'wallbit', label: 'Wallbit' },
];

export default function Page() {
  const {
    pygAmount,
    setPygAmount,
    shopRate,
    setShopRate,
    touristChoices,
    setTouristChoice,
    arsRates,
    arsStatus,
    isArsLoading,
    isError,
    arsIsLive,
    arsFetchedAt,
    pygHouseRates,
    pygIsLive,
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
    expansions,
    toggleExpansion,
    selectedWallet,
    setSelectedWallet,
  } = useCalculator();

  const [isRetrying, setIsRetrying] = useState(false);
  // Off every time the app opens: a forgotten discount would make a price in the
  // next shop look cheaper than it is.
  const [isTouristPrice, setIsTouristPrice] = useState(false);

  // Offline a retry fails at once: "Reintentando…" stays at least half a second
  // so the tap visibly did something.
  const handleRetry = async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    await Promise.all([refreshAll(), new Promise((resolve) => setTimeout(resolve, 500))]);
    setIsRetrying(false);
  };

  const [showCalibForm, setShowCalibForm] = useState(false);
  const [calibGs, setCalibGs] = useState('');
  const [calibUsd, setCalibUsd] = useState('');
  const [calibError, setCalibError] = useState('');

  const handleAmountChange = (value: string) => setPygAmount(formatNumber(value));

  const pygAmountRaw = parseNumber(pygAmount);
  // Every method gets the tourist discount unless unticked (a shop may refuse it
  // with one): what is really paid depends on the method.
  const isDiscounted = (methodId: string) => isTouristPrice && hasTouristDiscount(methodId, touristChoices);
  const pygToPay = (methodId: string) => (isDiscounted(methodId) ? priceWithoutIva(pygAmountRaw) : pygAmountRaw);

  // Tasa única de referencia: VENTA de la casa de cambio (Cambios Chaco, o
  // Maxicambios si Chaco no respondió) vía /api/pyg-rates. No international
  // market rate behind it: without a rate the page shows "-".
  const houseVenta = isRateInRange(pygHouseRates.rate.venta) ? pygHouseRates.rate.venta : null;

  // What the house pays for a dollar bill: only for Efectivo USD, the one method
  // where the user sells dollars. Without it that card shows "-", never the venta.
  const houseCompra = isRateInRange(pygHouseRates.rate.compra) ? pygHouseRates.rate.compra : null;

  // The shop's own ₲ per dollar. It never replaces the house's rate, except when
  // there is none at all (not even a saved one): then it is the only way to get
  // an amount, and the page says which rate it is using.
  const shopRateValue = parseShopRate(shopRate);
  const isShopRateOutOfRange = !!shopRate && shopRateValue === null;
  const isShopRateReference = !houseVenta && houseRatesTried && shopRateValue !== null;
  const referenceVenta = isShopRateReference ? shopRateValue : houseVenta;

  // Base para el recuadro U$D principal y todo lo que deriva de él (Dólar
  // Oficial, Tarjeta +30%). With the switch on they convert the price without
  // IVA, and say so.
  const usdAmount = calcReferenceUsdAmount(isTouristPrice ? priceWithoutIva(pygAmountRaw) : pygAmountRaw, referenceVenta) ?? 0;
  const hasAmount = usdAmount > 0;

  const oficialARS = hasAmount && arsRates.oficial ? usdAmount * arsRates.oficial : null;
  const tarjetaARS = hasAmount && arsRates.tarjeta ? usdAmount * arsRates.tarjeta : null;

  // The wallets with their own rate, which the user can calibrate with a real
  // purchase; the calibration follows the market (see estimateDollarAppRate).
  // Without one, DollarApp shows a reference value that never competes for
  // "cheapest", and Wallbit an estimate with its published fee.
  const walletEstimates = {
    'arq-dolarapp': estimateDollarAppRate(calibrations.arq, houseVenta),
    wallbit: estimateWallbitRate(calibrations.wallbit, calibrations.wallbit ? houseVenta : referenceVenta),
  };
  const ownRate = (methodId: string) =>
    methodId === 'arq-dolarapp' || methodId === 'wallbit' ? walletEstimates[methodId] : null;
  // The chosen wallet, if it can be calibrated.
  const calibWallet = selectedWallet === 'payoneer' ? null : selectedWallet === 'wallbit' ? 'wallbit' : 'arq';
  const calibName = calibWallet === 'wallbit' ? 'Wallbit' : 'DollarApp';
  const calibEstimate = walletEstimates[calibWallet === 'wallbit' ? 'wallbit' : 'arq-dolarapp'];
  const isCalibrationIgnored = calibWallet !== null && ignoredCalibrations[calibWallet];

  const handleSaveCalibration = () => {
    if (!calibWallet) return;
    const pygPaid = parseNumber(calibGs);
    const usdDebited = parseARSRate(calibUsd);
    if (!pygPaid || !usdDebited) {
      setCalibError('Completá los dos montos: guaraníes pagados y dólares debitados.');
      return;
    }
    if (!calibrateWallet(calibWallet, pygPaid, usdDebited, houseVenta)) {
      const measured = (pygPaid / usdDebited).toLocaleString('es-PY', { maximumFractionDigits: 2 });
      setCalibError(`Esa operación da ₲${measured} por dólar. Tiene que estar entre ₲4.000 y ₲10.000. Revisá los montos.`);
      return;
    }
    setCalibError('');
    setCalibGs('');
    setCalibUsd('');
    setShowCalibForm(false);
  };

  // Confirmed because redoing it takes a real purchase.
  const handleDeleteCalibration = () => {
    if (calibWallet && window.confirm(`¿Borrar la calibración de ${calibName}?`)) deleteCalibration(calibWallet);
  };

  // Amounts typed for one wallet must not be saved as another's.
  const handleWalletChange = (wallet: string) => {
    setSelectedWallet(wallet);
    setCalibGs('');
    setCalibUsd('');
    setCalibError('');
  };

  const openCalibration = () => {
    setShowCalibForm(true);
    document.getElementById('wallet-calibration')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const getUsdAmountForMethod = (methodId: string): number => {
    const pyg = pygToPay(methodId);
    const rate =
      methodId === 'efectivo-usd' ? houseCompra
        : methodId === SHOP_RATE_METHOD.id ? shopRateValue
          : ownRate(methodId)?.rate ?? referenceVenta;
    return calcReferenceUsdAmount(pyg, rate) ?? 0;
  };

  // Fixed order: Tarjeta banco, Mercado Pago, [chosen wallet], cash dollars at the
  // house's compra and, once typed, at the shop's.
  const arsRatesForPayment = arsRates.oficial && arsRates.tarjeta
    ? { oficial: arsRates.oficial, tarjeta: arsRates.tarjeta }
    : null;
  // Missing = the first try ended without a rate (never while it is loading).
  const isPygRateMissing = !referenceVenta && houseRatesTried && !isShopRateOutOfRange;
  const isArsRateMissing = !!referenceVenta && !arsRatesForPayment && arsRatesTried;

  const tarjetaBancoMethod = PAYMENT_METHODS_AR.find((m) => m.id === 'tarjeta-banco')!;
  const efectivoUsdMethod = PAYMENT_METHODS_AR.find((m) => m.id === 'efectivo-usd')!;
  const walletMethod =
    selectedWallet === 'payoneer' || selectedWallet === 'wallbit' ? WALLET_METHODS[selectedWallet] : WALLET_METHODS.arq;
  const paymentCards = [
    tarjetaBancoMethod,
    MERCADO_PAGO_METHOD,
    walletMethod,
    // Without a house rate, only the shop's says what cash dollars are worth.
    ...(isShopRateReference ? [] : [efectivoUsdMethod]),
    ...(shopRateValue ? [SHOP_RATE_METHOD] : []),
  ];
  const cheapestIds = hasAmount && arsRatesForPayment
    ? getCheapestMethodIds(getUsdAmountForMethod, arsRatesForPayment, comparableMethods(paymentCards, walletEstimates))
    : [];

  // Same winner as the ⭐ badge, repeated right under the amount. On a tie the
  // AR$ method's amount is the one shown.
  const cheapestMethods = paymentCards.filter((m) => cheapestIds.includes(m.id));
  const cheapestMain = cheapestMethods.find((m) => m.rateType !== 'market') ?? cheapestMethods[0];
  const cheapestARS = cheapestMain && arsRatesForPayment && cheapestMain.rateType !== 'market'
    ? calcPaymentMethod(cheapestMain, getUsdAmountForMethod(cheapestMain.id), arsRatesForPayment)
    : null;
  // Which price the winner pays; a tie between both prices names neither.
  const cheapestPriceLabel = !isTouristPrice ? ''
    : cheapestMethods.every((m) => isDiscounted(m.id)) ? ' · sin IVA'
      : cheapestMethods.some((m) => isDiscounted(m.id)) ? '' : ' · sin descuento';
  // AR$ value of the winning dollars, at the same rate the comparison uses.
  const cheapestUsdInARS = cheapestMain && cheapestARS == null && arsRates.oficial
    ? getUsdAmountForMethod(cheapestMain.id) * arsRates.oficial
    : null;

  // Fecha/hora de la cotización según la propia casa (no la hora del fetch);
  // el detalle de Chaco/Maxi queda solo dentro de "Ver cotizaciones".
  const houseUpdatedAt = formatHouseUpdatedAt(pygHouseRates.rate.updatedAt);

  // Dates for rates that aren't live: the house's own time when it sent one,
  // else when the app saved the rate (always Paraguay time).
  const pygRateDate = houseUpdatedAt ?? (pygHouseRates.fetchedAt ? formatParaguayTime(pygHouseRates.fetchedAt) : null);
  const arsStaleDate =
    !arsIsLive && arsFetchedAt && (arsRates.oficial || arsRates.tarjeta) ? formatParaguayTime(arsFetchedAt) : null;

  // aria-disabled instead of disabled: the button keeps the focus while it works.
  const retryButton = (
    <button type="button" className="retry-btn" onClick={handleRetry} aria-disabled={isRetrying}>
      {isRetrying ? 'Reintentando…' : 'Reintentar'}
    </button>
  );

  const noAmountMessage = () => {
    if (!pygAmountRaw) return 'Ingresá un monto en guaraníes para calcular';
    if (isPygRateMissing) return 'Falta la tasa de cambio';
    return houseRatesTried ? 'Revisá la tasa del local' : 'Cargando la tasa de cambio…';
  };

  const withoutIva = isTouristPrice && hasAmount ? ' · sin IVA' : '';

  const renderEfectivoUsdRates = () => (
    <div className="conv-expand-row">
      <span className="conv-expand-label">
        Tasa: compra {houseCompra ? `₲${houseCompra.toLocaleString('es-PY')}` : '-'}{houseUpdatedAt ? ` · act. ${houseUpdatedAt}` : ''}
      </span>
    </div>
  );

  return (
    <div className="container">
      <header className="header">
        <div className="header-title-row">
          <Image src={brand.images.headerLogo} width={28} height={28} alt="" className="header-logo" priority unoptimized />
          <h1>{brand.name}</h1>
        </div>
        <p className="header-subtitle">{brand.subtitle}</p>
      </header>

      <div className="calculator-body">
        <div className="flag-accent" />

        <div className="section">
          <label htmlFor="pyg-display">Monto en Guaraníes</label>
          <div className="input-wrapper">
            <span className="currency-symbol">₲</span>
            <input
              id="pyg-display"
              type="text"
              placeholder="0"
              inputMode="numeric"
              value={pygAmount}
              onChange={(e) => handleAmountChange(e.target.value)}
            />
          </div>
          {cheapestMain && (
            <div className="cheapest-card">
              <p className="cheapest-card-label">⭐ Más barato{cheapestPriceLabel}</p>
              <p className="cheapest-card-main">
                <span className="cheapest-card-method">{cheapestMethods.map((m) => m.name).join(' y ')}</span>{' '}
                <span className="cheapest-card-amount">
                  <span className="cheapest-card-dot">·</span>{' '}
                  {cheapestARS != null
                    ? `AR$${formatCurrency(cheapestARS)}`
                    : `U$D ${formatCurrency(getUsdAmountForMethod(cheapestMain.id))}`}
                </span>
              </p>
              {cheapestUsdInARS != null && (
                <p className="cheapest-card-ars">≈ AR${Math.round(cheapestUsdInARS).toLocaleString('es-PY')}</p>
              )}
            </div>
          )}
        </div>

        <div className="divider" />

        <div className="pyg-auto-section">
          <div className="result-box">
            <div className="result-box-left">
              <span className="result-box-symbol">U$D</span>
              <span className="result-box-value">{hasAmount ? formatCurrency(usdAmount) : '-'}</span>
            </div>
            {isShopRateReference ? (
              <span className="result-box-label">✏️ tasa del local</span>
            ) : referenceVenta && pygIsLive ? (
              <span className="result-box-label">🟢 en vivo{withoutIva}</span>
            ) : referenceVenta ? (
              <span className="result-box-label result-box-label--stale">
                {isHouseRatesLoading ? '⏳ actualizando' : '🟡 sin conexión'}
                {pygRateDate && <> · <span className="rate-date">tasa del {pygRateDate}</span></>}{withoutIva}
              </span>
            ) : isHouseRatesLoading ? (
              <span className="result-box-label">⏳ cargando...</span>
            ) : (
              <span className="result-box-label">🔴 sin conexión</span>
            )}
          </div>

          {isPygRateMissing && (
            <div className="rate-missing-hint">
              <p role="status">
                No se pudo obtener la tasa de cambio. Reintentá o escribí la tasa del local
                más abajo.
              </p>
              {retryButton}
            </div>
          )}

          <div className="result-box">
            <div className="result-box-left">
              <span className="result-box-symbol">AR$</span>
              <span className="result-box-value">{formatCurrency(oficialARS)}</span>
            </div>
            <span className={`result-box-label ${arsStaleDate ? 'result-box-label--stale' : ''}`}>
              Dólar Oficial{withoutIva}{arsStaleDate && <> <span className="rate-date">🟡 del {arsStaleDate}</span></>}
            </span>
          </div>

          <div className="result-box">
            <div className="result-box-left">
              <span className="result-box-symbol">AR$</span>
              <span className="result-box-value">{formatCurrency(tarjetaARS)}</span>
            </div>
            <span className={`result-box-label ${arsStaleDate ? 'result-box-label--stale' : ''}`}>
              Tarjeta +30%{withoutIva}{arsStaleDate && <> <span className="rate-date">🟡 del {arsStaleDate}</span></>}
            </span>
          </div>

          {isArsRateMissing && (
            <div className="ars-missing-hint">
              <p role="status">Falta la tasa de cambio a pesos: no se pudo obtener el dólar oficial o tarjeta.</p>
              {retryButton}
            </div>
          )}

          <div className="shop-rate">
            <label htmlFor="shop-rate">Tasa del local (opcional)</label>
            <div className="input-wrapper">
              <span className="currency-symbol">₲</span>
              <input
                id="shop-rate"
                type="text"
                className="rate-input"
                placeholder="Ej.: 5.900"
                inputMode="numeric"
                value={shopRate}
                onChange={(e) => setShopRate(e.target.value)}
                aria-describedby="shop-rate-help"
              />
              {shopRate && (
                <button type="button" className="shop-rate-clear" onClick={() => setShopRate('')}>
                  Borrar
                </button>
              )}
            </div>
            {isShopRateOutOfRange ? (
              <p id="shop-rate-help" className="rate-missing-hint" role="alert">
                La tasa del local tiene que estar entre ₲4.000 y ₲10.000 por dólar. Revisá el número.
              </p>
            ) : (
              <p id="shop-rate-help" className="shop-rate-help">
                Guaraníes que te toma el local por cada dólar: la comparamos con las demás formas de
                pago. Se guarda 12 horas.
              </p>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={isTouristPrice}
            className="tourist-switch"
            onClick={() => setIsTouristPrice(!isTouristPrice)}
          >
            <span className="tourist-switch-text">
              <span className="tourist-switch-title">Descuento turista (sin IVA)</span>
              <span className="tourist-switch-detail">
                {isTouristPrice && pygAmountRaw > 0
                  ? `₲${pygAmount} → ₲${Math.round(priceWithoutIva(pygAmountRaw)).toLocaleString('es-PY')} en las formas de pago marcadas`
                  : 'Precio ÷ 1,1. Preguntá si el local lo hace y con qué forma de pago.'}
              </span>
            </span>
            <span className="tourist-switch-track" aria-hidden="true" />
          </button>
          {isTouristPrice && (
            <fieldset className="tourist-methods">
              <legend>¿Con qué formas de pago te lo hacen?</legend>
              {paymentCards.map((method) => (
                <label key={method.id} className="tourist-method">
                  <input
                    type="checkbox"
                    checked={hasTouristDiscount(method.id, touristChoices)}
                    onChange={(e) => setTouristChoice(method.id, e.target.checked)}
                  />
                  <span>{method.name}</span>
                </label>
              ))}
              <p className="tourist-switch-detail">Lo decide cada local. Recordamos lo que marques.</p>
            </fieldset>
          )}
        </div>

        <div className="divider" />

        {/* ¿Cómo vas a pagar? */}
        <div className="section-title">¿Cómo vas a pagar?</div>
        {!hasAmount ? (
          <div className="empty-state-mini">
            {noAmountMessage()}
          </div>
        ) : (
          <div className="results-compact">
            {paymentCards.map((method) => {
              const isCheapest = cheapestIds.includes(method.id);
              const isMarket = method.rateType === 'market';
              const methodUsdAmount = getUsdAmountForMethod(method.id);
              const rawValue = isMarket
                ? (methodUsdAmount || null)
                : arsRatesForPayment && methodUsdAmount
                  ? calcPaymentMethod(method, methodUsdAmount, arsRatesForPayment)
                  : null;

              const feeLabel = method.id === 'wallbit' && calibrations.wallbit ? 'comisión incluida' : method.fee > 0 ? `+${method.fee}%` : '0% comisión';
              const networkFeeLabel = method.network ? `${method.network} · ${feeLabel}` : feeLabel;
              const inARS = arsRates.oficial ? ` · ≈ AR$${formatCurrency(methodUsdAmount * arsRates.oficial)}` : '';
              const rateLabel =
                method.id === SHOP_RATE_METHOD.id
                  ? `Tasa del local ₲${shopRate}${inARS}`
                  : method.id === WALLET_METHODS.wallbit.id
                  ? `${walletRateLabel(walletEstimates.wallbit)}${inARS}`
                  : method.id === 'efectivo-usd'
                    ? houseCompra ? `Compra ₲${houseCompra.toLocaleString('es-PY')}` : 'Falta la tasa de compra'
                    : method.id === 'arq-dolarapp'
                      ? walletRateLabel(walletEstimates['arq-dolarapp'])
                      : method.rateType === 'tarjeta' ? 'Dólar Tarjeta +30%' :
                        method.fee > 0 ? `Tasa Mastercard +${method.fee}%` : 'Tasa interbancaria';

              const mainValueDisplay = isMarket
                ? `U$D ${formatCurrency(rawValue)}`
                : `AR$${formatCurrency(rawValue)}`;

              return (
                <div key={method.id} className={`payment-card ${isCheapest ? 'cheapest' : ''}`}>
                  <button
                    type="button"
                    className="payment-card-header"
                    onClick={() => toggleExpansion(method.id)}
                  >
                    <div className="payment-card-info">
                      <div className="payment-card-title-row">
                        <span className="payment-card-icon">{method.icon}</span>
                        <span className="payment-card-title">{method.name}</span>
                        {isCheapest && <span className="cheapest-badge">⭐ Más barato</span>}
                      </div>
                      <div className="payment-card-network">{networkFeeLabel}</div>
                      <div className={`payment-card-value${isMarket ? ' usd' : ''}`}>{mainValueDisplay}</div>
                      <div className="payment-card-label">
                        {rateLabel}{isTouristPrice && (isDiscounted(method.id) ? ' · sin IVA' : ' · sin descuento')}
                      </div>
                    </div>
                    <span className="conv-card-chevron">{expansions[method.id] ? '▲' : '▼'}</span>
                  </button>
                  {ownRate(method.id) && (!calibEstimate.competes || isCalibrationIgnored) && (
                    <button
                      type="button"
                      className="pyg-auto-custom-toggle dollarapp-hint-button"
                      onClick={openCalibration}
                    >
                      {isCalibrationIgnored
                        ? '⚠️ Tu calibración está fuera de rango y no se usa. Registrá otra operación'
                        : `📊 ${calibrateHint(calibName)}`}
                    </button>
                  )}
                  {expansions[method.id] && (
                    <div className="payment-expand">
                      <div className="payment-expand-note">ℹ️ {method.note}</div>
                      {method.id === 'efectivo-usd' && renderEfectivoUsdRates()}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        <div className="divider" />

        <div className="ars-section">
          <div className="ars-header">
            <span className="ars-title">Tasas USD → ARS</span>
            <span className={`ars-status ${isArsLoading ? 'loading' : isError ? 'error' : arsStaleDate ? 'stale' : ''}`}>
              {!isArsLoading && arsStaleDate
                ? <>🟡 sin conexión · <span className="rate-date">tasa del {arsStaleDate}</span></>
                : arsStatus}
            </span>
          </div>

          <div className="wallet-selector-wrapper">
            <label htmlFor="wallet-select">Billetera Virtual</label>
            <select
              id="wallet-select"
              className="wallet-select"
              value={selectedWallet}
              onChange={(e) => handleWalletChange(e.target.value)}
            >
              {WALLETS.map((w) => (
                <option key={w.value} value={w.value}>{w.label}</option>
              ))}
            </select>
          </div>

          {calibWallet && (
            <div className="calib-section" id="wallet-calibration">
              <div className="conv-expand-label">
                Tasa {calibName}: {calibEstimate.rate > 0 ? walletRateLabel(calibEstimate) : '-'}
              </div>
              {isCalibrationIgnored ? (
                <p className="rate-missing-hint calib-message" role="status">
                  Tu calibración guardada está fuera de rango (₲4.000 a ₲10.000 por dólar) y no se usa.
                  Borrala o registrá otra operación.
                </p>
              ) : calibEstimate.kind === 'published' ? (
                <div className="conv-expand-label dollarapp-hint">Registrá una compra real para usar tu tasa.</div>
              ) : !calibEstimate.competes && (
                <div className="conv-expand-label dollarapp-hint">{calibrateHint(calibName)}</div>
              )}
              {(calibrations[calibWallet] || isCalibrationIgnored) && (
                <button type="button" className="pyg-auto-custom-toggle calib-delete" onClick={handleDeleteCalibration}>
                  Borrar calibración
                </button>
              )}
              <button
                type="button"
                className="pyg-auto-custom-toggle"
                onClick={() => setShowCalibForm(!showCalibForm)}
              >
                {showCalibForm ? 'Registrar operación real ▲' : '📊 Registrar operación real ▼'}
              </button>
              {showCalibForm && (
                <div className="pyg-auto-custom-input">
                  <div className="input-wrapper">
                    <span className="currency-symbol">₲</span>
                    <input
                      type="text"
                      className="rate-input"
                      placeholder="Monto pagado en Gs"
                      inputMode="numeric"
                      value={calibGs}
                      onChange={(e) => {
                        setCalibGs(formatNumber(e.target.value));
                        setCalibError('');
                      }}
                    />
                  </div>
                  <div className="input-wrapper">
                    <span className="currency-symbol">U$D</span>
                    <input
                      type="text"
                      className="rate-input"
                      placeholder="USD debitados en la app"
                      inputMode="decimal"
                      value={calibUsd}
                      // "16.69" and "16,69" both mean 16,69 USD (decimal keypads
                      // show "." or "," depending on the phone's region); it is
                      // normalized to "16,69" so parseARSRate can't misread the dot
                      // as a thousands separator (parseDecimal turned it into 1669).
                      onChange={(e) => {
                        setCalibUsd(formatARSRate(e.target.value));
                        setCalibError('');
                      }}
                    />
                  </div>
                  {calibError && (
                    <p className="rate-missing-hint calib-message" role="alert">{calibError}</p>
                  )}
                  <button type="button" className="pyg-refresh-btn" onClick={handleSaveCalibration}>
                    Guardar tasa
                  </button>
                </div>
              )}
            </div>
          )}

          <div className="ars-rates-compact">
            <div className="ars-rate-compact-item">
              <div className="ars-rate-compact-label">Oficial</div>
              <div className="ars-rate-compact-value">
                {arsRates.oficial ? `AR$${arsRates.oficial.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
              </div>
            </div>
            <div className="ars-rate-compact-item">
              <div className="ars-rate-compact-label">Tarjeta</div>
              <div className="ars-rate-compact-value">
                {arsRates.tarjeta ? `AR$${arsRates.tarjeta.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
              </div>
            </div>
          </div>

          <div className="ars-optional">
            <button
              type="button"
              className="ars-optional-toggle"
              onClick={() => setShowOptionalArs(!showOptionalArs)}
            >
              {showOptionalArs ? 'Ocultar MEP y Cripto ▲' : 'Mostrar MEP y Cripto ▼'}
            </button>
            <div className={`ars-optional-rates ${showOptionalArs ? 'visible' : ''}`}>
              <div className="ars-rate-item">
                <div className="ars-rate-name">MEP</div>
                <div className="ars-rate-value">
                  {arsRates.mep ? `AR$${arsRates.mep.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
                </div>
              </div>
              <div className="ars-rate-item">
                <div className="ars-rate-name">Cripto</div>
                <div className="ars-rate-value">
                  {arsRates.cripto ? `AR$${arsRates.cripto.toLocaleString('es-AR', { minimumFractionDigits: 2 })}` : '-'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Tasa automática — fuente (Chaco/Maxi) solo visible en "Ver cotizaciones" */}
        <div className="casa-cambio-section">
          <div className="casa-cambio-body">
            <p className="casa-cambio-input-label">
              Venta USD{houseVenta ? ` ₲${houseVenta.toLocaleString('es-PY')}` : ' -'}
              {houseUpdatedAt ? ` · act. ${houseUpdatedAt}` : ''}
            </p>
            <p className="casa-cambio-help">Se actualiza automáticamente.</p>
          </div>

          {/* Casas de cambio — consulta secundaria */}
          <button
            type="button"
            className="casa-cambio-header"
            onClick={() => toggleExpansion('casaCambio')}
          >
            <span>📊 Ver cotizaciones de casas de cambio</span>
            <span>{expansions.casaCambio ? '▲' : '▼'}</span>
          </button>
          {expansions.casaCambio && (
            <div className="casa-cambio-body">
              <p className="casa-cambio-intro">Consultá los sitios en vivo para comparar antes de ir</p>

              <div className="casa-cambio-widget">
                <button
                  type="button"
                  className="casa-cambio-widget-toggle"
                  onClick={() => toggleExpansion('casaCambioChacoWidget')}
                >
                  <span>🏦 Cambios Chaco</span>
                  <span className="conv-card-chevron">{expansions.casaCambioChacoWidget ? '▲' : '▼'}</span>
                </button>
                <iframe
                  className={`widget-frame ${expansions.casaCambioChacoWidget ? 'expanded' : ''}`}
                  src="https://www.cambioschaco.com.py/widgets/cotizacion/?lang=es"
                  title="Cambios Chaco"
                />
              </div>

              <div className="casa-cambio-widget">
                <button
                  type="button"
                  className="casa-cambio-widget-toggle"
                  onClick={() => toggleExpansion('casaCambioMaxiWidget')}
                >
                  <span>💵 Maxicambios</span>
                  <span className="conv-card-chevron">{expansions.casaCambioMaxiWidget ? '▲' : '▼'}</span>
                </button>
                <iframe
                  className={`widget-frame ${expansions.casaCambioMaxiWidget ? 'expanded' : ''}`}
                  src="https://www.maxicambios.com.py/share"
                  title="Maxicambios"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="footer">Tasas ARS: DolarApi.com</div>
    </div>
  );
}
