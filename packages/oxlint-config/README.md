# `@repo/oxlint-config`

Shared [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) configuration. A
workspace adds `@repo/oxlint-config`, `oxlint` and `tsrs` as dev dependencies,
sets `lint` to `oxlint --type-aware --type-check` (and `lint:fix` with `--fix`)
and creates an `oxlint.config.ts` (`.mts` without `"type": "module"`) that
extends one of these. The rules themselves are in the code and their messages
explain them.

- `base`: any TypeScript workspace. In tests, `it`, never `test`.
- `react`: React workspaces. Extends `base` and
  [`oxlint-tailwindcss`](https://oxlint-tailwindcss.pages.dev) (class order is
  left to oxfmt). Set `settings.tailwindcss.entryPoint` in the workspace's own
  config (apps use `src/styles.css`, which imports `@repo/ui/globals.css`).
- `react-app`: `bulletproofBoundaries(import.meta.url)` for the apps (shared →
  features → app; no `../`; no `api`, `elysia` or Eden imports, no wallet
  provider SDK, no `Bun` global; kebab-case folders).
- `embedded-wallet`: each wallet provider's SDK only in its adapter folder. The
  list is `WALLET_PROVIDER_SDKS` in
  [`lib/wallet-providers.ts`](lib/wallet-providers.ts), which `react-app` reads
  too.
- `api-client`: only `src/client.ts` imports Eden and the `api` workspace, for
  types only.
- `api`: the Elysia API on Bun: stricter (`correctness`, `suspicious`, `perf`
  are errors, extra type-aware rules, SQL formatted by `eslint-plugin-sql`, no
  `crypto.subtle`: its types change with whether `lib.dom` gets loaded, so it
  can pass locally and fail in CI) plus `apiBoundaries(import.meta.url)` for its
  layers. Add both to `extends`, and
  `--deny-warnings --report-unused-disable-directives-severity=error` to its
  `lint` and `lint:fix`.

```ts
import { defineConfig } from "oxlint";

import reactConfig from "@repo/oxlint-config/react";
import { bulletproofBoundaries } from "@repo/oxlint-config/react-app";

export default defineConfig({
  extends: [reactConfig, bulletproofBoundaries(import.meta.url)],
  ignorePatterns: ["**/dist/**", "**/node_modules/**"],
  settings: { tailwindcss: { entryPoint: "src/styles.css" } },
});
```

Both boundary helpers read the feature folders when the config loads: after
adding one, restart the editor's language server.

## Notes

- TypeScript config files need Node.js ≥ 22.18.
- Use the CLI flags `--type-aware` / `--type-check`, not
  `options.typeAware`/`typeCheck`: those are only allowed in the root config,
  and workspace configs are nested when Oxlint runs from the root (as editors
  do). `--type-check` replaces a separate `tsc --noEmit`.
- The type-aware backend is
  [tsrs](https://oxc.rs/blog/2026-11-17-faster-type-aware-linting-with-tsrs)
  (replaces `oxlint-tsgolint`; ~3.5× faster on `wallet`). It bundles its own
  TypeScript, so `--type-check` uses the version in its name, not the
  `typescript` package editors use. It's beta: pin an exact version and bump it
  on purpose. To go back, swap `tsrs` for `oxlint-tsgolint` in the `lint`
  catalog and the workspaces.
- `eslint-plugin-sql` imports `@typescript-eslint/utils`, which loads `eslint`,
  so ESLint is installed (`catalog:lint`) though nothing runs it. Drop it when
  either is fixed: [oxc#17734](https://github.com/oxc-project/oxc/issues/17734),
  [typescript-eslint#11939](https://github.com/typescript-eslint/typescript-eslint/issues/11939).
- `extends` inherits only `rules`, `categories`, `plugins` and `overrides`:
  redeclare `ignorePatterns` and `settings` in each workspace.
