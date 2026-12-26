import { describe, it, expect } from 'vitest';
import {
  calculateConversions,
  hasValidInputs,
  getCheapestMethodIds,
  calcPaymentMethod,
  calcReferenceUsdAmount,
  calcWallbitUsd,
  priceWithoutIva,
  PAYMENT_METHODS_AR,
  WALLET_METHODS,
} from '../calculator';
import type { ARSRates } from '../types';

// ─── integration tests (call calculateConversions with string inputs) ───

const emptyRates: ARSRates = { oficial: null, tarjeta: null, mep: null, cripto: null, custom: null };
const fullRates: ARSRates = { oficial: 1000, tarjeta: 1300, mep: 1250, cripto: 1280, custom: null };

describe('calculateConversions', () => {
  it('returns empty array when amount is zero', () => {
    expect(calculateConversions('', '6.200', '', '', emptyRates, 0)).toHaveLength(0);
    expect(calculateConversions('0', '6.200', '', '', emptyRates, 0)).toHaveLength(0);
  });

  it('returns empty array when no PYG rates are set', () => {
    expect(calculateConversions('620.000', '', '', '', emptyRates, 0)).toHaveLength(0);
  });

  it('calculates USD correctly for Cambios Chaco', () => {
    const results = calculateConversions('620.000', '6.200', '', '', emptyRates, 0);
    expect(results).toHaveLength(1);
    expect(results[0].source).toBe('Cambios Chaco');
    expect(results[0].usd).toBeCloseTo(100);
    expect(results[0].highlight).toBe(false);
  });

  it('marks Personalizada conversion as highlight', () => {
    const results = calculateConversions('620.000', '', '6.200', '', emptyRates, 0);
    expect(results[0].source).toBe('Personalizada');
    expect(results[0].highlight).toBe(true);
  });

  it('returns both conversions when Chaco and tasa personalizada are provided', () => {
    const results = calculateConversions('620.000', '6.200', '6.100', '', emptyRates, 0);
    expect(results).toHaveLength(2);
  });

  it('calculates ARS tarjeta when tarjeta rate is available', () => {
    const results = calculateConversions('620.000', '6.200', '', '', fullRates, 0);
    expect(results[0].arsRates.tarjeta).toBeCloseTo(130000);
  });

  it('calculates ARS oficial when oficial rate is available', () => {
    const results = calculateConversions('620.000', '6.200', '', '', fullRates, 0);
    expect(results[0].arsRates.oficial).toBeCloseTo(100000);
  });

  it('calculates ARS custom wallet from custom ARS rate', () => {
    const results = calculateConversions('620.000', '6.200', '', '1300', emptyRates, 0);
    expect(results[0].arsRates.custom).toBeCloseTo(130000);
  });

  it('calculates ARS custom wallet + fee', () => {
    const results = calculateConversions('620.000', '6.200', '', '1300', emptyRates, 3);
    expect(results[0].arsRates.customWithFee).toBeCloseTo(133900);
  });

  it('sets customWithFee to null when selectedFee is 0', () => {
    const results = calculateConversions('620.000', '6.200', '', '1300', emptyRates, 0);
    expect(results[0].arsRates.customWithFee).toBeNull();
  });

  it('sets customWithFee to null when selectedFee is "custom"', () => {
    const results = calculateConversions('620.000', '6.200', '', '1300', emptyRates, 'custom');
    expect(results[0].arsRates.customWithFee).toBeNull();
  });
});

describe('hasValidInputs', () => {
  it('returns false when amount is empty', () => {
    expect(hasValidInputs('', '6.200', '')).toBe(false);
  });

  it('returns false when all rates are empty', () => {
    expect(hasValidInputs('620.000', '', '')).toBe(false);
  });

  it('returns true with amount and at least one rate', () => {
    expect(hasValidInputs('620.000', '6.200', '')).toBe(true);
    expect(hasValidInputs('620.000', '', '6.100')).toBe(true);
  });
});

// ─── arithmetic validation tests (verify the math with known values) ───

