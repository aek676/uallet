import { defineConfig, type OxlintConfig } from "oxlint";

import {
  KEBAB_CASE_FOLDERS,
  NO_PARENT_IMPORTS,
  noSiblingImports,
  type Pattern,
  restrict,
  subfolders,
} from "./lib/boundaries.ts";

const SHARED_DIRS = [
  "assets",
  "components",
  "config",
  "hooks",
  "lib",
  "stores",
  "testing",
  "types",
  "utils",
];

const NO_APP_IMPORTS = {
  regex: "^#/app(/|$)",
  message: "Only src/app can import from src/app.",
};
const NO_FEATURE_IMPORTS = {
  regex: "^#/features(/|$)",
  message: "Shared code can't import features. Compose them in src/app.",
};
const NO_API_IMPORTS: Pattern = {
  regex: "^(api|elysia|@elysiajs/[^/]+)(/|$)",
  message:
    "Call the API through @repo/api-client: the API is server code, and only the package imports its types and Eden.",
};

const NO_BUN = {
  name: "Bun",
  message: "The app runs in a browser: there is no Bun.",
};

/**
 * bulletproof-react boundaries: shared code -> features -> app.
 *
 * - Shared folders can't import features or app.
 * - A feature can't import app or other features.
 * - No `../` imports anywhere, so relative paths can't bypass the rules.
 * - No imports of the `api` workspace, `elysia` or Eden: the API is server
 *   code, and the apps call it through `@repo/api-client`.
 * - No `Bun` global: Elysia's types bring Bun's into the type-checker, but
 *   the apps run in a browser.
 * - Folders in `src` are kebab-case, except `__tests__`.
 *
 * Pass the app config's `import.meta.url`; features are read from
 * `src/features`. Add the result to the app's `extends`: `files` globs are
 * relative to the config that extends it.
 */
export function bulletproofBoundaries(configUrl: string): OxlintConfig {
  const features = subfolders(new URL("src/features", configUrl));

  return defineConfig({
    overrides: [
      KEBAB_CASE_FOLDERS,
      {
        files: ["src/**"],
        rules: {
          ...restrict([NO_PARENT_IMPORTS, NO_API_IMPORTS]),
          "no-restricted-globals": ["error", NO_BUN],
        },
      },
      {
        files: SHARED_DIRS.map((dir) => `src/${dir}/**`),
        rules: restrict([
          NO_PARENT_IMPORTS,
          NO_API_IMPORTS,
          NO_APP_IMPORTS,
          NO_FEATURE_IMPORTS,
        ]),
      },
      ...features.map((feature) => ({
        files: [`src/features/${feature}/**`],
        rules: restrict([
          NO_PARENT_IMPORTS,
          NO_API_IMPORTS,
          NO_APP_IMPORTS,
          ...noSiblingImports(
            "features",
            features.filter((other) => other !== feature),
            "Features can't import other features. Compose them in src/app.",
          ),
        ]),
      })),
    ],
  });
}
