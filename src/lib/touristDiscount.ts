import { SHOP_RATE_METHOD } from './calculator';

/**
 * Which payment methods a shop gives the tourist discount (no IVA) with.
 *
 * Paraguay's rule (Decreto 2063/2024, Régimen de Turismo de Compras) exempts the
 * sale to a non-resident foreigner and says nothing about how it is paid, so it
 * is each shop's call. Default: every method except dollars at the shop's own
 * rate, the one case where a shop is known to refuse it (Adidas, 12/2026). The
 * user can change each one, and the choice is remembered.
 */
export const TOURIST_METHODS_KEY = 'tourist_methods_v1';

/** Only what the user changed: method id → gets the discount. */
export type TouristChoices = Record<string, boolean>;

export const hasTouristDiscount = (methodId: string, choices: TouristChoices): boolean =>
  choices[methodId] ?? methodId !== SHOP_RATE_METHOD.id;

export const readTouristChoices = (): TouristChoices => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(TOURIST_METHODS_KEY) ?? '{}');
    if (typeof saved !== 'object' || saved === null) return {};
    return Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === 'boolean'));
  } catch {
    return {};
  }
};

export const saveTouristChoices = (choices: TouristChoices): void =>
  localStorage.setItem(TOURIST_METHODS_KEY, JSON.stringify(choices));