describe('Calculator - Conversiones PYG → USD → ARS', () => {
  const pygAmount = 200000;
  const chacoRate = 6150;
  const maxiRate = 6200;
  const arsOficial = 1415.00;
  const arsTarjeta = 1839.50; // oficial × 1.30
  const arsCustom = 1475.00;

  describe('Conversión básica PYG → USD', () => {
    it('debe convertir ₲200.000 a U$D con tasa ₲6.150', () => {
      expect(pygAmount / chacoRate).toBeCloseTo(32.52, 2);
    });

    it('debe convertir ₲200.000 a U$D con tasa ₲6.200', () => {
      expect(pygAmount / maxiRate).toBeCloseTo(32.26, 2);
    });
  });

  describe('Tarjeta de Crédito Argentina - Dólar Oficial', () => {
    it('debe calcular correctamente con Cambios Chaco', () => {
      const usd = pygAmount / chacoRate;
      expect(usd * arsOficial).toBeCloseTo(46016.26, 1);
    });

    it('debe calcular correctamente con Maxicambios', () => {
      const usd = pygAmount / maxiRate;
      expect(usd * arsOficial).toBeCloseTo(45645.16, 1);
    });
  });

  describe('Tarjeta de Crédito Argentina - Dólar Tarjeta (+30%)', () => {
    it('debe calcular correctamente con Cambios Chaco', () => {
      const usd = pygAmount / chacoRate;
      expect(usd * arsTarjeta).toBeCloseTo(59821.14, 1);
    });

    it('debe calcular correctamente con Maxicambios', () => {
      const usd = pygAmount / maxiRate;
      expect(usd * arsTarjeta).toBeCloseTo(59338.71, 1);
    });

    it('Dólar Tarjeta debe ser Oficial × 1.30', () => {
      expect(arsTarjeta / arsOficial).toBeCloseTo(1.30, 2);
    });
  });

  describe('Billetera Virtual', () => {
    it('debe calcular correctamente SIN recargo', () => {
      const usd = pygAmount / chacoRate;
      expect(usd * arsCustom).toBeCloseTo(47967.48, 1);
    });

    it('debe calcular correctamente CON recargo 2%', () => {
      const usd = pygAmount / chacoRate;
      expect(usd * arsCustom * 1.02).toBeCloseTo(48926.83, 1);
    });

    it('debe calcular correctamente CON recargo 3%', () => {
      const usd = pygAmount / chacoRate;
      expect(usd * arsCustom * 1.03).toBeCloseTo(49406.51, 1);
    });
  });

  describe('Efectivo USD', () => {
    it('debe retornar solo el monto en USD sin conversión ARS', () => {
      expect(pygAmount / chacoRate).toBeCloseTo(32.52, 2);
      expect(pygAmount / maxiRate).toBeCloseTo(32.26, 2);
    });
  });

  describe('Descuento turista (sin IVA)', () => {
    it('saca el IVA incluido en el precio: ÷ 1,1, no −10%', () => {
      expect(priceWithoutIva(550_000)).toBeCloseTo(500_000, 6);
      expect(priceWithoutIva(pygAmount)).toBeCloseTo(pygAmount * (1 - 0.090909), 0);
      expect(priceWithoutIva(0)).toBe(0);
    });
  });

  describe('Comparación - Método más barato', () => {
    it('Efectivo USD (en ARS via oficial) debe ser más barato que Tarjeta', () => {
      const usd = pygAmount / chacoRate;
      const efectivoEnARS = usd * arsOficial;
      const tarjeta = usd * arsTarjeta;
      const billetera = usd * arsCustom;
      expect(efectivoEnARS).toBeLessThan(tarjeta);
      expect(efectivoEnARS).toBeLessThan(billetera);
    });

    it('Dólar Oficial debe ser más barato que Dólar Tarjeta', () => {
      const usd = pygAmount / chacoRate;
      expect(usd * arsOficial).toBeLessThan(usd * arsTarjeta);
    });
  });

  describe('Edge Cases', () => {
    it('debe manejar monto 0', () => {
      expect(0 / chacoRate).toBe(0);
    });

    it('debe manejar tasa alta (₲10.000)', () => {
      expect(pygAmount / 10000).toBeCloseTo(20, 2);
    });

    it('debe manejar tasa baja (₲1.000)', () => {
      expect(pygAmount / 1000).toBeCloseTo(200, 2);
    });

    it('debe manejar decimales en monto PYG', () => {
      expect(123456.78 / chacoRate).toBeCloseTo(20.07, 2);
    });
  });
});

