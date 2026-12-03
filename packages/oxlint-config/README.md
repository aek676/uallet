# `@repo/oxlint-config`

Shared [Oxlint](https://oxc.rs/docs/guide/usage/linter.html) configuration for the monorepo.

## Usage

Add `@repo/oxlint-config`, `oxlint` and `tsrs` as dev dependencies of the workspace, set its `lint` script to `oxlint --type-aware --type-check` and its `lint:fix` script to `oxlint --type-aware --type-check --fix`, and create an `oxlint.config.ts` (use `oxlint.config.mts` if the package has no `"type": "module"`):

```ts
import { defineConfig } from "oxlint";

import baseConfig from "@repo/oxlint-config/base";

export default defineConfig({
  extends: [baseConfig],
});
```

## Configs

- `@repo/oxlint-config/base`: any TypeScript workspace. In tests, `it`, never `test` (`vitest/consistent-test-it`, also outside a `describe`).
- `@repo/oxlint-config/react`: React workspaces. Extends `base` and the [`oxlint-tailwindcss`](https://oxlint-tailwindcss.pages.dev) recommended rules (class order is left to oxfmt). Set the CSS entry point in the workspace's own config, since oxlint drops `settings` from extended configs:

```ts
settings: {
  tailwindcss: { entryPoint: "src/styles/globals.css" },
},
```

Apps that use the `@repo/ui` design system have their own entry point, `src/styles.css`, which imports it (`@import "@repo/ui/globals.css";`), so the path stays local to the workspace.

- `@repo/oxlint-config/react-app`: `bulletproofBoundaries()` for React apps organized like [bulletproof-react](https://github.com/alan2207/bulletproof-react/blob/master/docs/project-structure.md) (`src/app`, `src/features`, shared folders). Enforces shared → features → app, forbids `../` imports, imports of the `api` workspace, `elysia` and Eden (the apps call the API through `@repo/api-client`), imports of a wallet provider's SDK such as `@web3auth/*` (the apps log in through `@repo/embedded-wallet`) and the `Bun` global (Elysia's types bring Bun's into the type-checker, but the apps run in a browser), and requires kebab-case folders in `src` (except `__tests__`, via `eslint-plugin-check-file` as an oxlint JS plugin). Add it to the app's `extends`:

```ts
import { defineConfig } from "oxlint";

import reactConfig from "@repo/oxlint-config/react";
import { bulletproofBoundaries } from "@repo/oxlint-config/react-app";

export default defineConfig({
  extends: [reactConfig, bulletproofBoundaries(import.meta.url)],
  ignorePatterns: ["**/dist/**", "**/node_modules/**"],
  settings: {
    tailwindcss: { entryPoint: "src/styles.css" },
  },
});
```

- `@repo/oxlint-config/embedded-wallet`: [`@repo/embedded-wallet`](../embedded-wallet/README.md). Extends `react`: each wallet provider's SDK is imported only in its adapter folder (`src/<provider>/`), and no `../` imports. The folders and SDKs are listed in [`lib/wallet-providers.ts`](lib/wallet-providers.ts) (`WALLET_PROVIDER_SDKS`), which `react-app` reads too: add a provider there when adding its adapter.
- `@repo/oxlint-config/api-client`: [`@repo/api-client`](../api-client/README.md). Extends `base`: only its `src/client.ts` imports Eden and the `api` workspace (`api/app`, `elysia`), and those only for their types (`import type`); no `../` imports, no `Bun` global.
- `@repo/oxlint-config/api`: the Elysia API on Bun ([`apps/api`](../../apps/api/README.md)). Its default export extends `base` with stricter rules: `correctness`, `suspicious` and `perf` are errors, plus the `promise` and `node` plugins and extra type-aware rules (`strict-boolean-expressions`, `no-unnecessary-condition`, `switch-exhaustiveness-check`, no `!`, ...). In `src` and `test` (the integration tests), no `export default` and no `console` (the API logs with pino), and `Bun` only in `src/index.ts`. Their SQL (Kysely's `` sql`…` `` templates, and templates without a tag that parse as SQL) is formatted by [`eslint-plugin-sql`](https://github.com/gajus/eslint-plugin-sql)'s `sql/format` ([sql-formatter](https://github.com/sql-formatter-org/sql-formatter), PostgreSQL, keywords and data types in uppercase; `--fix` rewrites it); it doesn't see plain strings or `.sql` files. `oxc/no-async-endpoint-handlers` is off: it's for Express. `apiBoundaries()` adds the folder boundaries: shared (`config`, `lib`, `plugins`) → `src/routes/<name>` → `src/app.ts` → `src/index.ts`, services, repositories (`repository.ts`) and `src/lib` import only types from Elysia, no `t` in a route's `index.ts` (schemas go in its `model.ts`), `bun` / `bun:*` only in `src/index.ts`, `varlock/env` only in `src/config/env.ts` and `varlock/auto-load` only in the entry points (`src/index.ts`, `src/lib/db/migrate.ts`, `src/lib/db/new-migration.ts`, `src/lib/db/check-migrations.ts`), `pg` only in `src/lib/db/index.ts`, no `@sinclair/typebox`, no `../`, kebab-case folders; `test` follows the rules that apply to all of `src` and may import anything in it. Add both to the API's `extends`, and add `--deny-warnings --report-unused-disable-directives-severity=error` to its `lint` and `lint:fix` scripts:

```ts
import { defineConfig } from "oxlint";

import apiConfig, { apiBoundaries } from "@repo/oxlint-config/api";

export default defineConfig({
  extends: [apiConfig, apiBoundaries(import.meta.url)],
  ignorePatterns: ["**/dist/**", "**/node_modules/**"],
});
```

`bulletproofBoundaries()` and `apiBoundaries()` share their helpers ([`lib/boundaries.ts`](lib/boundaries.ts)). Both read the feature folders when the config loads: after adding one, restart the editor's language server.

## Notes

- TypeScript config files require Node.js >= 22.18.
- Type-aware rules (`typescript/no-floating-promises`, ...) only run with `--type-aware`. `--type-check` also reports TypeScript compiler errors, [replacing a separate `tsc --noEmit` step](https://oxc.rs/docs/guide/usage/linter/type-aware.html#type-checking-diagnostics). Use the CLI flags instead of `options.typeAware` / `options.typeCheck`: those options are only allowed in the root config, and these workspace configs are nested when Oxlint runs from the repo root (as editors do).
- The type-aware backend is [tsrs](https://oxc.rs/blog/2026-11-17-faster-type-aware-linting-with-tsrs), the Rust port of TypeScript: Oxlint uses it when it's installed. It replaces `oxlint-tsgolint`: our rules give the same diagnostics, and `wallet` lints about 3.5× faster with a third less memory. To go back, swap `tsrs` for `oxlint-tsgolint` in the `lint` catalog and the workspaces; nothing else changes.
- tsrs bundles its own TypeScript, so `--type-check` checks with the version in its name (`7.1.0-beta.tsrs6` is TypeScript 7.1 beta), not with the `typescript` package (7.0.2) that editors use. It's in beta: pin an exact version and bump it on purpose.
- `eslint-plugin-sql` imports `@typescript-eslint/utils` from its root, which loads `eslint`, so ESLint is installed (`catalog:lint`) although nothing runs it. Drop it when either is fixed: [oxc-project/oxc#17734](https://github.com/oxc-project/oxc/issues/17734), [typescript-eslint/typescript-eslint#11939](https://github.com/typescript-eslint/typescript-eslint/issues/11939).
- Only `rules`, `categories`, `plugins` and `overrides` are inherited through `extends` ([docs](https://oxc.rs/docs/guide/usage/linter/nested-config.html#extending-configuration-files)). Top-level fields such as `ignorePatterns` must be redeclared in the workspace config.
