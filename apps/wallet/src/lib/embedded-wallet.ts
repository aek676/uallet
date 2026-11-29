import { createWeb3AuthWallet } from "@repo/embedded-wallet/web3auth";
import { SOLANA_NETWORK } from "@repo/payments/config";

import { ENV } from "#/config/env";
import { getLocale } from "#/paraglide/runtime.js";

/**
 * The embedded wallet provider: the one place that chooses it and passes it
 * its config. Imported statically, so the SDK downloads with the main chunk:
 * every screen waits for it, and loading it later only made them wait longer.
 */
const embeddedWallet = createWeb3AuthWallet({
  clientId: ENV.web3AuthClientId,
  chain: SOLANA_NETWORK.chain,
  rpcUrl: ENV.solanaRpcUrl,
  wsUrl: ENV.solanaWsUrl,
  // Web3Auth's own screens (the email code) in the app's language, not the
  // browser's.
  language: getLocale(),
});

/** Mounts the embedded wallet for `useEmbeddedWallet()`. */
export const EmbeddedWalletProvider = embeddedWallet.Provider;
