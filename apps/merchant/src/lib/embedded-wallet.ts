import { createWeb3AuthWallet } from "@repo/embedded-wallet/web3auth";
import { SOLANA_NETWORK } from "@repo/payments/config";

import { ENV } from "#/config/env";
import { getLocale } from "#/paraglide/runtime.js";

const embeddedWallet = createWeb3AuthWallet({
  clientId: ENV.web3AuthClientId,
  chain: SOLANA_NETWORK.chain,
  rpcUrl: ENV.solanaRpcUrl,
  wsUrl: ENV.solanaWsUrl,
  language: getLocale(),
});

export const EmbeddedWalletProvider = embeddedWallet.Provider;
