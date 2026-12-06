# AGENTS.md

Turborepo + **aube** monorepo for a Solana (devnet) campus wallet. The READMEs
(root, `apps/wallet`, `apps/merchant`, `apps/api`, `tools/registry`,
`packages/*`) are detailed and current: read the relevant one before changing
behaviour, and update it when you change what it describes. `docs/overview.md` (purpose, roadmap) and
`docs/architecture.md` (payment flow, design decisions) give the big picture.

## Commands

Use `aube` to install and run scripts (never npm/pnpm/npx, nor `bun install`,
`bun add` or `bunx`). Run binaries as `aube exec <bin>`: aube supplies the Node
pinned in `devEngines`, which may be newer than `node` on `PATH`. Bun (1.4.x)
is only the runtime of `apps/api` and of the `tools/registry` commands: they
run `bun`, which must be on `PATH`. Their tests run under Node (Vitest), like
the rest.

| Goal                           | Command                                                                     |
| ------------------------------ | --------------------------------------------------------------------------- |
| Format check / fix             | `aube run format` / `aube run format:fix`                                   |
| Lint + type-check, all         | `aube run lint`                                                             |
| Lint + type-check, one package | `aube exec turbo run lint --filter=wallet`                                  |
| Tests, all / one package       | `aube run test` / `aube run test --filter @repo/payments`                   |
| One test file                  | `aube run test --filter wallet src/features/pay/utils/payment-link.test.ts` |
| Package boundaries             | `aube exec turbo boundaries`                                                |
| Build without secrets          | `APP_ENV=test aube run build`                                               |
| API migrations                 | `aube run db:migrate --filter api` (Postgres up)                            |
| New API migration              | `aube run db:new --filter api create charges`                               |
| Check migrations against main  | `aube run db:check --filter api`                                            |
| Tests against Postgres         | `aube run test:integration` (Docker; Testcontainers)                        |
| Vitest UI, one package         | `aube run test:ui --filter wallet` (watch; opens it in the browser)         |

- There is no `tsc` or `typecheck` script. Type errors come from
  `oxlint --type-aware --type-check`, i.e. `lint`.
- `aube run <script> --filter <pkg>` is aube's filter, not Turborepo's: it runs
  the script directly in that workspace and forwards extra args. Fine for
  `test` and `dev`; for `lint` it skips `codegen`, so use the `turbo run` form.
