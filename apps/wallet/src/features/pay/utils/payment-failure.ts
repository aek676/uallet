import {
  isSolanaError,
  SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM,
  SOLANA_ERROR__INSTRUCTION_ERROR__INVALID_ACCOUNT_DATA,
  type Signature,
} from "@solana/kit";

import {
  chargeProblemMessage,
  type NotPayableProblem,
} from "#/features/pay/utils/payable-charge";
import { m } from "#/paraglide/messages.js";

/**
 * - `no-funds`, `failed`: the money didn't move, trying again is safe.
 * - `busy`, `rate-limited`: the API refused to sponsor it for now (its
 *   RPC or fee payer is unavailable, or too many payments): nothing was
 *   signed, trying again later is safe.
 * - `not-payable`: the charge itself can't be paid (paid, cancelled, expired,
 *   gone, or its merchant left the registry after it loaded): trying again
 *   won't help.
 * - `unknown`: the transaction was signed and may have been sent, but we don't
 *   know how it ended. Trying again could pay twice.
 */
export type PaymentFailure =
  | { kind: "no-funds" }
  | { kind: "failed" }
  | { kind: "busy" }
  | { kind: "rate-limited" }
  | { kind: "not-payable"; problem: NotPayableProblem }
  | { kind: "unknown"; signature: Signature };

/** Why the API refused to build the payment, when its answer says it. */
export type PaymentRefusal = Extract<
  PaymentFailure,
  { kind: "not-payable" | "busy" | "rate-limited" }
>;

/** The API didn't give us the transaction: nothing was signed. */
export class PaymentRequestError extends Error {
  readonly status: number;
  readonly refusal: PaymentRefusal | undefined;

  constructor(
    status: number,
    options: { cause?: unknown; refusal?: PaymentRefusal } = {},
  ) {
    super(`The API couldn't build the payment (${status})`, {
      cause: options.cause,
    });
    this.name = "PaymentRequestError";
    this.status = status;
    this.refusal = options.refusal;
  }
}

/**
 * Sending a signed payment failed: the cause says whether the network
 * rejected it or we just don't know how it ended.
 */
export class PaymentSendError extends Error {
  readonly signature: Signature;
  /** Past it, a transaction that hasn't landed never will. */
  readonly lastValidBlockHeight: bigint | undefined;

  constructor(
    signature: Signature,
    options: { cause: unknown; lastValidBlockHeight?: bigint },
  ) {
    super("Couldn't send the payment", { cause: options.cause });
    this.name = "PaymentSendError";
    this.signature = signature;
    this.lastValidBlockHeight = options.lastValidBlockHeight;
  }
}

/** `InsufficientFunds` in the Token programs; also a System program error. */
const INSUFFICIENT_FUNDS_CODE = 1;

function causesOf(error: unknown): unknown[] {
  const chain: unknown[] = [];
  for (let current = error; current instanceof Error; current = current.cause) {
    chain.push(current);
  }
  return chain;
}

/**
 * The network ran the transaction and rejected it, in the preflight
 * simulation or on-chain, as opposed to errors that say nothing about its
 * fate (a dropped connection, a timeout...). Kit groups these codes in
 * ranges: see `@solana/errors`.
 */
function isRejectedByNetwork(error: unknown): boolean {
  if (!isSolanaError(error)) return false;
  const { __code: code }: { __code: number } = error.context;
  return (
    (code >= 4_615_000 && code < 4_616_000) ||
    (code >= 7_050_000 && code < 7_051_000)
  );
}

/**
 * Classifies what paying threw. Anything but a `PaymentSendError` happened
 * before sending (the API, checking its transaction, signing), so the money
 * didn't move.
 */
export function classifyPaymentFailure(error: unknown): PaymentFailure {
  if (error instanceof PaymentRequestError && error.refusal !== undefined) {
    return error.refusal;
  }
  if (!(error instanceof PaymentSendError)) return { kind: "failed" };

  const chain = causesOf(error.cause);
  for (const cause of chain) {
    // `ACCOUNT_NOT_FOUND`, `INSUFFICIENT_FUNDS_FOR_FEE` and `..._FOR_RENT` fall
    // through to `failed`: the university's fee payer is out of SOL (the
    // student pays no fee and creates no account), not the student's problem.
    // No token account yet: the student never received the token.
    if (
      isSolanaError(
        cause,
        SOLANA_ERROR__INSTRUCTION_ERROR__INVALID_ACCOUNT_DATA,
      )
    ) {
      return { kind: "no-funds" };
    }
    if (
      isSolanaError(cause, SOLANA_ERROR__INSTRUCTION_ERROR__CUSTOM) &&
      cause.context.code === INSUFFICIENT_FUNDS_CODE
    ) {
      // The transfer is the only instruction, so this is the student's
      // balance.
      return { kind: "no-funds" };
    }
  }

  // Includes `BLOCK_HEIGHT_EXCEEDED`: conservative on purpose, students
  // check their balance before paying again.
  return chain.some(isRejectedByNetwork)
    ? { kind: "failed" }
    : { kind: "unknown", signature: error.signature };
}

const FAILURE_MESSAGES: Record<
  Exclude<PaymentFailure["kind"], "not-payable">,
  () => string
> = {
  "no-funds": m.wallet_payment_failure_no_funds,
  failed: m.wallet_payment_failure_failed,
  busy: m.wallet_payment_failure_busy,
  "rate-limited": m.wallet_payment_failure_rate_limited,
  unknown: m.wallet_payment_failure_unknown,
};

export function paymentFailureMessage(failure: PaymentFailure): string {
  return failure.kind === "not-payable"
    ? chargeProblemMessage(failure.problem)
    : FAILURE_MESSAGES[failure.kind]();
}
