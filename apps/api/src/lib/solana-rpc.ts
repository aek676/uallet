import { setTimeout as sleep } from "node:timers/promises";

import {
  type Address,
  assertIsSendableTransaction,
  type BlockhashLifetimeConstraint,
  createSolanaRpc,
  fetchEncodedAccount,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  getSolanaErrorFromTransactionError,
  isSolanaError,
  type Lamports,
  type MaybeEncodedAccount,
  type Signature,
  SOLANA_ERROR__JSON_RPC__INVALID_PARAMS,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_TRANSACTION_SIGNATURE_VERIFICATION_FAILURE,
  SOLANA_ERROR__TRANSACTION_ERROR__ALREADY_PROCESSED,
  type Transaction,
} from "@solana/kit";

import type { PaymentTransaction } from "@repo/payments/validate-payment";

const RPC_TIMEOUT_MS = 5_000;

export type GetLatestBlockhash = () => Promise<BlockhashLifetimeConstraint>;

export function createLatestBlockhashSource(
  rpcUrl: string,
): GetLatestBlockhash {
  const rpc = createSolanaRpc(rpcUrl);
  return async () => {
    const { value } = await rpc
      .getLatestBlockhash({ commitment: "confirmed" })
      .send({ abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
    return value;
  };
}

export type FetchAccount = (address: Address) => Promise<MaybeEncodedAccount>;

export function createAccountSource(rpcUrl: string): FetchAccount {
  const rpc = createSolanaRpc(rpcUrl);
  return (address) =>
    fetchEncodedAccount(rpc, address, {
      commitment: "confirmed",
      abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
}

export type GetBalance = (address: Address) => Promise<Lamports>;

export function createBalanceSource(rpcUrl: string): GetBalance {
  const rpc = createSolanaRpc(rpcUrl);
  return async (address) => {
    const { value } = await rpc
      .getBalance(address, { commitment: "confirmed" })
      .send({ abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
    return value;
  };
}

/**
 * A transaction's JSON at `finalized`, with its block's time (Kit's
 * `UnixTimestamp` is a `bigint`), or `null` while the RPC doesn't have it.
 */
export type GetFinalizedTransaction = (
  signature: Signature,
) => Promise<(PaymentTransaction & { blockTime: bigint | null }) | null>;

export function createFinalizedTransactionSource(
  rpcUrl: string,
): GetFinalizedTransaction {
  const rpc = createSolanaRpc(rpcUrl);
  return async (signature) =>
    rpc
      .getTransaction(signature, {
        commitment: "finalized",
        encoding: "json",
        // Payments are v0 today; read v1 too, since an RPC errors on newer
        // transactions without this.
        maxSupportedTransactionVersion: 1,
      })
      .send({ abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
}

export type GetSlot = () => Promise<bigint>;

export function createSlotSource(rpcUrl: string): GetSlot {
  const rpc = createSolanaRpc(rpcUrl);
  return () =>
    rpc
      .getSlot({ commitment: "confirmed" })
      .send({ abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
}

/**
 * What's safe to log of an RPC failure: a `SolanaError`'s code, or else the
 * error's name. Never its message or context, which carry addresses and
 * simulation logs.
 */
export function rpcErrorCode(error: unknown): string | number | undefined {
  // oxlint-disable-next-line no-underscore-dangle -- Kit's name for the code
  if (isSolanaError(error)) return error.context.__code;
  return error instanceof Error ? error.name : undefined;
}

/**
 * - `rejected`: the RPC refused to send it, so nothing landed or was paid.
 * - `failed`: it landed with an error.
 * - `not_confirmed`: unknown, it may still land.
 */
export type SendResult =
  | { ok: true }
  | {
      ok: false;
      error: "rejected" | "failed" | "not_confirmed";
      code?: string | number;
    };

/** Throws only if `transaction` lacks a signature or is too large. */
export type SendAndConfirm = (transaction: Transaction) => Promise<SendResult>;

function sendFailure(
  error: "rejected" | "failed" | "not_confirmed",
  code: string | number | undefined,
): SendResult {
  return code === undefined ? { ok: false, error } : { ok: false, error, code };
}

/** Whether a failed send means the RPC never forwarded the transaction. */
function isRefusal(error: unknown): boolean {
  if (
    isSolanaError(
      error,
      SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
    )
  ) {
    // Already processed means an earlier copy landed: poll for its outcome.
    return !isSolanaError(
      error.cause,
      SOLANA_ERROR__TRANSACTION_ERROR__ALREADY_PROCESSED,
    );
  }
  return (
    isSolanaError(
      error,
      SOLANA_ERROR__JSON_RPC__SERVER_ERROR_TRANSACTION_SIGNATURE_VERIFICATION_FAILURE,
    ) || isSolanaError(error, SOLANA_ERROR__JSON_RPC__INVALID_PARAMS)
  );
}

export type TransactionSenderOptions = {
  /** How long to wait for `confirmed`; the last RPC call may run past it. */
  timeoutMs?: number;
  pollMs?: number;
  resendMs?: number;
};

/**
 * Sends a signed transaction and waits until it's `confirmed`. It never gives
 * back the signature or the RPC's error: both lead to the accounts involved.
 */
export function createTransactionSender(
  rpcUrl: string,
  {
    timeoutMs = 20_000,
    pollMs = 500,
    resendMs = 2_000,
  }: TransactionSenderOptions = {},
): SendAndConfirm {
  const rpc = createSolanaRpc(rpcUrl);
  return async (transaction) => {
    assertIsSendableTransaction(transaction);
    const signature = getSignatureFromTransaction(transaction);
    const wire = getBase64EncodedWireTransaction(transaction);
    const send = (skipPreflight: boolean) =>
      rpc
        .sendTransaction(wire, {
          encoding: "base64",
          // We resend below: with its own retries on, the node drops ours.
          maxRetries: 0n,
          preflightCommitment: "confirmed",
          skipPreflight,
        })
        .send({ abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS) });

    const deadline = Date.now() + timeoutMs;
    let preflighted = false;
    let sendErrorCode: string | number | undefined;
    try {
      await send(false);
      preflighted = true;
    } catch (error) {
      if (isRefusal(error)) {
        // A preflight failure's cause says why it was refused.
        const cause = isSolanaError(error) ? error.cause : undefined;
        return sendFailure(
          "rejected",
          rpcErrorCode(cause) ?? rpcErrorCode(error),
        );
      }
      // The RPC may have received it anyway.
      sendErrorCode = rpcErrorCode(error);
    }

    let resendAt = Date.now() + resendMs;
    for (;;) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- polling is sequential
        const { value } = await rpc
          .getSignatureStatuses([signature])
          .send({ abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS) });
        const status = value[0];
        if (
          status?.confirmationStatus === "confirmed" ||
          status?.confirmationStatus === "finalized"
        ) {
          return status.err === null
            ? { ok: true }
            : sendFailure(
                "failed",
                rpcErrorCode(getSolanaErrorFromTransactionError(status.err)),
              );
        }
      } catch {
        // A failed poll says nothing about the transaction: try again.
      }
      if (Date.now() >= deadline) {
        return sendFailure("not_confirmed", sendErrorCode);
      }
      if (Date.now() >= resendAt) {
        // The same bytes can't run twice. Without a first send that passed
        // preflight, ask for it again: a transaction that fails costs its fee.
        // oxlint-disable-next-line no-await-in-loop -- polling is sequential
        await send(preflighted).catch(() => undefined);
        resendAt = Date.now() + resendMs;
      }
      // oxlint-disable-next-line no-await-in-loop -- polling is sequential
      await sleep(pollMs);
    }
  };
}
