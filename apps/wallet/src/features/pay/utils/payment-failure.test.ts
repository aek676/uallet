import {
  getSolanaErrorFromJsonRpcError,
  getSolanaErrorFromTransactionError,
  SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED,
  signature,
  SolanaError,
} from "@solana/kit";
import { describe, expect, it } from "vitest";

import { PAYMENT_TRANSFER_INDEX } from "@repo/payments/transfer";

import {
  classifyPaymentFailure,
  PaymentRequestError,
  PaymentSendError,
  paymentFailureMessage,
} from "#/features/pay/utils/payment-failure";
import { UnexpectedPaymentTransactionError } from "#/features/pay/utils/payment-transaction";

const SIGNATURE = signature(
  "2eQV3QW28jCTtWUjK8Fvc41Nq2k3i3iR9MXja1fBynPhmLy6qt1LBGAyfgeGtMy1zDEEeXZb2e1T3tswtE648C6v",
);

type TransactionError = Parameters<
  typeof getSolanaErrorFromTransactionError
>[0];

/** What `sendTransaction` throws when the preflight simulation fails. */
function preflightFailure(err: TransactionError): SolanaError {
  return getSolanaErrorFromJsonRpcError({
    code: -32002,
    message: "Transaction simulation failed",
    data: {
      accounts: null,
      err,
      logs: [],
      returnData: null,
      unitsConsumed: 0,
    },
  });
}

function sent(cause: unknown): PaymentSendError {
  return new PaymentSendError(SIGNATURE, { cause });
}

const insufficientFunds = (index: number): TransactionError => ({
  InstructionError: [index, { Custom: 1 }],
});

describe("classifyPaymentFailure", () => {
  it("detects paying more than the balance", () => {
    expect(
      classifyPaymentFailure(
        sent(preflightFailure(insufficientFunds(PAYMENT_TRANSFER_INDEX))),
      ),
    ).toEqual({ kind: "no-funds" });
  });

  it("detects a student without token account", () => {
    expect(
      classifyPaymentFailure(
        sent(
          preflightFailure({
            InstructionError: [PAYMENT_TRANSFER_INDEX, "InvalidAccountData"],
          }),
        ),
      ),
    ).toEqual({ kind: "no-funds" });
  });

  it.each([
    "AccountNotFound",
    "InsufficientFundsForFee",
    "InsufficientFundsForRent",
  ] as const)("says failed when the fee payer has no SOL (%s)", (err) => {
    const error =
      err === "InsufficientFundsForRent"
        ? { InsufficientFundsForRent: { account_index: 0 } }
        : err;
    expect(classifyPaymentFailure(sent(preflightFailure(error)))).toEqual({
      kind: "failed",
    });
  });

  it("detects insufficient funds whatever the instruction index", () => {
    expect(
      classifyPaymentFailure(sent(preflightFailure(insufficientFunds(1)))),
    ).toEqual({ kind: "no-funds" });
  });

  it("says failed when the network rejected the transaction", () => {
    expect(
      classifyPaymentFailure(
        sent(
          preflightFailure({
            InstructionError: [PAYMENT_TRANSFER_INDEX, { Custom: 6000 }],
          }),
        ),
      ),
    ).toEqual({ kind: "failed" });
  });

  it("says failed when it landed and failed", () => {
    expect(
      classifyPaymentFailure(
        sent(getSolanaErrorFromTransactionError("ProgramAccountNotFound")),
      ),
    ).toEqual({ kind: "failed" });
  });

  it("says unknown when a sent transaction loses the connection", () => {
    expect(classifyPaymentFailure(sent(new Error("fetch failed")))).toEqual({
      kind: "unknown",
      signature: SIGNATURE,
    });
  });

  it("says unknown when we stop waiting for a sent transaction", () => {
    expect(
      classifyPaymentFailure(
        sent(
          new SolanaError(SOLANA_ERROR__BLOCK_HEIGHT_EXCEEDED, {
            currentBlockHeight: 2n,
            lastValidBlockHeight: 1n,
          }),
        ),
      ),
    ).toEqual({ kind: "unknown", signature: SIGNATURE });
  });

  it.each([
    ["the API refused", new PaymentRequestError(500)],
    [
      "the API's transaction wasn't the payment",
      new UnexpectedPaymentTransactionError("not this payment"),
    ],
    ["signing failed", new Error("User rejected")],
    ["something that isn't an error", "boom"],
  ])("says failed when nothing was sent: %s", (_, error) => {
    expect(classifyPaymentFailure(error)).toEqual({ kind: "failed" });
  });

  it.each([
    { kind: "not-payable", problem: "expired" },
    { kind: "busy" },
    { kind: "rate-limited" },
  ] as const)("gives the API's reason when it says why: %o", (refusal) => {
    expect(
      classifyPaymentFailure(new PaymentRequestError(409, { refusal })),
    ).toEqual(refusal);
  });

  it("says failed when the blockhash expired before sending", () => {
    expect(
      classifyPaymentFailure(sent(preflightFailure("BlockhashNotFound"))),
    ).toEqual({ kind: "failed" });
  });
});

describe("paymentFailureMessage", () => {
  it("gives the charge's own reason", () => {
    expect(
      paymentFailureMessage({ kind: "not-payable", problem: "expired" }),
    ).toBe("This charge has expired. Ask the merchant for a new one.");
  });
});
