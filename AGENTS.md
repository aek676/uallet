# AGENTS.md

Turborepo + **aube** monorepo for a Solana (devnet) campus wallet. Before
changing a workspace, read its README (and `docs/architecture.md` for payments);
update it when you change what it describes. Lint errors explain the code
conventions: fix them, don't disable rules (in `api`, only on the line, naming
the rule and why).

## Commands

Use `aube` only (never npm/pnpm/npx/bunx/`bun install`); run binaries as
`aube exec <bin>`. Bun only runs `apps/api` and `tools/registry`.

- Before finishing: `aube run format:fix && aube run lint && aube run test`
- One package: `aube exec turbo run lint --filter=<pkg>`,
  `aube run test --filter <pkg> [file]`
- Postgres tests: `aube run test:integration` (Docker). Tests that need a DB go
  in `apps/api/test/`; `test` must never need one.
- No `tsc`: type errors come from `lint`. Fresh clone:
  `aube exec turbo run codegen`.
- shadcn/ui components: run `aubx shadcn@latest add <component>` from
  `packages/ui`, after `eval "$(aube activate zsh)"` (the shadcn CLI doesn't
  support aube yet, #1).

## Never

- Read or edit `.env.local`: read `.env.schema` or run `aube exec varlock load`.
  New variable: `.env.schema` + placeholder in `.env.test`; ask the user for the
  real value (Infisical). `VITE_*` ends up in the browser. Read variables
  through `#/config/env`, whose `varlock/env` import must stay named `ENV`.
- Run anything outside a test runner expecting `.env.test` values: without
  `APP_ENV=test` it is `development` and needs Infisical (root README).
- Edit `route-tree.gen.ts` (regenerate it), or edit/rename/delete an applied
  migration (create with `db:new`; update `src/lib/db/schema.ts` alongside).
- Call the API with a bare `fetch`, or throw away its errors: see the
  `@repo/api-client` README.
- Bypass Lefthook, or migrate Elysia to 2: `apps/api` is on 1.4 and the
  `elysiajs` skill documents 2 (check `apps/api/node_modules/elysia`).

## Domain invariants

- Token: `PAYMENT_TOKEN` (`@repo/payments/config`), never `EURC` or the classic
  Token program. Amounts are `bigint` base units.
- The DB stores requests, not money. "Paid" is final and wins over
  `cancelled`/`expired`; cancel only pending charges.
- Payments are built only in `buildPaymentTransaction` (Web3Auth, in use) and
  `buildSwigPaymentTransaction` (Swig, #52, not used yet); the other side
  rebuilds and compares bytes, so `api` and `wallet` change together. What
  Web3Auth signs: legacy or v0, never v1.
- Merchants: read only via `readMerchantAttestation`, write only with
  `tools/registry`; never from env.
- A route that costs an RPC call, signature or row declares `rateLimit` keyed by
  the verified `address` or student account (`emailProof`, `student`), plus 429
  in `response`. Exceptions (see the `apps/api` README): `POST /pay/:reference`,
  `DELETE /accounts/session`, and the email code, challenge and login routes.
- `@repo/payments`: no UI, no network.
- User text goes through Paraglide: key in **both** `en.json` and `es.json`,
  prefixed `wallet_`/`merchant_`; outside a render it must be a function.

## Dependencies

Versions live in catalogs (`aube-workspace.yaml`); commit it with `package.json`
and `aube-lock.yaml`. Bump `elysia` and `@elysiajs/eden` together. aube's
version is pinned in `package.json#devEngines` (CI reads it from there) and in
`mise.toml`, which holds only what aube can't install.

## PRs

Squash-merged, Conventional Commits title. Body follows
`.github/pull_request_template.md`, no HTML comments.
