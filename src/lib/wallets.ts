import { MERCADO_PAGO_METHOD, WALLET_METHODS } from './calculator';
import type { CalibratedWallet, PaymentMethod } from './types';

/**
 * The wallets the user can mark as their own ("las tengo"), in the order their
 * cards appear. Only the marked ones are shown and compared; none is marked until
 * the user does it. A new wallet only needs a line here.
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

/** Ids of the marked wallets; anything unknown or malformed is dropped. */
export const readMyWallets = (): string[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(MY_WALLETS_KEY) ?? '[]');
    return Array.isArray(saved) ? WALLETS.map((w) => w.id).filter((id) => saved.includes(id)) : [];
  } catch {
    return [];
  }
};

export const saveMyWallets = (ids: string[]): void =>
  localStorage.setItem(MY_WALLETS_KEY, JSON.stringify(ids));
