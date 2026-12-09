import {
  type Address,
  assertIsSendableTransaction,
  getSignatureFromTransaction,
  type SendableTransaction,
  type Signature,
  type TransactionSigner,
} from "@solana/kit";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import type { TransferRequest } from "@repo/payments/solana-pay";
import type { PaymentTransaction } from "@repo/payments/transfer";

import type { PaymentLink } from "#/features/pay/utils/payable-charge";
import {
  type PaymentRefusal,
  PaymentRequestError,
  PaymentSendError,
} from "#/features/pay/utils/payment-failure";
import {
  checkPaymentTransaction,
  type PaymentTransactionResponse,
  signPaymentTransaction,
} from "#/features/pay/utils/payment-transaction";

const CHARGE_NOT_PAYABLE = z.object({
  error: z.literal("charge_not_payable"),
  status: z.enum(["paid", "cancelled", "expired"]),
});

const MERCHANT_NOT_REGISTERED = z.object({
  error: z.literal("merchant_not_registered"),
});

function refusalOf(error: {
  status: number;
  value: unknown;
}): PaymentRefusal | undefined {
  switch (error.status) {
    case 404:
      return { kind: "not-payable", problem: "not-found" };
    case 409: {
      if (MERCHANT_NOT_REGISTERED.safeParse(error.value).success) {
        return { kind: "not-payable", problem: "merchant-not-registered" };
      }
      const parsed = CHARGE_NOT_PAYABLE.safeParse(error.value);
      return parsed.success
        ? { kind: "not-payable", problem: parsed.data.status }
        : undefined;
    }
    case 429:
      return { kind: "rate-limited" };
    case 503:
      return { kind: "busy" };
    default:
      return undefined;
  }
}

/**
 * Asks the API for the transaction that pays `link` from `account`: the
 * `POST` of the charge's Solana Pay transaction request, made to our own API
 * whatever the link's host (it's always ours: `createPaymentLinkSchema`). The
 * link posts only its reference: the API builds from the stored charge.
 */
export async function requestPaymentTransaction(
  api: ApiClient,
  link: PaymentLink,
  account: Address,
): Promise<PaymentTransactionResponse> {
  const { data, error } = await api
    .pay({ reference: link.reference })
    .post({ account });
  if (error) {
    const refusal = refusalOf(error);
    throw new PaymentRequestError(error.status, {
      cause: error.value,
      ...(refusal === undefined ? {} : { refusal }),
    });
  }
  return data;
}

export interface SendPaymentInput {
  request: TransferRequest;
  signer: TransactionSigner;
  requestTransaction: (
    request: TransferRequest,
  ) => Promise<PaymentTransactionResponse>;
  /**
   * Sends the signed transaction and resolves once it's `confirmed`; gives up
   * when `abortSignal` aborts.
   */
  sendAndConfirm: (
    transaction: SendableTransaction & PaymentTransaction,
    abortSignal: AbortSignal,
  ) => Promise<void>;
}

/**
 * How long to wait for `confirmed` before saying we don't know. Kit gives up
 * at the API's `lastValidBlockHeight` (~60 s of blocks), which the fee payer's
 * signature doesn't cover: this bounds the wait whatever height the API sent.
 */
export const CONFIRMATION_TIMEOUT_MS = 120_000;

/**
 * Pays `request`: gets the transaction from the API, signed by its fee payer;
 * checks it's this payment, adds the student's signature (keeping the API's
 * blockhash) and sends it, waiting for `confirmed`.
 *
 * Only sending throws `PaymentSendError`, with the signature: from then on
 * the payment may have landed, also when we stop waiting after
 * `CONFIRMATION_TIMEOUT_MS`. Anything thrown before means nothing was sent.
 */
export async function sendPayment({
  request,
  signer,
  requestTransaction,
  sendAndConfirm,
}: SendPaymentInput): Promise<Signature> {
  const response = await requestTransaction(request);
  const transaction = await checkPaymentTransaction(response, {
    request,
    authority: signer.address,
  });
  const signed = await signPaymentTransaction(signer, transaction);
  assertIsSendableTransaction(signed);

  const signature = getSignatureFromTransaction(signed);
  const deadline = new AbortController();
  const timer = setTimeout(() => {
    deadline.abort(new Error("Stopped waiting for the payment's confirmation"));
  }, CONFIRMATION_TIMEOUT_MS);
  try {
    await sendAndConfirm(signed, deadline.signal);
  } catch (cause) {
    throw new PaymentSendError(signature, {
      cause,
      lastValidBlockHeight: signed.lifetimeConstraint.lastValidBlockHeight,
    });
  } finally {
    clearTimeout(timer);
  }
  return signature;
}
