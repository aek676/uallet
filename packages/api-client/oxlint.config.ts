import { defineConfig } from "oxlint";

import apiClientConfig from "@repo/oxlint-config/api-client";

export default defineConfig({
  extends: [apiClientConfig],
  ignorePatterns: ["**/dist/**", "**/node_modules/**"],
});
