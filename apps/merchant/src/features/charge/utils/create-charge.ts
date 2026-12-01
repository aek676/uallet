import type { Address } from "@solana/kit";

import { PAYMENT_TOKEN, type Token } from "@repo/payments/config";
import type { Merchant } from "@repo/payments/merchant-registry";
import { createReference } from "@repo/payments/reference";
import {
  encodeTransactionRequest,
  type TransferRequest,
} from "@repo/payments/solana-pay";

import { ENV } from "#/config/env";

export interface Charge {
  request: TransferRequest;
  reference: Address;
  url: string;
}

export interface CreateChargeInput {
  merchant: Merchant;
  amount: bigint;
  concept?: string;
  token?: Pick<Token, "mint" | "decimals">;
  /**
   * Rebuilds an existing charge, e.g. after a reload. Defaults to a fresh
   * one: only pass a reference that came from `createCharge`.
   */
  reference?: Address;
  /** The API's payment endpoint, `VITE_PAYMENT_REQUEST_URL` by default. */
  endpoint?: string;
}

/**
 * A charge: its `reference` and the Solana Pay link the student scans, a
 * transaction request to the API with the charge in its query. By default
 * every call creates a new reference, so two charges of the same amount
 * can't be confused.
 */
export function createCharge({
  merchant,
  amount,
  concept,
  token = PAYMENT_TOKEN,
  reference = createReference(),
  endpoint = ENV.paymentRequestUrl,
}: CreateChargeInput): Charge {
  const message = concept?.trim();

  const request: TransferRequest = {
    recipient: merchant.address,
    amount,
    splToken: token.mint,
    reference: [reference],
    label: merchant.name,
    ...(message ? { message } : {}),
  };

  return {
    request,
    reference,
    url: encodeTransactionRequest(endpoint, request, token.decimals),
  };
}
