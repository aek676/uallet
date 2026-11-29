import { defineConfig } from "oxlint";

import embeddedWalletConfig from "@repo/oxlint-config/embedded-wallet";

export default defineConfig({
  extends: [embeddedWalletConfig],
  ignorePatterns: ["**/dist/**", "**/node_modules/**"],
});
