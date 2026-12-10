import {
  CHAIN_NAMESPACES,
  CONFIRMATION_STRATEGY,
  type CustomChainConfig,
  type IWeb3AuthCoreOptions,
  WEB3AUTH_NETWORK,
} from "@web3auth/no-modal";
import type { Web3AuthContextConfig } from "@web3auth/no-modal/react";

/** A language Web3Auth's own screens come in (`"en"`, `"es"`...). */
export type Web3AuthLanguage = NonNullable<
  NonNullable<IWeb3AuthCoreOptions["uiConfig"]>["defaultLanguage"]
>;

/**
 * The Solana chains the adapter can log in to, by their Wallet Standard
 * name, with what Web3Auth needs to know about each. Web3Auth identifies
 * Solana devnet as chain `0x67`.
 */
const SOLANA_CHAINS = {
  "solana:devnet": {
    chainId: "0x67",
    displayName: "Solana Devnet",
    blockExplorerUrl: "https://explorer.solana.com/?cluster=devnet",
    isTestnet: true,
  },
} as const satisfies Record<
  string,
  Pick<
    CustomChainConfig,
    "chainId" | "displayName" | "blockExplorerUrl" | "isTestnet"
  >
>;

export type Web3AuthChain = keyof typeof SOLANA_CHAINS;

export type Web3AuthWalletConfig = {
  /** The project's client ID, from the MetaMask Embedded Wallets dashboard. */
  clientId: string;
  /** The chain to log in to, as Wallet Standard names it. */
  chain: Web3AuthChain;
  /** The app's Solana RPC and WebSocket: Web3Auth uses them, not its own. */
  rpcUrl: string;
  wsUrl: string;
  /** Language of Web3Auth's own screens (the email code), e.g. `"es"`. */
  language: Web3AuthLanguage;
};

/**
 * The chain, declared here instead of in the dashboard so the RPC comes from
 * the app's env.
 */
export function toChainConfig({
  chain,
  rpcUrl,
  wsUrl,
}: Pick<
  Web3AuthWalletConfig,
  "chain" | "rpcUrl" | "wsUrl"
>): CustomChainConfig {
  return {
    ...SOLANA_CHAINS[chain],
    chainNamespace: CHAIN_NAMESPACES.SOLANA,
    rpcTarget: rpcUrl,
    wsTarget: wsUrl,
    ticker: "SOL",
    tickerName: "Solana",
    logo: "",
    decimals: 9,
  };
}

/**
 * MetaMask Embedded Wallets (formerly Web3Auth). The "no modal" SDK: the
 * login UI is the app's own form.
 */
export function toWeb3AuthConfig(
  config: Web3AuthWalletConfig,
): Web3AuthContextConfig {
  const chain = toChainConfig(config);
  return {
    web3AuthOptions: {
      clientId: config.clientId,
      // Sapphire Mainnet doesn't allow localhost origins.
      web3AuthNetwork: WEB3AUTH_NETWORK.SAPPHIRE_DEVNET,
      chains: [chain],
      defaultChainId: chain.chainId,
      // Social / email login only: don't look for browser extension wallets.
      multiInjectedProviderDiscovery: false,
      disableAnalytics: true,
      uiConfig: { defaultLanguage: config.language },
      walletServicesConfig: {
        confirmationStrategy: CONFIRMATION_STRATEGY.AUTO_APPROVE,
        enableKeyExport: false,
        loginMode: "plugin",
      },
    },
  };
}
