import type { Address } from "@solana/kit";

import { PAYMENT_TOKEN } from "@repo/payments/config";
import type { Merchant } from "@repo/payments/merchant-registry";
import type {
  TransferRequest,
  TransferRequestProblem,
} from "@repo/payments/solana-pay";

import { m } from "#/paraglide/messages.js";

/**
 * A link the wallet can pay: a long transaction request, with the charge in
 * its query, or a stored charge's short link, which only names its reference.
 */
export type PaymentLink =
  | { kind: "transaction-request"; request: TransferRequest }
  | { kind: "charge-link"; reference: Address };

/**
 * The charge as the wallet shows and pays it. It has no `label`: the only name
 * shown is the one verified in the merchant registry.
 */
export type ChargeRequest = Omit<TransferRequest, "label">;

/** A charge the wallet can pay, and the merchant verified on-chain. */
export interface PayableCharge {
  request: ChargeRequest;
  merchant: Merchant;
  link: PaymentLink;
}

/**
 * Why the wallet can't pay a charge: the link or the charge itself, the API's
 * copy of it, or its merchant.
 */
export type ChargeProblem =
  | TransferRequestProblem
  | "not-found"
  | "paid"
  | "cancelled"
  | "expired"
  | "invalid"
  | "merchant-not-registered";

/**
 * Why a charge couldn't be loaded yet: the API or the registry didn't answer,
 * so trying again may work.
 */
export type ChargeLoadFailure = "api-unavailable" | "registry-unavailable";

/** Why the API refused to build the payment of a charge. */
export type NotPayableProblem = "paid" | "cancelled" | "expired" | "not-found";

const CHARGE_MESSAGES: Record<ChargeProblem | ChargeLoadFailure, () => string> =
  {
    "wrong-token": () =>
      m.wallet_link_wrong_token({ token: PAYMENT_TOKEN.symbol }),
    "no-reference": m.wallet_link_no_reference,
    "self-payment": m.wallet_link_self,
    "not-found": m.wallet_charge_not_found,
    paid: m.wallet_confirm_already_paid,
    cancelled: m.wallet_charge_cancelled,
    expired: m.wallet_charge_expired,
    invalid: m.wallet_charge_invalid,
    "merchant-not-registered": m.wallet_merchant_not_registered,
    "api-unavailable": m.wallet_charge_load_error_api,
    "registry-unavailable": m.wallet_merchant_check_failed,
  };

/** What the student reads when a charge can't be paid, or its load failed. */
export function chargeProblemMessage(
  problem: ChargeProblem | ChargeLoadFailure,
): string {
  return CHARGE_MESSAGES[problem]();
}
