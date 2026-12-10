# `api`

The backend: an [Elysia](https://elysiajs.com) server on [Bun](https://bun.com). It opens [sessions](#sessions) for the wallet and for registered merchants, builds the payment transactions the wallet signs (the merchant's QR is a Solana Pay [transaction request](https://solana.com/docs/tools/solana-pay/specification/version1#specification-transaction-request) to it), stores merchants' charges in Postgres and re-verifies reported payments on-chain. It sponsors the fees: it signs every payment as fee payer. How it fits with the apps: [`docs/architecture.md`](../../docs/architecture.md). The routes, their schemas and error codes are in `src/routes/*/model.ts` and typed in the apps through [`@repo/api-client`](../../packages/api-client/README.md).

## Bun is only the runtime

aube installs and runs the scripts; Bun only runs the server (`dev`). Lint, type-check and tests run under Node, and call the app with `app.handle(new Request(...))`. Install **Bun 1.4.x** (`engines.bun`) and keep it on your `PATH`: `curl -fsSL https://bun.com/install | bash`.

## Environment variables

Declared in [`.env.schema`](.env.schema); shared setup in the [root README](../../README.md#environment-variables). Server-only: never `VITE_*`.

- `API_SESSION_KEY` signs our sessions: 32 random bytes in base64url without padding (`openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`). Every instance sharing it accepts the same sessions; changing it ends them all. Each environment needs its own.
- `WEB3AUTH_CLIENT_ID` is the wallet's: identity tokens must carry it as audience.
- `SOLANA_RPC_URL` must be the registry's cluster (devnet).
- `API_PUBLIC_URL` is where charge links point (`/pay`). It must be HTTPS, except `localhost` in dev.
- `FEE_PAYER_KEYPAIR` is the university's fee payer, a `solana-keygen` JSON array (sensitive). Create it with `solana-keygen new --no-bip39-passphrase -o fee-payer.json`, fund it on devnet with `solana airdrop 2 <address> -u devnet` (or [faucet.solana.com](https://faucet.solana.com)), put the file's content in Infisical and delete the file. Each environment needs its own.
- `DATABASE_URL` defaults to the local Postgres below; elsewhere it comes with real credentials.

Varlock validates them when the server starts (`src/index.ts` imports `varlock/auto-load` first). [`bunfig.toml`](bunfig.toml) turns off Bun's own `.env` loading, which would inject the raw `.env.local` values before Varlock resolves them. Read them through `#/config/env`.

## Run

```sh
aube run dev -- --filter api          # API (5177, restarts on changes) + Postgres
```

Turborepo starts Postgres as the `db` task. Ctrl+C can leave it running: `aube run db:stop --filter api`. With aube's filter (`aube run dev --filter api`, no `--`) only the API starts: `aube run db --filter api` starts Postgres. The API neither waits for Postgres nor migrates on start: run `aube run db:migrate --filter api` after the first start and after each new migration.

## Sessions

The wallet trades its Web3Auth identity token for a session of ours, because that token expires (24 h) and the SDK doesn't renew it. Flow and reasoning: [architecture](../../docs/architecture.md#api-sessions).

- We verify the token ([`routes/auth/service.ts`](src/routes/auth/service.ts)): ES256 against Web3Auth's JWKS, issuer `web3auth.io`, not expired and **audience = our client ID**. All Web3Auth projects share the signing keys, so without the audience check another project's token would pass. Web3Auth's docs still name `api-auth.web3auth.io` for the JWKS, which doesn't serve the v11 SDK's keys.
- The body's address must be one of the token's `wallets` claim (`curve: "ed25519"` entries; the wallet's is the `web3auth_app_key` one, seen in a live login on `@web3auth/no-modal` 11.4.3). `address_mismatch`, or `no_solana_key` if there is none (the fallback, a signed challenge, isn't implemented).
- Our session is an HS256 JWT (`sub` = address): audience `uallet-wallet`, 1 h; merchants `uallet-merchant`, 12 h. A token of one kind never verifies as the other.
- `POST /auth/merchant-session` also reads the address's attestation (`readMerchantAttestation`, uncached, through [`lib/merchant-lookup.ts`](src/lib/merchant-lookup.ts)): 403 `not_a_merchant`, or 503 when the RPC fails (no session from stale data). `merchantAuth` routes check it again through a 60 s cache shared between concurrent lookups, per process: a removed merchant loses access within a minute, with a 403 rather than a 401 so the app doesn't open a new session.
- `auth` and `merchantAuth` resolve `address` ([`plugins/`](src/plugins)); `src/app.ts` builds them once and passes them to the features.

## Payments and charges

- `POST /pay/:reference` builds the transaction from the stored row, never from the client, and writes nothing: a retry rebuilds the same transfer with a new blockhash. Its checks run in the order of its `response` (`account_mismatch` is checked, and logged, before reading the database). Then: charge pending and not expired, the merchant's attestation (409 `merchant_not_registered`; cached 60 s as for `merchantAuth`), the global `sponsoredPayments` budget ([rate limits](#rate-limits)), blockhash, build, the check below, and the fee payer's signature. It answers `{ transaction, lastValidBlockHeight }`. The wallet keeps both: changing the blockhash would void the signature.
- **Sponsoring, without Kora.** The API signs as fee payer itself ([`lib/fee-payer.ts`](src/lib/fee-payer.ts); the signer is injected, so Kora or a KMS (#54) can replace it). The reasoning is in the [architecture](../../docs/architecture.md#design-decisions). The merchant's token account must exist (registration creates it): the payment doesn't, so a merchant without one can't be paid until `tools/registry` runs again.
- **Pre-signing check** (`findSponsoringProblem`, [`lib/sponsorship.ts`](src/lib/sponsorship.ts)): v0, no lookup tables, the fee payer first, exactly two signers (fee payer and student), the fee payer in no instruction, and exactly one instruction of the token program. If it fails, or the signer does, the answer is 503 `sponsor_unavailable` and nothing is signed. A retry is safe.
- **The fee payer** only pays fees: 10,000 lamports per payment (5,000 per signature, two signatures), and no rent. It can lose that and nothing else. A monitor ([`lib/fee-payer-balance.ts`](src/lib/fee-payer-balance.ts), started in `src/index.ts`) reads its balance at start and every 10 minutes and warns below 0.1 SOL (about 10,000 payments): top it up by sending SOL to its address. "Payment sponsored" is logged with its address, never its key.
- Accepted risk: whoever holds a signed transaction can send it with `skipPreflight` so it fails, and the fee payer still pays the fee. The per-address and global limits bound it.
- The wallet rebuilds the same transaction and compares the bytes before signing: change how payments are built only in `buildPaymentTransaction`, and deploy API and wallet together.
- Reports (`POST /charges/:reference/payment` from the merchant, `POST /pay/:reference/payment` from the wallet) are re-verified: transaction read at `finalized` with our RPC, request rebuilt from the row, `validatePayment`. One conditional `UPDATE … WHERE status <> 'paid'` writes `paid`, `paidSignature` and `paidAt` (the block's `blockTime`). The first valid signature wins; a failed or missing transaction leaves the row untouched and still answers 200 with it. The wallet's report doesn't return `paidSignature`/`paidAt`, so anyone who knows a reference can't learn which transaction was credited.
- **A payment wins over `cancelled` and `expired`**: those are the API's own, and a transaction already signed can still land. Only cancelling is conditional (`status = 'pending' AND expires_at > now`, so it never overwrites a payment). `expired` is computed on read, never stored. Charges live 15 minutes (`CHARGE_TTL_MS`).
- One transaction settles at most one charge per merchant and mint (`charges_one_charge_per_payment`, a partial unique index): 409 `payment_pays_another_charge`.
- Differences from the Solana Pay spec, because the only client is our wallet: it needs our session (no other wallet can pay, no CORS), `GET /pay/:reference` serves the charge and the merchant's attested name as `label` (no icon; the wallet ignores it and reads the chain), and the link carries only the reference.

## Rate limits

Routes that cost an RPC request, a signature or a row name their limits with the `rateLimit` macro ([`plugins/rate-limit.ts`](src/plugins/rate-limit.ts)): token buckets per key, numbers in [`config/rate-limits.ts`](src/config/rate-limits.ts). Over the limit: 429 `rate_limited` with `Retry-After`, declared in the route's `response`.

- Keyed by the **verified** address (after `auth`, `identity` or `merchantAuth`), never by IP or unverified input: a failed verification spends nothing, so nobody can lock out another address. A per-address limit on a route without one fails closed (500).
- `POST /pay/:reference` also has a shared per-charge budget (`buildsPerCharge`): its handler spends it after checking the payer, so a 403 can't drain it. Anyone with a charge's public reference can spend it and make its other payers wait: the price of capping the RPC work a link can cause.
- `POST /pay/:reference` also spends the global `sponsoredPayments` bucket (60 per minute, `per: "all"`) in the service, after every cheaper check, so a 403, 404 or 409 never drains it; over it, 429. It caps what the fee payer can spend, but many accounts can exhaust it and block every payment until access is limited to university members.
- `POST /auth/merchant-session` also has a global bucket on registry reads, checked after the address's own.
- In memory, per process: they reset on restart and several instances would need a shared store. Volumetric protection belongs to a reverse proxy.
- Not `elysia-rate-limit`: its hook runs before the macros' `resolve`, so it can only key by IP or unverified input.

## Database

Postgres through [`pg`](https://node-postgres.com) and [Kysely](https://kysely.dev). It holds **requests, not money**: "paid" is a copy of what was checked at `finalized`, with its signature and `blockTime`, so it can be checked again without the database. `CHECK`s keep rows consistent; limits that may change (the maximum amount) are checked in code. `int8` is read as `bigint`; `numeric` stays a string. Nothing deletes old charges yet.

**Local Postgres**: [`compose.yaml`](compose.yaml) (Postgres 19 by version and digest; Dependabot proposes 19.x, majors by hand), on `127.0.0.1:5433` (5432 stays free), data in the `postgres-data` volume, committed dev password. To start over: `docker compose down --volumes`, `aube run db --filter api`, migrate again.

**Migrations**: forward-only `.sql` files in [`migrations/`](migrations), named `YYYYMMDDHHMMSS-what-it-does.sql` (UTC).

1. `aube run db:new --filter api create charges`: never type the timestamp by hand.
2. Add its tables to `Database` in [`src/lib/db/schema.ts`](src/lib/db/schema.ts), by hand.
3. `aube run db:migrate --filter api`.

- Kysely applies all pending files in one transaction under a lock, so no `CREATE INDEX CONCURRENTLY`. Each file gets `lock_timeout` 5 s: a migration that waits longer fails instead of queueing every query behind it; run it again later. If the connection drops while committing, run it again.
- Never edit, rename or delete an applied file (Kysely compares names, not contents, so nothing warns), and a new one must sort after every applied one: if `main` got a newer migration while your branch was open, give yours a new timestamp.
- CI runs `aube run db:check --filter api [base]` on PRs: it fails if the branch modified, renamed or deleted a migration on the base, or added one that isn't newer than every migration there. `main` requires branches up to date, so two PRs can't merge migrations out of order.
- The server never migrates on start: each deploy needs its own step.

Only `src/lib/db/index.ts` imports `pg` (lint); features query the `Db` through their `repository.ts`, built in `src/app.ts`. On SIGINT/SIGTERM, `src/index.ts` stops the server and then closes the pool (not an `onStop` hook: Elysia 1.4 doesn't await those).

## Code

Layers and boundaries are enforced by [`@repo/oxlint-config/api`](../../packages/oxlint-config/README.md): `src/routes/<name>/{index,model,service,repository}.ts` (model: the `t` schemas; service: logic), shared `config`/`lib`/`plugins`, composed in `src/app.ts`, started in `src/index.ts`. Services return expected failures as values and the route maps them to `status()`:

```ts
// service.ts
export class InsufficientFunds extends Error {}
export async function buildPayment(amount: bigint) {
  if (amount > balance) return new InsufficientFunds();
  return { transaction };
}
// index.ts
.post("/", async ({ body, status }) => {
  const result = await buildPayment(body.amount);
  if (result instanceof InsufficientFunds) return status(402, "Insufficient funds");
  return result;
}, { body: PaymentModel.paymentBody, response: { 200: PaymentModel.paymentResponse } })
```

- A feature with dependencies is a factory (`authRoutes({ verifyIdToken, … })`): `src/app.ts` passes the real ones, tests their own.
- `#/` imports point to `src`. Bun 1.4 doesn't resolve `#/` in `package.json#imports`, so the alias is also in `tsconfig.json` `paths`: keep both in sync.
- The package exports the types of `./app` for [`@repo/api-client`](../../packages/api-client/README.md), so a route's schemas and status codes are part of the apps' types: keep every route's `response` complete, errors included. The export has only a `types` condition, so no value import can pull the server into a bundle.
- Elysia is **1.4**; bump `@elysiajs/eden` together with it. Route options go after the handler. The committed [`elysiajs` skill](../../.agents/skills/elysiajs) describes 2.0: check the installed types where they differ.
- Log with `log` from `#/lib/logger` ([pino](https://getpino.io)) or `ctx.log` in a handler (it carries the request's `reqId`), data object first and message second; never `console`, never secrets. Log errors under `err`: `log` serializes them with `serializeError` because pino's throws on frozen errors ([pinojs/pino-std-serializers#216](https://github.com/pinojs/pino-std-serializers/pull/216)), which every `SolanaError` of an RPC HTTP failure is. Output is JSON on stdout; only `dev` pretty-prints it, through a pipe. To assert logs in tests: `spyOnRequestLogs()` ([`lib/testing/log-spy.ts`](src/lib/testing/log-spy.ts)), since a spy on `log` misses the request's child logger.
- To disable a lint rule: on the line, naming the rule and why (`// oxlint-disable-next-line no-await-in-loop -- each transfer needs the previous blockhash`). The package lints strictly: warnings and unused disable comments fail.

## Tests

```sh
aube run test --filter api                # unit, no database
aube run test:integration --filter api    # test/, on a Postgres container: needs Docker
aube run test:ui --filter api             # Vitest UI, watch (BROWSER=none to just print the URL)
```

- Test a feature through its own instance (`health.handle(new Request(...))`) and services directly. Use Vitest, not `bun:test`.
- Integration tests use Testcontainers ([`test/global-setup.ts`](test/global-setup.ts) starts one container per run) and get their own database from `createTestDatabase()` (`#test/database`, `package.json#imports` only), so files run in parallel. CI runs them.
- The in-memory `ChargesRepository` double runs the same contract (`repository-contract.ts`) as Postgres, so it can't drift from the real one.
- Testcontainers finds Docker through its socket or `DOCKER_HOST`. With rootless Podman, point `DOCKER_HOST` at its socket and, if Ryuk can't start, set `TESTCONTAINERS_RYUK_DISABLED=true`.
- Fixtures: real devnet payments in `@repo/payments/testing/payment-fixtures`, attestation accounts from `@repo/payments/testing/merchant-attestation`. `src/app.test.ts` checks every route declares a `response` schema.
