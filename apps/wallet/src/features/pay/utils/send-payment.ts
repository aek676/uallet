import {
  type Address,
  assertIsSendableTransaction,
  type BlockhashLifetimeConstraint,
  getSignatureFromTransaction,
  type SendableTransaction,
  type Signature,
  type TransactionSigner,
} from "@solana/kit";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { PAYMENT_TOKEN } from "@repo/payments/config";
import { toChargeQuery, type TransferRequest } from "@repo/payments/solana-pay";
import type { PaymentTransaction } from "@repo/payments/transfer";

import type {
  NotPayableProblem,
  PaymentLink,
} from "#/features/pay/utils/payable-charge";
import {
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

/** Why the API refused to build the payment, when it says so. */
function problemOf(error: {
  status: number;
  value: unknown;
}): NotPayableProblem | undefined {
  if (error.status === 404) return "not-found";
  if (error.status !== 409) return undefined;
  const parsed = CHARGE_NOT_PAYABLE.safeParse(error.value);
  return parsed.success ? parsed.data.status : undefined;
}

/**
 * Asks the API for the transaction that pays `link` from `account`: the
 * `POST` of the charge's Solana Pay transaction request, made to our own API
 * whatever the link's host (it's always ours: `createPaymentLinkSchema`). A
 * short link posts only its reference: the API builds from the stored charge.
 */
export async function requestPaymentTransaction(
  api: ApiClient,
  link: PaymentLink,
  account: Address,
): Promise<PaymentTransactionResponse> {
  const { data, error } =
    link.kind === "charge-link"
      ? await api.pay({ reference: link.reference }).post({ account })
      : await api.pay.post(
          { account },
          { query: toChargeQuery(link.request, PAYMENT_TOKEN.decimals) },
        );
  if (error) {
    const problem = problemOf(error);
    throw new PaymentRequestError(error.status, {
      cause: error.value,
      ...(problem === undefined ? {} : { problem }),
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
  /** The latest blockhash, from the wallet's own RPC. */
  getLatestBlockhash: () => Promise<BlockhashLifetimeConstraint>;
  /** Sends the signed transaction and resolves once it's `confirmed`. */
  sendAndConfirm: (
    transaction: SendableTransaction & PaymentTransaction,
  ) => Promise<void>;
}

/**
 * Pays `request`: gets the transaction from the API and, at the same time,
 * the latest blockhash; checks it's this payment, signs it with the wallet's
 * blockhash and sends it, waiting for `confirmed`.
 *
 * Only sending throws `PaymentSendError`, with the signature: from then on
 * the payment may have landed. Anything thrown before means nothing was
 * sent.
 */
export async function sendPayment({
  request,
  signer,
  requestTransaction,
  getLatestBlockhash,
  sendAndConfirm,
}: SendPaymentInput): Promise<Signature> {
  const [response, lifetime] = await Promise.all([
    requestTransaction(request),
    getLatestBlockhash(),
  ]);
  const transaction = await checkPaymentTransaction(response, {
    request,
    payer: signer.address,
    lifetime,
  });
  const signed = await signPaymentTransaction(signer, transaction);
  assertIsSendableTransaction(signed);

  const signature = getSignatureFromTransaction(signed);
  try {
    await sendAndConfirm(signed);
  } catch (cause) {
    throw new PaymentSendError(signature, { cause });
  }
  return signature;
}
