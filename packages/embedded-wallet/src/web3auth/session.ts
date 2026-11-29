import type { IdTokenSource, WalletSession, WalletUser } from "#/types";
import type { SolanaAccountState } from "#/web3auth/solana-account";

export type Web3AuthState = {
  /** `useWeb3Auth()`'s. */
  initError: unknown;
  isInitialized: boolean;
  isConnected: boolean;
  /** `undefined` while not connected: nothing is watched then. */
  account: SolanaAccountState | undefined;
  user: WalletUser;
  /** `null` until the provider has created the SDK, on mount. */
  identity: IdTokenSource | null;
};

/**
 * Web3Auth's two steps as one session: the SDK starts and logs in, then the
 * Solana account loads (`watchSolanaAccount`).
 */
export function toWalletSession({
  initError,
  isInitialized,
  isConnected,
  account,
  user,
  identity,
}: Web3AuthState): WalletSession {
  if (initError) return { status: "error", error: initError };
  if (!isInitialized || !identity) return { status: "loading" };
  if (!isConnected) return { status: "logged-out" };

  if (!account || account.status === "connecting") return { status: "loading" };
  if (account.status === "error") {
    return { status: "error", error: account.error };
  }
  return {
    status: "logged-in",
    user,
    address: account.address,
    signer: account.signer,
    identity,
  };
}
