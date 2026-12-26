'use client';

import { useState } from 'react';
import { flushSync } from 'react-dom';
import Image from 'next/image';
import { brand } from '@/config/brand';
import { useCalculator } from '@/lib/useCalculator';
import { formatNumber, formatCurrency, parseNumber, formatHouseUpdatedAt, formatParaguayTime } from '@/lib/format';
import {
  PAYMENT_METHODS_AR,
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
import { CALIBRATED_WALLETS, WALLETS } from '@/lib/wallets';
import type { CalibratedWallet } from '@/lib/types';
import { WalletCalibration } from './WalletCalibration';

const CALIBRATED_NAMES: Record<CalibratedWallet, string> = { arq: 'DollarApp', wallbit: 'Wallbit' };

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
    myWallets,
    setHasWallet,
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

  const [showWallets, setShowWallets] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  // The wallet whose "Registrar operación real" form is open.
  const [calibForm, setCalibForm] = useState<CalibratedWallet | null>(null);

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

  // What the house pays for a dollar bill: for Efectivo USD, the one method where
  // the user sells dollars, and for the answer at the top, which is the same
  // amount. Without it both show "-", never the venta.
  const houseCompra = isRateInRange(pygHouseRates.rate.compra) ? pygHouseRates.rate.compra : null;

  // The shop's own ₲ per dollar. It never replaces the house's rate, except when
  // there is none at all (not even a saved one): then it is the only way to get
  // an amount, and the page says which rate it is using.
  const shopRateValue = parseShopRate(shopRate);
  const isShopRateOutOfRange = !!shopRate && shopRateValue === null;
  const isShopRateReference = !houseVenta && houseRatesTried && shopRateValue !== null;
  const referenceVenta = isShopRateReference ? shopRateValue : houseVenta;

  // The wallets with their own rate, which the user can calibrate with a real
  // purchase; the calibration follows the market (see estimateDollarAppRate).
  // Without one, DollarApp shows a reference value that never competes for
  // "cheapest", and Wallbit an estimate with its published fee.
  const walletEstimates = {
    arq: estimateDollarAppRate(calibrations.arq, houseVenta),
    wallbit: estimateWallbitRate(calibrations.wallbit, calibrations.wallbit ? houseVenta : referenceVenta),
  };
  const ownRate = (methodId: string) => {
    const wallet = CALIBRATED_WALLETS[methodId];
    return wallet ? walletEstimates[wallet] : null;
  };

  // From the wallet's card: opens its form in "Mis billeteras" and goes there.
  const openCalibration = (wallet: CalibratedWallet) => {
    flushSync(() => {
      setShowWallets(true);
      setCalibForm(wallet);
    });
    document.getElementById(`calib-${wallet}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const getUsdAmountForMethod = (methodId: string): number => {
    const pyg = pygToPay(methodId);
    const rate =
      methodId === 'efectivo-usd' ? houseCompra
        : methodId === SHOP_RATE_METHOD.id ? shopRateValue
          : ownRate(methodId)?.rate ?? referenceVenta;
    return calcReferenceUsdAmount(pyg, rate) ?? 0;
  };

  const hasAmount = pygAmountRaw > 0 && !!referenceVenta;

  // The answer at the top repeats two of the cards below: cash dollars, with their
  // value in pesos, and the Argentine bank card. Never another figure: two
  // different amounts for one price is what confused people (26/12/2026).
  const answerMethodId = isShopRateReference ? SHOP_RATE_METHOD.id : 'efectivo-usd';
  const answerUSD = getUsdAmountForMethod(answerMethodId) || null;
  const answerOficialARS = answerUSD && arsRates.oficial ? answerUSD * arsRates.oficial : null;
  const answerTarjetaARS = (arsRates.tarjeta && getUsdAmountForMethod('tarjeta-banco') * arsRates.tarjeta) || null;

  // Fixed order: Tarjeta banco, the wallets marked as the user's, cash dollars at
  // the house's compra and, once typed, at the shop's.
  const arsRatesForPayment = arsRates.oficial && arsRates.tarjeta
    ? { oficial: arsRates.oficial, tarjeta: arsRates.tarjeta }
    : null;
  // Missing = the first try ended without a rate (never while it is loading).
  const isPygRateMissing = !referenceVenta && houseRatesTried && !isShopRateOutOfRange;
  const isArsRateMissing = !!referenceVenta && !arsRatesForPayment && arsRatesTried;

  const tarjetaBancoMethod = PAYMENT_METHODS_AR.find((m) => m.id === 'tarjeta-banco')!;
  const efectivoUsdMethod = PAYMENT_METHODS_AR.find((m) => m.id === 'efectivo-usd')!;
  const myWalletMethods = WALLETS.filter((w) => myWallets.includes(w.id));
  const paymentCards = [
    tarjetaBancoMethod,
    ...myWalletMethods,
    // Without a house rate, only the shop's says what cash dollars are worth.
    ...(isShopRateReference ? [] : [efectivoUsdMethod]),
    ...(shopRateValue ? [SHOP_RATE_METHOD] : []),
  ];
  const cheapestIds = hasAmount && arsRatesForPayment
    ? getCheapestMethodIds(getUsdAmountForMethod, arsRatesForPayment, comparableMethods(paymentCards, ownRate))
    : [];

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

  const withoutIva = (methodId: string) => (hasAmount && isDiscounted(methodId) ? ' · sin IVA' : '');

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
        </div>

        <div className="pyg-auto-section">
          <div className="answer">
            <div className="result-box result-box--main">
              <div className="result-box-left">
                <span className="result-box-symbol">U$D</span>
                <span className="result-box-value">{formatCurrency(answerUSD)}</span>
              </div>
              {isShopRateReference ? (
                <span className="result-box-label">✏️ tasa del local{withoutIva(answerMethodId)}</span>
              ) : referenceVenta && !houseCompra ? (
                <span className="result-box-label">Falta la tasa de compra</span>
              ) : referenceVenta && pygIsLive ? (
                <span className="result-box-label">🟢 en vivo{withoutIva(answerMethodId)}</span>
              ) : referenceVenta ? (
                <span className="result-box-label result-box-label--stale">
                  {isHouseRatesLoading ? '⏳ actualizando' : '🟡 sin conexión'}
                  {pygRateDate && <> · <span className="rate-date">tasa del {pygRateDate}</span></>}{withoutIva(answerMethodId)}
                </span>
              ) : isHouseRatesLoading ? (
                <span className="result-box-label">⏳ cargando...</span>
              ) : (
                <span className="result-box-label">🔴 sin conexión</span>
              )}
            </div>

            <div className="result-box">
              <div className="result-box-left">
                <span className="result-box-symbol">≈ AR$</span>
                <span className="result-box-value">{formatCurrency(answerOficialARS)}</span>
              </div>
              <span className={`result-box-label ${arsStaleDate ? 'result-box-label--stale' : ''}`}>
                Dólar Oficial{withoutIva(answerMethodId)}{arsStaleDate && <> <span className="rate-date">🟡 del {arsStaleDate}</span></>}
              </span>
            </div>

            <div className="result-box">
              <div className="result-box-left">
                <span className="result-box-symbol">AR$</span>
                <span className="result-box-value">{formatCurrency(answerTarjetaARS)}</span>
              </div>
              <span className={`result-box-label ${arsStaleDate ? 'result-box-label--stale' : ''}`}>
                Con tarjeta{withoutIva('tarjeta-banco')}{arsStaleDate && <> <span className="rate-date">🟡 del {arsStaleDate}</span></>}
              </span>
            </div>
          </div>

          {isPygRateMissing && (
            <div className="rate-missing-hint">
              <p role="status">
                No se pudo obtener la tasa de cambio. Reintentá o escribí la tasa del local
                en “Más opciones”, más abajo.
              </p>
              {retryButton}
            </div>
          )}

          {isArsRateMissing && (
            <div className="ars-missing-hint">
              <p role="status">Falta la tasa de cambio a pesos: no se pudo obtener el dólar oficial o tarjeta.</p>
              {retryButton}
            </div>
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
              // Only cash dollars show U$D, the same amount as at the top. Wallbit and
              // the shop pay with dollars too, but another amount: they show pesos.
              const showsUSD = method.id === 'efectivo-usd';
              const calibWallet = CALIBRATED_WALLETS[method.id];
              const methodUsdAmount = getUsdAmountForMethod(method.id);
              const rawValue = showsUSD
                ? (methodUsdAmount || null)
                : arsRatesForPayment && methodUsdAmount
                  ? method.rateType === 'market'
                    ? methodUsdAmount * arsRatesForPayment.oficial
                    : calcPaymentMethod(method, methodUsdAmount, arsRatesForPayment)
                  : null;

              const feeLabel = method.id === 'wallbit' && calibrations.wallbit ? 'comisión incluida' : method.fee > 0 ? `+${method.fee}%` : '0% comisión';
              const networkFeeLabel = method.network ? `${method.network} · ${feeLabel}` : feeLabel;
              const rateLabel =
                method.id === SHOP_RATE_METHOD.id
                  ? `Tasa del local ₲${shopRate} · a dólar oficial`
                  : method.id === WALLET_METHODS.wallbit.id
                  ? `${walletRateLabel(walletEstimates.wallbit)} · a dólar oficial`
                  : method.id === 'efectivo-usd'
                    ? houseCompra ? `Compra ₲${houseCompra.toLocaleString('es-PY')}` : 'Falta la tasa de compra'
                    : method.id === 'arq-dolarapp'
                      ? walletRateLabel(walletEstimates.arq)
                      : method.rateType === 'tarjeta' ? 'Dólar Tarjeta +30%' :
                        method.fee > 0 ? `Tasa Mastercard +${method.fee}%` : 'Tasa interbancaria';

              const mainValueDisplay = showsUSD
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
                      <div className={`payment-card-value${showsUSD ? ' usd' : ''}`}>{mainValueDisplay}</div>
                      <div className="payment-card-label">
                        {rateLabel}{isTouristPrice && (isDiscounted(method.id) ? ' · sin IVA' : ' · sin descuento')}
                      </div>
                    </div>
                    <span className="conv-card-chevron">{expansions[method.id] ? '▲' : '▼'}</span>
                  </button>
                  {calibWallet && (!walletEstimates[calibWallet].competes || ignoredCalibrations[calibWallet]) && (
                    <button
                      type="button"
                      className="pyg-auto-custom-toggle dollarapp-hint-button"
                      onClick={() => openCalibration(calibWallet)}
                    >
                      {ignoredCalibrations[calibWallet]
                        ? '⚠️ Tu calibración está fuera de rango y no se usa. Registrá otra operación'
                        : `📊 ${calibrateHint(CALIBRATED_NAMES[calibWallet])}`}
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

        <div className="wallets-section">
          <button
            type="button"
            className="wallets-toggle"
            aria-expanded={showWallets}
            onClick={() => setShowWallets(!showWallets)}
          >
            <span>
              <span className="wallets-toggle-title">⚙️ Mis billeteras</span>
              <span className="tourist-switch-detail">
                {myWalletMethods.length > 0
                  ? myWalletMethods.map((w) => w.name).join(', ')
                  : 'Marcá las que tenés para compararlas'}
              </span>
            </span>
            <span className="conv-card-chevron" aria-hidden="true">{showWallets ? '▲' : '▼'}</span>
          </button>
          {showWallets && (
            <fieldset className="check-list my-wallets">
              <legend>Las tengo</legend>
              {WALLETS.map((wallet) => {
                const calibWallet = CALIBRATED_WALLETS[wallet.id];
                const isMine = myWallets.includes(wallet.id);
                return (
                  <div key={wallet.id}>
                    <label className="check-row">
                      <input type="checkbox" checked={isMine} onChange={(e) => setHasWallet(wallet.id, e.target.checked)} />
                      <span>{wallet.name}</span>
                    </label>
                    {isMine && calibWallet && (
                      <WalletCalibration
                        id={`calib-${calibWallet}`}
                        name={CALIBRATED_NAMES[calibWallet]}
                        estimate={walletEstimates[calibWallet]}
                        isCalibrated={calibrations[calibWallet] !== null}
                        isIgnored={ignoredCalibrations[calibWallet]}
                        isFormOpen={calibForm === calibWallet}
                        setIsFormOpen={(isOpen) => setCalibForm(isOpen ? calibWallet : null)}
                        onCalibrate={(pygPaid, usdDebited) => calibrateWallet(calibWallet, pygPaid, usdDebited, houseVenta)}
                        onDelete={() => deleteCalibration(calibWallet)}
                      />
                    )}
                  </div>
                );
              })}
            </fieldset>
          )}
        </div>

        <div className="wallets-section">
          <button
            type="button"
            className="wallets-toggle"
            aria-expanded={showMoreOptions}
            aria-controls="more-options"
            onClick={() => setShowMoreOptions(!showMoreOptions)}
          >
            <span>
              <span className="wallets-toggle-title">Más opciones</span>
              <span className="tourist-switch-detail">Tasa del local, descuento turista y cotizaciones</span>
            </span>
            <span className="conv-card-chevron" aria-hidden="true">{showMoreOptions ? '▲' : '▼'}</span>
          </button>
          <div id="more-options" className="more-options" hidden={!showMoreOptions}>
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
              <fieldset className="check-list tourist-methods">
                <legend>¿Con qué formas de pago te lo hacen?</legend>
                {paymentCards.map((method) => (
                  <label key={method.id} className="check-row">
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

            <div className="ars-section">
              <div className="ars-header">
                <span className="ars-title">Tasas USD → ARS</span>
                <span className={`ars-status ${isArsLoading ? 'loading' : isError ? 'error' : arsStaleDate ? 'stale' : ''}`}>
                  {!isArsLoading && arsStaleDate
                    ? <>🟡 sin conexión · <span className="rate-date">tasa del {arsStaleDate}</span></>
                    : arsStatus}
                </span>
              </div>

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
        </div>
      </div>

      <div className="footer">Tasas ARS: DolarApi.com</div>
    </div>
  );
}
