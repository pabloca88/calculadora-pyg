import { MERCADO_PAGO_METHOD, WALLET_METHODS } from './calculator';
import { loadCalculatorData } from './storage';
import type { CalibratedWallet, PaymentMethod } from './types';

/**
 * The wallets the user can mark as their own ("las tengo"), in the order their
 * cards appear. Only the marked ones are shown and compared; a new user starts
 * with none. A new wallet only needs a line here.
 */
export const WALLETS: PaymentMethod[] = [
  MERCADO_PAGO_METHOD,
  WALLET_METHODS.arq,
  WALLET_METHODS.payoneer,
  WALLET_METHODS.wallbit,
];

/** Payment method id → the wallet whose rate the user can calibrate. */
export const CALIBRATED_WALLETS: Record<string, CalibratedWallet | undefined> = {
  'arq-dolarapp': 'arq',
  wallbit: 'wallbit',
};

export const MY_WALLETS_KEY = 'my_wallets_v1';

/** What the one-wallet selector (until 26/12/2026) saved → payment method id. */
const OLD_SELECTOR: Record<string, string | undefined> = {
  arq: 'arq-dolarapp',
  payoneer: 'payoneer',
  wallbit: 'wallbit',
};

/**
 * First open of this version: the wallet the old selector showed starts marked.
 * Saved at once, because the calculator's own save no longer keeps that choice.
 */
const carryOverOldWallet = (): string[] => {
  const id = OLD_SELECTOR[loadCalculatorData()?.selectedWallet ?? ''];
  const ids = id ? [id] : [];
  saveMyWallets(ids);
  return ids;
};

/** Ids of the marked wallets; anything unknown or malformed is dropped. */
export const readMyWallets = (): string[] => {
  try {
    const text = localStorage.getItem(MY_WALLETS_KEY);
    if (text === null) return carryOverOldWallet();
    const saved: unknown = JSON.parse(text);
    return Array.isArray(saved) ? WALLETS.map((w) => w.id).filter((id) => saved.includes(id)) : [];
  } catch {
    return [];
  }
};

export const saveMyWallets = (ids: string[]): void =>
  localStorage.setItem(MY_WALLETS_KEY, JSON.stringify(ids));
