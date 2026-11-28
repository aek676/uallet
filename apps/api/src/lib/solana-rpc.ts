import {
  type Address,
  type BlockhashLifetimeConstraint,
  createSolanaRpc,
  fetchEncodedAccount,
  type MaybeEncodedAccount,
} from "@solana/kit";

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

/** An account at `confirmed`, or `{ exists: false }`. Rejects if the RPC fails. */
export type FetchAccount = (address: Address) => Promise<MaybeEncodedAccount>;

export function createAccountSource(rpcUrl: string): FetchAccount {
  const rpc = createSolanaRpc(rpcUrl);
  return (address) =>
    fetchEncodedAccount(rpc, address, {
      commitment: "confirmed",
      abortSignal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
}