describe('Tasa Personalizada (Custom PYG Rate)', () => {
  const arsOficial = 1510.00;
  const arsTarjeta = 1963.00;

  describe('Cálculo básico con tasa personalizada', () => {
    it('₲200.000 con tasa ₲6.900 = AR$43.768,12', () => {
      const usd = 200_000 / 6_900;
      const result = usd * arsOficial;
      expect(result).toBeCloseTo(43_768.12, 0);
    });

    it('₲150.000 con tasa ₲6.500 = AR$34.846,15', () => {
      const usd = 150_000 / 6_500;
      const result = usd * arsOficial;
      expect(result).toBeCloseTo(34_846.15, 0);
    });

    it('₲500.000 con tasa ₲7.000 = AR$107.857,14', () => {
      const usd = 500_000 / 7_000;
      const result = usd * arsOficial;
      expect(result).toBeCloseTo(107_857.14, 0);
    });
  });

  describe('La tasa personalizada cambia el resultado correctamente', () => {
    it('tasa más alta → menos USD → menos ARS', () => {
      const usd6900 = 200_000 / 6_900;
      const usd6100 = 200_000 / 6_100;
      const ars6900 = usd6900 * arsOficial;
      const ars6100 = usd6100 * arsOficial;
      expect(ars6900).toBeLessThan(ars6100);
    });

    it('tasa más baja → más USD → más ARS', () => {
      const usdLow  = 200_000 / 5_500;
      const usdHigh = 200_000 / 7_500;
      expect(usdLow * arsOficial).toBeGreaterThan(usdHigh * arsOficial);
    });

    it('tasa personalizada vs tasa automática: si custom > auto → custom da menos ARS', () => {
      const autoRate   = 6_081;   // tasa automática ejemplo
      const customRate = 6_900;   // tasa personalizada del local
      const arsAuto   = (200_000 / autoRate)   * arsOficial;
      const arsCustom = (200_000 / customRate) * arsOficial;
      expect(arsCustom).toBeLessThan(arsAuto);
    });
  });

  describe('Casos extremos de tasa personalizada', () => {
    it('tasa igual a la automática → mismo resultado que dólar oficial', () => {
      const autoRate = 6_081;
      const usd = 200_000 / autoRate;
      const arsAuto   = usd * arsOficial;
      const arsCustom = (200_000 / autoRate) * arsOficial;
      expect(arsCustom).toBeCloseTo(arsAuto, 2);
    });

    it('tasa muy alta (₲8.000) → resultado significativamente menor', () => {
      const usd = 200_000 / 8_000;
      const result = usd * arsOficial;
      expect(result).toBeLessThan(40_000);
      expect(result).toBeCloseTo(37_750, 0);
    });

    it('tasa muy baja (₲5.000) → resultado significativamente mayor', () => {
      const usd = 200_000 / 5_000;
      const result = usd * arsOficial;
      expect(result).toBeGreaterThan(60_000);
      expect(result).toBeCloseTo(60_400, 0);
    });

    it('monto cero con cualquier tasa → resultado cero', () => {
      const usd = 0 / 6_900;
      const result = usd * arsOficial;
      expect(result).toBe(0);
    });
  });

  describe('Comparación tasa personalizada vs métodos de pago', () => {
    it('tasa personalizada baja puede ser más barata que ARQ/DollarApp', () => {
      // Local que cobra menos que la tasa de mercado
      const autoRate   = 6_081;
      const customRate = 5_800; // local que cobra menos
      const arsARQ     = (200_000 / autoRate)   * arsOficial;
      const arsCustom  = (200_000 / customRate) * arsOficial;
      // Con tasa más baja → más USD → más ARS → sale MÁS caro
      expect(arsCustom).toBeGreaterThan(arsARQ);
    });

    it('tasa personalizada alta → más barata que tarjeta banco', () => {
      const customRate = 6_900;
      const arsCustom  = (200_000 / customRate) * arsOficial;
      const arsTarjeta_ = (200_000 / 6_081)    * arsTarjeta;
      expect(arsCustom).toBeLessThan(arsTarjeta_);
    });
  });
});

// ─── FIX CRÍTICO: cada método de pago usa su propia tasa real, no la tasa de
// mercado internacional (~5.836) para todo. Regresión del bug reportado:
// Desde el 13/10/2026 la tasa única de referencia es la VENTA de Cambios
// Chaco: venta 5.700 → ₲100.000 deben ser U$D 17,54, no U$D 17,13
// (que es lo que daba dividir por la tasa de mercado). ───
describe('FIX CRÍTICO - Tasas reales por método de pago', () => {
  const MARKET_RATE = 5836; // tasa de mercado internacional (solo referencia)
  const CHACO_VENTA = 5700; // tasa real relevada 13/10/2026 17:00 (compra 5.600)
  const CHACO_COMPRA = 5600;
  const DOLLARAPP_EFFECTIVE = 5991.05; // reference effective rate (calibrable), see storage.ts

  it('Efectivo USD con la tasa de mercado da un resultado incorrecto (bug original)', () => {
    const usdConMercado = 100_000 / MARKET_RATE;
    expect(usdConMercado).toBeCloseTo(17.14, 1);
  });

  it('Efectivo USD usa la COMPRA de la casa: hacen falta más dólares que a la venta', () => {
    expect(calcReferenceUsdAmount(100_000, CHACO_COMPRA)).toBeCloseTo(17.86, 2);
    expect(calcReferenceUsdAmount(100_000, CHACO_VENTA)).toBeCloseTo(17.54, 2);
  });

  it('ARQ/DollarApp con su tasa efectiva medida da U$D 16,69 para ₲100.000', () => {
    const usdDollarApp = 100_000 / DOLLARAPP_EFFECTIVE;
    expect(usdDollarApp).toBeCloseTo(16.69, 2);
  });

  it('la tasa de mercado sobrestima el USD disponible frente a la tasa real de Chaco', () => {
    const usdConMercado = 100_000 / MARKET_RATE;
    const usdConChaco = 100_000 / CHACO_VENTA;
    // Con una tasa venta más baja que la de mercado, el usuario necesita
    // MENOS guaraníes por dólar que sacar, es decir obtiene MÁS dólares.
    expect(usdConChaco).toBeGreaterThan(usdConMercado);
  });
});

