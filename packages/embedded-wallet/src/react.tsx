import { createContext, type ReactNode, use } from "react";

import type { EmbeddedWallet } from "#/types";

const EmbeddedWalletContext = createContext<EmbeddedWallet | null>(null);

/**
 * Exposes an adapter's `EmbeddedWallet` to `useEmbeddedWallet()`. Only
 * adapters render it, inside their `Provider`. Memoize `value`: every
 * consumer renders again when it changes.
 */
export function EmbeddedWalletContextProvider({
  value,
  children,
}: {
  value: EmbeddedWallet;
  children: ReactNode;
}) {
  return (
    <EmbeddedWalletContext value={value}>{children}</EmbeddedWalletContext>
  );
}

/** The embedded wallet, inside the `Provider` of the app's adapter. */
export function useEmbeddedWallet(): EmbeddedWallet {
  const wallet = use(EmbeddedWalletContext);
  if (!wallet) {
    throw new Error(
      "useEmbeddedWallet must be used inside an embedded wallet's Provider",
    );
  }
  return wallet;
}
