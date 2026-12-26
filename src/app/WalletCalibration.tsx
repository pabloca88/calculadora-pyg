import { useState } from 'react';
import { calibrateHint, walletRateLabel, type WalletRateEstimate } from '@/lib/calculator';
import { formatARSRate, formatNumber, parseARSRate, parseNumber } from '@/lib/format';

interface Props {
  id: string;
  /** Short name, as in "Tasa DollarApp". */
  name: string;
  estimate: WalletRateEstimate;
  isCalibrated: boolean;
  /** The saved calibration is out of range, so it isn't used. */
  isIgnored: boolean;
  isFormOpen: boolean;
  setIsFormOpen: (isOpen: boolean) => void;
  /** False when the rate is outside 4.000–10.000: nothing is saved. */
  onCalibrate: (pygPaid: number, usdDebited: number) => boolean;
  onDelete: () => void;
}

/** One wallet's own rate: what is used today, and a real purchase to correct it. */
export function WalletCalibration({
  id, name, estimate, isCalibrated, isIgnored, isFormOpen, setIsFormOpen, onCalibrate, onDelete,
}: Props) {
  const [gs, setGs] = useState('');
  const [usd, setUsd] = useState('');
  const [error, setError] = useState('');

  const handleSave = () => {
    const pygPaid = parseNumber(gs);
    const usdDebited = parseARSRate(usd);
    if (!pygPaid || !usdDebited) {
      setError('Completá los dos montos: guaraníes pagados y dólares debitados.');
      return;
    }
    if (!onCalibrate(pygPaid, usdDebited)) {
      const measured = (pygPaid / usdDebited).toLocaleString('es-PY', { maximumFractionDigits: 2 });
      setError(`Esa operación da ₲${measured} por dólar. Tiene que estar entre ₲4.000 y ₲10.000. Revisá los montos.`);
      return;
    }
    setError('');
    setGs('');
    setUsd('');
    setIsFormOpen(false);
  };

  // Confirmed because redoing it takes a real purchase.
  const handleDelete = () => {
    if (window.confirm(`¿Borrar la calibración de ${name}?`)) onDelete();
  };

  return (
    <div className="calib-section" id={id}>
      <div className="conv-expand-label">
        Tasa {name}: {estimate.rate > 0 ? walletRateLabel(estimate) : '-'}
      </div>
      {isIgnored ? (
        <p className="rate-missing-hint calib-message" role="status">
          Tu calibración guardada está fuera de rango (₲4.000 a ₲10.000 por dólar) y no se usa.
          Borrala o registrá otra operación.
        </p>
      ) : estimate.kind === 'published' ? (
        <div className="conv-expand-label dollarapp-hint">Registrá una compra real para usar tu tasa.</div>
      ) : !estimate.competes && (
        <div className="conv-expand-label dollarapp-hint">{calibrateHint(name)}</div>
      )}
      {(isCalibrated || isIgnored) && (
        <button type="button" className="pyg-auto-custom-toggle calib-delete" onClick={handleDelete}>
          Borrar calibración
        </button>
      )}
      <button type="button" className="pyg-auto-custom-toggle" onClick={() => setIsFormOpen(!isFormOpen)}>
        {isFormOpen ? 'Registrar operación real ▲' : '📊 Registrar operación real ▼'}
      </button>
      {isFormOpen && (
        <div className="pyg-auto-custom-input">
          <div className="input-wrapper">
            <span className="currency-symbol">₲</span>
            <input
              type="text"
              className="rate-input"
              placeholder="Monto pagado en Gs"
              inputMode="numeric"
              value={gs}
              onChange={(e) => {
                setGs(formatNumber(e.target.value));
                setError('');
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
              value={usd}
              // "16.69" and "16,69" both mean 16,69 USD (decimal keypads
              // show "." or "," depending on the phone's region); it is
              // normalized to "16,69" so parseARSRate can't misread the dot
              // as a thousands separator (parseDecimal turned it into 1669).
              onChange={(e) => {
                setUsd(formatARSRate(e.target.value));
                setError('');
              }}
            />
          </div>
          {error && <p className="rate-missing-hint calib-message" role="alert">{error}</p>}
          <button type="button" className="pyg-refresh-btn" onClick={handleSave}>
            Guardar tasa
          </button>
        </div>
      )}
    </div>
  );
}
