import { defineConfig, type OxlintConfig } from "oxlint";

import baseConfig from "./base.ts";
import { NO_PARENT_IMPORTS, type Pattern, restrict } from "./lib/boundaries.ts";

const API_TYPES_ONLY: Pattern = {
  regex: "^(api|elysia)(/|$)",
  allowTypeImports: true,
  message:
    'The API is server code: import only its types (`import type { App } from "api/app"`).',
};

const NO_API_IMPORTS: Pattern = {
  regex: "^(api|elysia|@elysiajs/[^/]+)(/|$)",
  message:
    "Only src/client.ts imports the API's types and Eden: build on createApiClient.",
};

/**
 * `@repo/api-client`: the one place that imports the API (`api/app`, types
 * only) and Eden, in `src/client.ts`. No `Bun` global: it runs in browsers.
 */
const config: OxlintConfig = defineConfig({
  extends: [baseConfig],
  rules: {
    "no-restricted-globals": [
      "error",
      { name: "Bun", message: "This runs in a browser: there is no Bun." },
    ],
  },
  overrides: [
    {
      files: ["src/**"],
      rules: restrict([NO_PARENT_IMPORTS, NO_API_IMPORTS]),
    },
    {
      files: ["src/client.ts"],
      rules: restrict([NO_PARENT_IMPORTS, API_TYPES_ONLY]),
    },
  ],
});

export default config;