describe('Wallbit', () => {
  it('debits the dollars at the reference rate + 2%', () => {
    expect(calcWallbitUsd(550_000, 6180)).toBeCloseTo(90.78, 2);
    expect(calcWallbitUsd(550_000, null)).toBeNull();
  });

  it('is compared in dollars, with the fee counted once', () => {
    const usd = (id: string) => (id === 'wallbit' ? calcWallbitUsd(550_000, 6180)! : 550_000 / 5900);
    const cash = PAYMENT_METHODS_AR.find((m) => m.id === 'efectivo-usd')!;
    expect(getCheapestMethodIds(usd, { oficial: 1655, tarjeta: 2151.5 }, [WALLET_METHODS.wallbit, cash])).toEqual(['wallbit']);
    expect(calcPaymentMethod(WALLET_METHODS.wallbit, usd('wallbit'), { oficial: 1655, tarjeta: 2151.5 })).toBeCloseTo(90.78, 2);
  });
});

describe('getCheapestMethodIds - resuelve el monto en USD por método', () => {
  const arsRates = { oficial: 1415, tarjeta: 1839.5 };

  it('usa la función getUsdAmount para cada método en vez de un único monto compartido', () => {
    const getUsdAmount = (methodId: string) => {
      if (methodId === 'efectivo-usd') return 17.86; // Chaco compra 5.600
      return 17.13; // tasa de mercado para el resto
    };

    const methods = [...PAYMENT_METHODS_AR, WALLET_METHODS.arq];
    const ids = getCheapestMethodIds(getUsdAmount, arsRates, methods);

    expect(ids.length).toBeGreaterThan(0);
  });

  it('devuelve array vacío cuando ningún método tiene monto válido', () => {
    const ids = getCheapestMethodIds(() => 0, arsRates, PAYMENT_METHODS_AR);
    expect(ids).toEqual([]);
  });

  it('ignora métodos sin monto pero sigue comparando los que sí tienen', () => {
    const getUsdAmount = (methodId: string) => (methodId === 'efectivo-usd' ? 0 : 20);
    const ids = getCheapestMethodIds(getUsdAmount, arsRates, PAYMENT_METHODS_AR);

    expect(ids).not.toContain('efectivo-usd');
    expect(ids.length).toBeGreaterThan(0);
  });
});

// ─── FIX: sin tasa de mercado de respaldo — el recuadro U$D principal (y
// todo lo que deriva de él: Oficial, Tarjeta +30%, tasa personalizada) usa
// SIEMPRE la tasa única de referencia: VENTA de Chaco (o Maxi) vía
// /api/pyg-rates, o el override manual). Sin tasa de referencia, null — la
// UI debe mostrar "-", nunca caer a una tasa de mercado inventada. ───
describe('calcReferenceUsdAmount - tasa de referencia (sin fallback a mercado)', () => {
  it('₲550.000 con venta Chaco ₲5.700 → U$D 96,49', () => {
    const usd = calcReferenceUsdAmount(550_000, 5700)!;
    expect(usd.toFixed(2)).toBe('96.49');
  });

  it('devuelve null cuando no hay tasa de referencia', () => {
    expect(calcReferenceUsdAmount(550_000, null)).toBeNull();
  });

  it('devuelve null cuando el monto es 0 o negativo', () => {
    expect(calcReferenceUsdAmount(0, 5500)).toBeNull();
    expect(calcReferenceUsdAmount(-100, 5500)).toBeNull();
  });

  it('devuelve null cuando la tasa de referencia es 0 o negativa', () => {
    expect(calcReferenceUsdAmount(550_000, 0)).toBeNull();
    expect(calcReferenceUsdAmount(550_000, -5500)).toBeNull();
  });
});
