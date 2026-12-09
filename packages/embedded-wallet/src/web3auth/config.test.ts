import { CHAIN_NAMESPACES, WEB3AUTH_NETWORK } from "@web3auth/no-modal";
import { describe, expect, it } from "vitest";

import { toWeb3AuthConfig } from "#/web3auth/config";

describe("toWeb3AuthConfig", () => {
  const config = toWeb3AuthConfig({
    clientId: "client-id",
    chain: "solana:devnet",
    rpcUrl: "https://rpc.example.com",
    wsUrl: "wss://rpc.example.com",
    language: "es",
  });
  const options = config.web3AuthOptions;

  it("declares the chain with the app's RPC, as Web3Auth names it", () => {
    expect(options.chains).toStrictEqual([
      expect.objectContaining({
        chainNamespace: CHAIN_NAMESPACES.SOLANA,
        chainId: "0x67",
        rpcTarget: "https://rpc.example.com",
        wsTarget: "wss://rpc.example.com",
        isTestnet: true,
      }),
    ]);
    expect(options.defaultChainId).toBe("0x67");
  });

  it("uses the app's client ID, Sapphire Devnet and language", () => {
    expect(options.clientId).toBe("client-id");
    expect(options.web3AuthNetwork).toBe(WEB3AUTH_NETWORK.SAPPHIRE_DEVNET);
    expect(options.uiConfig?.defaultLanguage).toBe("es");
  });

  it("signs without Web3Auth's confirmation and doesn't export the key", () => {
    expect(options.walletServicesConfig).toMatchObject({
      confirmationStrategy: "auto-approve",
      enableKeyExport: false,
    });
  });

  it("doesn't look for extension wallets or send analytics", () => {
    expect(options.multiInjectedProviderDiscovery).toBe(false);
    expect(options.disableAnalytics).toBe(true);
  });
});
