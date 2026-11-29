import type { Pattern } from "./boundaries.ts";

/**
 * Each adapter folder of `@repo/embedded-wallet` (`src/<folder>`) and the
 * import prefix of its provider's SDK. Only that folder imports it. Add a
 * provider here when adding its adapter.
 */
export const WALLET_PROVIDER_SDKS: Record<string, string> = {
  web3auth: "@web3auth/",
};

export function noWalletProviderSdks(
  message: string,
  except?: string,
): Pattern[] {
  return Object.entries(WALLET_PROVIDER_SDKS)
    .filter(([folder]) => folder !== except)
    .map(([, prefix]) => ({
      regex: `^${RegExp.escape(prefix)}`,
      message,
    }));
}
