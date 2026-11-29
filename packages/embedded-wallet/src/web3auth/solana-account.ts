import { type Address, isAddress, type TransactionSigner } from "@solana/kit";
import { createTransactionSignerFromWalletAccount } from "@solana/wallet-account-signer";
import {
  StandardConnect,
  type StandardConnectFeature,
  StandardEvents,
  type StandardEventsFeature,
} from "@wallet-standard/features";
import { getOrCreateUiWalletAccountForStandardWalletAccount } from "@wallet-standard/ui-registry";
import type { Connection } from "@web3auth/no-modal";

/**
 * How long to wait for the Solana account once Web3Auth is connected.
 * Normally it takes a couple of seconds.
 */
export const CONNECT_TIMEOUT_MS = 15_000;

/** Web3Auth's Solana wallet, a Wallet Standard wallet. */
export type SolanaWallet = NonNullable<Connection["solanaWallet"]>;
type SolanaWalletAccount = SolanaWallet["accounts"][number];

export type SolanaAccountState =
  | { status: "connecting" }
  | { status: "connected"; address: Address; signer: TransactionSigner }
  | { status: "error"; error: unknown };

export type CreateSigner = (
  wallet: SolanaWallet,
  account: SolanaWalletAccount,
) => TransactionSigner;

function hasConnect(
  wallet: SolanaWallet,
): wallet is SolanaWallet & { features: StandardConnectFeature } {
  return StandardConnect in wallet.features;
}

function hasEvents(
  wallet: SolanaWallet,
): wallet is SolanaWallet & { features: StandardEventsFeature } {
  return StandardEvents in wallet.features;
}

function firstAddress(
  accounts: readonly SolanaWalletAccount[],
): Address | undefined {
  const address = accounts[0]?.address;
  return address !== undefined && isAddress(address) ? address : undefined;
}

/**
 * Sign only, not sign-and-send: Web3Auth would send through its own RPC. We
 * send through ours, which also lets another account pay the fee later.
 */
export function walletSigner(chain: `solana:${string}`): CreateSigner {
  return (wallet, account) =>
    createTransactionSignerFromWalletAccount(
      getOrCreateUiWalletAccountForStandardWalletAccount(wallet, account),
      chain,
    );
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const timer = new Promise<never>((_, reject) => {
    timeout = setTimeout(
      () => reject(new Error(`Timed out after ${ms} ms`)),
      ms,
    );
  });
  return Promise.race([promise, timer]).finally(() => clearTimeout(timeout));
}

export type WatchSolanaAccountOptions = {
  createSigner: CreateSigner;
  timeoutMs?: number;
};

/**
 * Watches the Solana account of a connected Web3Auth session, read from its
 * Wallet Standard wallet (`connection.solanaWallet`), and reports it to
 * `onChange`. Returns the function that stops watching.
 *
 * The wallet loads its accounts lazily: `standard:connect` (silent, the user
 * is already logged in) loads them, and `standard:events` reports changes.
 * Loading can fail or hang (RPC down, DNS error...), hence the timeout:
 * otherwise the screen would show skeletons forever. Without a wallet, it
 * reports an error once the timeout passes.
 *
 * It reports nothing while connecting, and nothing when an event repeats the
 * same address: the signer keeps its reference while the address does.
 */
export function watchSolanaAccount(
  wallet: SolanaWallet | null,
  onChange: (state: SolanaAccountState) => void,
  { createSigner, timeoutMs = CONNECT_TIMEOUT_MS }: WatchSolanaAccountOptions,
): () => void {
  if (!wallet) {
    const timeout = setTimeout(() => {
      onChange({ status: "error", error: new Error("No Solana wallet") });
    }, timeoutMs);
    return () => clearTimeout(timeout);
  }

  let stale = false;
  let current: Address | undefined;

  function report(state: SolanaAccountState) {
    if (stale) return;
    current = state.status === "connected" ? state.address : undefined;
    onChange(state);
  }

  function update(accounts: readonly SolanaWalletAccount[]) {
    if (stale || !wallet) return;
    const address = firstAddress(accounts);
    const account = accounts[0];
    if (!address || !account) {
      report({ status: "error", error: new Error("No Solana account") });
      return;
    }
    if (address === current) return;
    try {
      report({
        status: "connected",
        address,
        signer: createSigner(wallet, account),
      });
    } catch (error) {
      report({ status: "error", error });
    }
  }

  const unsubscribe = hasEvents(wallet)
    ? wallet.features[StandardEvents].on("change", ({ accounts }) => {
        if (accounts) update(accounts);
      })
    : undefined;

  if (firstAddress(wallet.accounts)) {
    update(wallet.accounts);
  } else if (hasConnect(wallet)) {
    withTimeout(
      wallet.features[StandardConnect].connect({ silent: true }),
      timeoutMs,
    ).then(
      ({ accounts }) => update(accounts),
      (error: unknown) => report({ status: "error", error }),
    );
  } else {
    report({
      status: "error",
      error: new Error("The Solana wallet can't connect"),
    });
  }

  return () => {
    stale = true;
    unsubscribe?.();
  };
}