- CI runs format, lint, boundaries, build, test and test:integration, and on
  PRs `db:check` (`api`'s migrations against the base branch). Before
  finishing: `aube run format:fix && aube run lint && aube run test`. `test`
  must never need a database: tests that do go in `apps/api/test/`, run by
  `test:integration` on a Postgres container that Testcontainers starts
  (Docker). Each file creates its own database with `createTestDatabase()`
  (`#test/database`).
- `apps/merchant` has two Vitest projects: `*.test.ts` runs in Node and
  `*.test.tsx` in headless Chromium (Vitest Browser Mode, `vitest-browser-react`).
  Install the browser once with `aube --filter merchant exec playwright install chromium`.
- Workspaces: `wallet`, `merchant`, `api`, `registry` (`tools/registry`),
  `@repo/api-client`, `@repo/embedded-wallet`, `@repo/payments`,
  `@repo/i18n`, `@repo/ui`, `@repo/oxlint-config`,
  `@repo/typescript-config`. Packages have no build
  step: apps import their TypeScript source. `@repo/api-client` imports the
  `App` type of `api` (`api/app`), types only.

## Environment (Varlock)

- Never read or edit `.env.local` files (root and `apps/*`). Read
  `.env.schema`, or run `aube exec varlock load` (secrets masked).
- `APP_ENV` comes from varlock's `$VARLOCK_ENV`: `test` under a test runner
  (Vitest sets `VITEST` and `NODE_ENV=test`), which loads the committed
  `.env.test` placeholders; anything else is `development`, which fetches values
  from Infisical and needs the user's client secret and network. CI sets
  `APP_ENV: test` in the workflow; `codegen` and `db:check` pass it too (no
  runner, no signal). An explicit `APP_ENV` always wins.
- New variable: declare it in the app's `.env.schema` and add a placeholder to
  its `.env.test`. The real value goes in Infisical (ask the user).
- Read variables through `#/config/env`. In `src/config/env.ts` the import from
  `varlock/env` must stay named `ENV`: the Vite plugin rewrites the literal
  text `ENV.<KEY>`.
- Every `VITE_*` value ends up in the browser bundle.
- `apps/api` has no Vite: `src/index.ts` imports `varlock/auto-load` first, and
  its `bunfig.toml` turns off Bun's own `.env` loading. Its variables are
  server-only: never name them `VITE_*`.

## Generated files

- `apps/*/env.d.ts` and `apps/*/src/paraglide/**` are git-ignored. On a fresh
  clone, `#/paraglide/*` and `ENV` fail type-checking until
  `aube exec turbo run codegen` (which `aube run lint` runs first).
- `apps/*/src/app/route-tree.gen.ts` is committed and generated by TanStack
  Router's Vite plugin on `dev` and `build`. Don't edit it; after adding or
  renaming a route file, regenerate it and commit it.

## Code conventions (lint-enforced)

- `wallet` and `merchant` follow bulletproof-react: shared folders
  (`api`, `components`, `config`, `hooks`, `lib`, `stores`, `utils`, `types`) ->
  `src/features/<name>` -> `src/app`. Shared code can't import features; a
  feature can't import another feature or `src/app`. Compose features in
  `src/app`.
- No `../` imports. `wallet`, `merchant`, `api` and `@repo/embedded-wallet`
  use `#/…`; `@repo/ui` uses `#components/*`, `#lib/*`, `#hooks/*`. Only
  `wallet`, `merchant`, `api`, `@repo/api-client` and `@repo/embedded-wallet`
  lint this; elsewhere it's a convention. A `#/*` map in `package.json#imports` lists
  `./src/*` first: Vite only takes the first target. `api` declares `#/*` twice:
  `package.json#imports` (TypeScript, Vitest) and tsconfig `paths` (Bun 1.4
  doesn't resolve `#/` imports). Keep them in sync. Its `test/` (integration
  tests) imports its helpers with `#test/*`, in `package.json#imports` only.
- `api` has its own layering (`@repo/oxlint-config/api`): shared folders
  (`config`, `lib`, `plugins`) ->
  `src/routes/<name>/{index,model,service,repository}.ts` -> `src/app.ts` ->
  `src/index.ts`. A route feature can't import another one. Services,
  repositories and `src/lib` import only types from Elysia: they return
  errors as values and the route maps them to `status()`. Only
  `src/index.ts` uses Bun APIs (`Bun`, `bun:*`); only `src/config/env.ts`
  imports `varlock/env`, and only the entry points (`src/index.ts`,
  `src/lib/db/migrate.ts`, `src/lib/db/new-migration.ts`,
  `src/lib/db/check-migrations.ts`) `varlock/auto-load`.
  No `export default` in `src`. Log with `log` from `#/lib/logger` (pino) or
  `ctx.log` in a handler, never `console`.
- `api`'s database lives in `src/lib/db/`: only `index.ts` imports `pg`; the
  rest queries the `Db` (Kysely) it creates, through a feature's
  `repository.ts` built in `src/app.ts`. The `Database` type
  (`src/lib/db/schema.ts`) is written by hand, in the same change as each
  migration. Migrations are forward-only `.sql` files in
  `apps/api/migrations/` (`YYYYMMDDHHMMSS-what-it-does.sql`, the UTC time
  it was written: create it with `db:new`, never type it by hand): never
  edit, rename or delete an applied one, a new one must sort after every one on
  `main`, and the server never migrates on start.
- `api` lints strictly (`suspicious` and `perf` are errors, warnings fail,
  unused `oxlint-disable` comments fail). Disable a rule only on the line,
  naming it and saying why. Every route declares a `response` schema
  (`src/app.test.ts` checks it).
- No barrel files. Import modules by path: `@repo/payments/<module>`,
  `@repo/api-client/<module>`, `@repo/ui/components/<name>`,
  `@repo/i18n/locales`.
- File and folder names are kebab-case.
- oxfmt sorts imports and Tailwind classes: run `format:fix`, don't hand-sort.
- Oxlint `extends` inherits only `rules`, `categories`, `plugins` and
  `overrides`: redeclare `ignorePatterns` and `settings` in each workspace's
  `oxlint.config.ts`.

## Domain rules

- Use `PAYMENT_TOKEN` from `@repo/payments/config`, never `EURC` directly, and
  never assume the classic Token program (it will become a Token-2022 token).
  Amounts are `bigint` base units (`int8` in Postgres, read back as `bigint`).
- The API's database stores requests, not money: balances and transfers stay
  on-chain, and "paid" is a copy of what was checked on-chain. So it's final
  and wins over `cancelled` and `expired`: mark a charge paid whatever its
  status, and cancel it only while it's pending.
- `@repo/payments` has no UI and makes no network calls.
- A merchant is an address with a valid attestation in the merchant registry
  (Solana Attestation Service, `MERCHANT_REGISTRY` in `@repo/payments/config`).
  Read it only through `readMerchantAttestation`
  (`@repo/payments/merchant-registry`), which validates the on-chain data;
  write it only with `tools/registry`.
- The API has two kinds of session, signed with one key: `wallet` (the
  `auth` macro, `POST /auth/session`) and `merchant` (the `merchantAuth`
  macro, `POST /auth/merchant-session`, which checks the registry). Both apps
  log in with the same Web3Auth project. A route takes exactly one kind.
- A route that costs an RPC call, a signature or a new row per request names
  its limits with the `rateLimit` macro (`#/plugins/rate-limit`, injected from
  `src/app.ts`; numbers and key in `#/config/rate-limits`), next to the macro
  that verifies `address` (`auth`, `identity` or `merchantAuth`): never key
  by unverified input. Declare 429 `rate_limited` in its `response`. The one
  exception is `POST /pay/:reference`: its handler spends the charge's shared
  `buildsPerCharge` budget after checking the payer, so a 403 can't spend it
  for every payer of the charge.
- Wallet transactions must be legacy or v0: Web3Auth's wallet can't sign v1.
- The apps log in through `@repo/embedded-wallet` (`useEmbeddedWallet()`:
  session, `login`, `logout`), never a provider's SDK: `@web3auth/*` is
  imported only in `packages/embedded-wallet/src/web3auth/`. Lint enforces
  it in the apps and in the package; elsewhere it's a convention. Each app
  chooses and configures its adapter in `#/lib/embedded-wallet` only. The
  package reads no env and has no texts. The network's chain, name and
  Explorer cluster are `SOLANA_NETWORK` (`@repo/payments/config`).
- Charge links are Solana Pay transaction requests to the API's `/pay`
  (`VITE_PAYMENT_REQUEST_URL`): a stored charge's link carries only its
  reference (`/pay/<reference>`) and the API serves the charge. The API builds
  the transaction with `buildPaymentTransaction` and the wallet rebuilds it
  and compares the bytes before signing: change how payments are built only
  there, and keep `api` and `wallet` on the same version.
- User-facing text goes through Paraglide: add the key to **both**
  `packages/i18n/messages/en.json` and `es.json` (a test fails otherwise),
  prefixed `wallet_` / `merchant_` unless every app shares it. Import `m` from
  `#/paraglide/messages.js` (with `.js`). Text built outside a render (Zod
  errors, lookup tables) must be a function, not a constant.
- Format amounts, numbers and dates with `#/lib/format`.
- `@repo/ui` is shadcn/ui on **Base UI**, not Radix. Use semantic token classes
  (`bg-primary`, `text-muted-foreground`); tokens live in
  `packages/ui/src/styles/globals.css`. Add shadcn components only from
  `packages/ui` with aube activated (root README, "Adding shadcn/ui
  components").

## Apps to API

- The client and the sessions live in `@repo/api-client` (Eden Treaty typed
  from `api/app`, session cache, one retry on a 401). Each app builds its own
  in `#/lib/api-client` with `createApiSessions({ baseUrl: ENV.apiUrl, kind })`
  (`wallet` or `merchant`). Never call the API with a bare `fetch`.
- In the wallet, call it through `api` from `useConnectedAccount()`, which the
  login gate builds.
- Each call is one line, as in bulletproof-react:
  `api.<route>.<method>(…).then(unwrap)` (`@repo/api-client/errors`), plus
  `.then((data) => schema.parse(data))` when the answer needs checking or
  branded types. Arguments go in one object (`{ api, reference, signal }`).
  It rejects with an `ApiError` (`status`, `code`, `body`; without a
  response, `status` is undefined and the cause, e.g. an `ApiSessionError`,
  is in `cause`): no `try/catch`, Treaty never rejects. What an error means
  (`not-found`, `not-a-merchant`…) is decided by the caller, the hook reading
  the query or the process, with `isApiError` (package README, "Errors").
  The wallet's charge (API, RPC and checks) is the exception: it loads into a
  result, as data.
- `wallet` and `merchant` read the API with TanStack Query and write with
  `useMutation`; calls live in `api/` (`src/api` when shared,
  `src/features/<name>/api` otherwise), one file per operation with its
  query options and its hook (`use<X>`, which takes the client from context).
  Hooks in `hooks/` only turn a query into screen states. The merchant check
  has no hook: only `MerchantAccessProvider` runs it. Query keys start with the
  account's address, and `queryClient` (`#/lib/query-client`: no retries,
  refetching or staleness) is cleared on logout. Processes with their own deadlines and retries
  (`reportPaymentUntilAgreed`) and everything on-chain (`useAction`,
  `useTrackedData` from `@solana/react`) stay out of Query.
- The merchant app checks the account once per login in
  `MerchantAccessProvider` (`#/hooks/use-merchant-access`), above the router:
  behind its login gate, `useMerchant()` gives the merchant (address and
  attested name). Never read the merchant from env.
- Only `@repo/api-client/client` imports `@elysiajs/eden` and the `api`
  workspace, the latter with `import type`; the React apps can't import
  either (lint). `api` also exports `./app` under the `types` condition only.
- Elysia's types import from `bun`, so Bun globals type-check in the package
  and the apps. Lint forbids `Bun` in both.

## Dependencies

- Most versions live in catalogs in `aube-workspace.yaml` (`catalog:<name>`);
  internal packages are `workspace:*`. Exceptions: the root tooling (`lefthook`,
  `oxfmt`, `turbo`) is pinned in the root `package.json`, and the dependencies
  shadcn added to `@repo/ui` keep their own ranges. Commit `package.json`,
  `aube-workspace.yaml` and `aube-lock.yaml` together.
- Bump `@elysiajs/eden` together with `elysia` (both in `@repo/api-client`,
  `elysia` also in `api`).
- Type-aware linting runs on `tsrs` (beta, pinned exactly), which bundles
  its own TypeScript: `--type-check` uses the version in its name, not the
  `typescript` package (`@repo/oxlint-config` README). `zxing-wasm` must
  match the version `barcode-detector` pins.
- The aube version is pinned twice: `devEngines` in `package.json` and
  `.github/actions/setup/action.yml`.

## Dev servers

Ports are fixed: wallet 5173 and merchant 5175 (Vite `strictPort`), api 5177
(`API_PORT` in the root `.env.schema`; the wallet's `/api` proxy targets
`API_PUBLIC_URL`, derived from it).
`aube run dev` opens Turborepo's TUI for all apps; start one app with
`aube run dev -- --filter wallet` (through Turborepo) or
`aube run dev --filter wallet` (aube's filter, runs `vite` directly).
The API's Postgres listens on `127.0.0.1:5433` (`apps/api/compose.yaml`,
included by the root `compose.yaml`). Turborepo starts it with the API's
`dev` (`with`) as the `db` task (`docker compose up`, attached, so its logs
show in the TUI), so `aube run dev` and `aube run dev -- --filter api` do;
`aube run dev --filter api` (aube's filter) doesn't: run
`aube run db --filter api` too. Ctrl+C can leave it running (the TUI doesn't
wait for Compose to stop it): stop it with `aube run db:stop --filter api`.

## Git and PRs

- Lefthook's pre-commit scans staged files for the Infisical secret, formats
  and re-stages them, runs `codegen` and lints them. Don't bypass it.
- PRs are squash-merged and the title must follow Conventional Commits, e.g.
  `feat(wallet): …` (checked in CI).
- The PR body becomes the squash commit's message on `main`. Follow
  `.github/pull_request_template.md`: start with `Closes #N` for each issue
  the PR resolves (drop the line if none), then `## Summary` and `## Checks`
  (what you verified beyond CI). Add `## Before deploying` (manual steps:
  Infisical, Web3Auth, registry) or `## Known limits` when they apply. No HTML
  comments: they end up in the commit.
- GitHub Actions are pinned to a commit SHA with a version comment; zizmor
  audits the workflows.

## Skills

`.agents/skills/turborepo`, `.agents/skills/varlock` and
`.agents/skills/elysiajs` are committed (tracked in `skills-lock.json`). Load
them before changing `turbo.json`, env config or `apps/api`.

The `elysiajs` skill documents Elysia **2** and its Eden (`@elysia/eden`; we
use `@elysiajs/eden` 1.4); `apps/api` is on **1.4**
(`catalog:api` in `aube-workspace.yaml`). Where they differ, follow 1.4: route
options go after the handler (`.get(path, handler, options)`), scopes are
`'scoped'`, and `resolve`, `t.Transform` and `@elysiajs/*` plugins still
exist. Check the installed types (`apps/api/node_modules/elysia`) and the v1
docs (https://elysiajs.com/llms.txt). Don't migrate to 2 unasked.
