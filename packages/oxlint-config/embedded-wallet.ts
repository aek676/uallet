import { defineConfig, type OxlintConfig } from "oxlint";

import { NO_PARENT_IMPORTS, restrict } from "./lib/boundaries.ts";
import {
  noWalletProviderSdks,
  WALLET_PROVIDER_SDKS,
} from "./lib/wallet-providers.ts";
import reactConfig from "./react.ts";

const MESSAGE =
  "A wallet provider's SDK is imported only inside its adapter folder (src/<provider>/), so the rest of the package and the apps stay provider-neutral.";

const config: OxlintConfig = defineConfig({
  extends: [reactConfig],
  overrides: [
    {
      files: ["src/**"],
      rules: restrict([NO_PARENT_IMPORTS, ...noWalletProviderSdks(MESSAGE)]),
    },
    ...Object.keys(WALLET_PROVIDER_SDKS).map((folder) => ({
      files: [`src/${folder}/**`],
      rules: restrict([
        NO_PARENT_IMPORTS,
        ...noWalletProviderSdks(MESSAGE, folder),
      ]),
    })),
  ],
});

export default config;
