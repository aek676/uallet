import {
  type Address,
  type BlockhashLifetimeConstraint,
  createSolanaRpc,
  fetchEncodedAccount,
  type Lamports,
  type MaybeEncodedAccount,
  type Signature,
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
