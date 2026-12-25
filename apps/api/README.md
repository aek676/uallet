# `api`

The backend: an [Elysia](https://elysiajs.com) server on [Bun](https://bun.com).
It opens [sessions](#sessions) for the wallet and for registered merchants,
stores merchants' charges in Postgres, builds and sponsors (signs as fee payer)
the payment transactions the wallet signs, and re-verifies reported payments
on-chain. How it fits with the apps and why:
[`docs/architecture.md`](../../docs/architecture.md). Routes, schemas and error
codes are in `src/routes/*/model.ts`, typed in the apps through
[`@repo/api-client`](../../packages/api-client/README.md).

Bun only runs and compiles the server (`dev`, `build`); lint, type-check and
tests run under Node and call the app with `app.handle(new Request(...))`.

## Environment variables

Declared in [`.env.schema`](.env.schema); setup in the
[root README](../../README.md#environment-variables). Server-only: never
`VITE_*`. Read them through `#/config/env`.

- `API_SESSION_KEY` signs our sessions: 32 random bytes in base64url without
  padding (`openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`). Changing it
  ends every session. One per environment.
- `WEB3AUTH_CLIENT_ID` is the wallet's: identity tokens must carry it as
  audience.
- `SOLANA_RPC_URL` must be the registry's cluster (devnet).
- `API_PUBLIC_URL` is where charge links point (`/pay`): HTTPS, except
  `localhost` in dev.
- `FEE_PAYER_KEYPAIR` is the university's fee payer, a `solana-keygen` JSON
  array (sensitive). Create it with
  `solana-keygen new --no-bip39-passphrase -o fee-payer.json`, fund it with
  `solana airdrop 2 <address> -u devnet` (or
  [faucet.solana.com](https://faucet.solana.com)), put the file's content in
  Infisical and delete the file. One per environment.
- `DATABASE_URL` defaults to the local Postgres below.

[`bunfig.toml`](bunfig.toml) turns off Bun's own `.env` loading, which would
inject the raw `.env.local` values before Varlock resolves them.

## Run

```sh
aube run dev -- --filter api          # API (5177, restarts on changes) + Postgres
aube run db:migrate --filter api      # after the first start and each new migration
```

Turborepo starts Postgres as the `db` task; Ctrl+C can leave it running
(`aube run db:stop --filter api`). With aube's filter
(`aube run dev --filter api`, no `--`) only the API starts:
`aube run db --filter api` starts Postgres. The server never migrates on start.

## Build

`aube run build --filter api` compiles the server and Bun into one executable,
`dist/server` (~110 MB), for the machine's own platform. It needs only glibc, so
it runs on a distroless `base` image. `aube run preview` at the root runs it
with the apps and Postgres.

- **Environment:** `varlock/auto-load` calls varlock's CLI, which a distroless
  image doesn't have. There, boot from a file made with
  [`varlock freeze`](https://varlock.dev/integrations/elysia/#standalone-binaries).
  Inside the repo the executable finds the CLI and needs nothing else.
- **Not minified:** Elysia 1.4 reads the handlers' source when it starts, and
  `--minify-whitespace` makes that analysis fail with a `[Sucrose]` warning.
- **Not cached by Turborepo:** its cache key leaves out the OS, the architecture
  and Bun's version, so it could restore an executable that doesn't match.
- **Not included:** the migrations, which are a separate step.

## Sessions

Flow and reasoning: [architecture](../../docs/architecture.md#api-sessions).

- The identity token ([`routes/auth/service.ts`](src/routes/auth/service.ts)):
  ES256 against Web3Auth's JWKS, issuer `web3auth.io`, not expired, audience =
  our client ID. Web3Auth's docs still name `api-auth.web3auth.io` for the JWKS,
  which doesn't serve the v11 SDK's keys.
- The body's address must be a `curve: "ed25519"` entry of the token's `wallets`
  claim (the wallet's is the `web3auth_app_key` one): `address_mismatch`, or
  `no_solana_key` if there is none.
- Our session is an HS256 JWT (`sub` = address): `uallet-wallet`, 1 h;
  `uallet-merchant`, 12 h.
- `POST /auth/merchant-session` reads the attestation uncached
  ([`lib/merchant-lookup.ts`](src/lib/merchant-lookup.ts)): 403
  `not_a_merchant`, 503 if the RPC fails. `merchantAuth` routes check it again
  through a 60 s cache per process.
- `auth` and `merchantAuth` ([`plugins/`](src/plugins)) resolve `address`;
  `src/app.ts` builds them once and passes them to the features.

## Payments and charges

The flow and why the API sponsors without Kora:
[architecture](../../docs/architecture.md#payment-flow).

- `POST /pay/:reference` builds from the stored row, never from the client, and
  writes nothing (a retry rebuilds with a new blockhash). Its checks run in the
  order of its `response`; it answers `{ transaction, lastValidBlockHeight }`.
- The fee payer's signer is injected
  ([`lib/fee-payer.ts`](src/lib/fee-payer.ts)) so Kora or a KMS (#54) can
  replace it. Before signing, `findSponsoringProblem`
  ([`lib/sponsorship.ts`](src/lib/sponsorship.ts)) requires v0, no lookup
  tables, the fee payer first and in no instruction, exactly two signers and one
  token-program instruction; otherwise 503 `sponsor_unavailable`, nothing
  signed.
- The merchant's token account must exist (registration creates it): the payment
  never creates accounts.
- **The fee payer** only pays fees: 10,000 lamports per payment, no rent. A
  monitor ([`lib/fee-payer-balance.ts`](src/lib/fee-payer-balance.ts)) reads its
  balance at start and every 10 minutes and warns below 0.1 SOL (~10,000
  payments): top it up by sending SOL to its address.
- Accepted risk: whoever holds a signed transaction can send it with
  `skipPreflight` so it fails, and the fee payer still pays. The rate limits
  bound it.
- Reports (`POST /charges/:reference/payment`, `POST /pay/:reference/payment`)
  are re-verified at `finalized` with our RPC and `validatePayment`. One
  conditional `UPDATE … WHERE status <> 'paid'` writes `paid`, `paidSignature`
  and `paidAt` (`blockTime`); an invalid transaction leaves the row untouched
  and still answers 200. The wallet's report doesn't return the signature, so
  knowing a reference doesn't reveal which transaction was credited.
- `GET /charges?from=&status=&before=` lists the merchant's charges since
  `from`, newest first, 50 a page: keyset paging, `before` being the last
  reference read (`next` in the answer). `GET /charges/totals?from=` sums and
  counts the paid ones among them: by `created_at`, not `paid_at`, so they're
  the list's, and only in the token's mint. Neither is rate-limited: they only
  read the database.
- Cancelling is conditional (`status = 'pending' AND expires_at > now`);
  `expired` is computed on read. Charges live 15 minutes (`CHARGE_TTL_MS`).
- One transaction settles at most one charge per merchant and mint
  (`charges_one_charge_per_payment`): 409 `payment_pays_another_charge`.
- Unlike the Solana Pay spec, `/pay` needs our session (no CORS), `GET` serves
  the charge with the attested name as `label` (no icon), and the link carries
  only the reference.

## Rate limits

Routes that cost an RPC request, a signature or a row declare `rateLimit`
([`plugins/rate-limit.ts`](src/plugins/rate-limit.ts); numbers in
[`config/rate-limits.ts`](src/config/rate-limits.ts)): token buckets, 429
`rate_limited` with `Retry-After`, declared in the route's `response`.

- Keyed by the **verified** address, never by IP or unverified input: a failed
  verification spends nothing. A per-address limit on a route without one fails
  closed (500).
- `POST /pay/:reference` also spends a per-charge budget (`buildsPerCharge`,
  after checking the payer) and the global `sponsoredPayments` (60/min, after
  every cheaper check). Anyone with a reference can spend its budget, and many
  accounts can exhaust the global one until access is limited to university
  members.
- `POST /auth/merchant-session` also has a global bucket on registry reads.
- In memory, per process: several instances would need a shared store.
  Volumetric protection belongs to a reverse proxy.
- Not `elysia-rate-limit`: its hook runs before the macros' `resolve`, so it can
  only key by IP.

## Database

Postgres through [`pg`](https://node-postgres.com) and
[Kysely](https://kysely.dev). `CHECK`s keep rows consistent; limits that may
change (the maximum amount) are checked in code. `int8` is read as `bigint`;
`numeric` stays a string. Nothing deletes old charges yet.

**Local Postgres**: [`compose.yaml`](compose.yaml) (Postgres 19 pinned by
digest), on `127.0.0.1:5433`, data in the `postgres-data` volume. To start over:
`docker compose down --volumes`, `aube run db --filter api`, migrate again.

**Migrations**: forward-only `.sql` files in [`migrations/`](migrations), named
`YYYYMMDDHHMMSS-what-it-does.sql` (UTC).

1. `aube run db:new --filter api create charges` (never type the timestamp).
2. Add its tables to `Database` in
   [`src/lib/db/schema.ts`](src/lib/db/schema.ts), by hand.
3. `aube run db:migrate --filter api`.

- All pending files run in one transaction under a lock (no
  `CREATE INDEX CONCURRENTLY`), each with `lock_timeout` 5 s: if it fails, run
  it again later.
- Never edit, rename or delete an applied file (Kysely compares names only). A
  new one must sort after every applied one: if `main` got a newer migration,
  give yours a new timestamp. CI's `db:check` enforces both on PRs.
- Each deploy needs its own migration step.

Only `src/lib/db/index.ts` imports `pg`; features query the `Db` through their
`repository.ts`. On SIGINT/SIGTERM, `src/index.ts` stops the server, then closes
the pool (Elysia 1.4 doesn't await `onStop` hooks).

## Code

Layers and boundaries are enforced by
[`@repo/oxlint-config/api`](../../packages/oxlint-config/README.md):
`src/routes/<name>/{index,model,service,repository}.ts`, shared
`config`/`lib`/`plugins`, composed in `src/app.ts`, started in `src/index.ts`.
Services return expected failures as values and the route maps them to
`status()`:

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

- A feature with dependencies is a factory (`authRoutes({ verifyIdToken, … })`):
  `src/app.ts` passes the real ones, tests their own.
- `#/` is in both `package.json#imports` and `tsconfig.json` `paths` (Bun 1.4
  doesn't resolve the former): keep them in sync.
- `./app` exports only types, for `@repo/api-client`: keep every route's
  `response` complete, errors included.
- Elysia is **1.4** (route options after the handler); the
  [`elysiajs` skill](../../.agents/skills/elysiajs) describes 2.0.
- Log with `log` from `#/lib/logger` ([pino](https://getpino.io)) or `ctx.log`
  (carries `reqId`), data first, message second, errors under `err`; never
  `console`, never secrets. `log` serializes errors with `serializeError`
  because pino's throws on frozen errors such as `SolanaError`
  ([pinojs/pino-std-serializers#216](https://github.com/pinojs/pino-std-serializers/pull/216)).
- Strict lint: warnings and unused disable comments fail. Disable a rule only on
  the line, naming it and why
  (`// oxlint-disable-next-line no-await-in-loop -- each transfer needs the previous blockhash`).

## Tests

`test` needs no database; `test:integration` runs `test/` on a Testcontainers
Postgres ([`test/global-setup.ts`](test/global-setup.ts): one container per run,
a database per file from `createTestDatabase()`).

- Test a feature through its own instance (`health.handle(new Request(...))`)
  and services directly. Vitest, not `bun:test`.
- The in-memory `ChargesRepository` runs the same contract
  (`repository-contract.ts`) as Postgres.
- With rootless Podman, point `DOCKER_HOST` at its socket and, if Ryuk can't
  start, set `TESTCONTAINERS_RYUK_DISABLED=true`.
- Assert logs with `spyOnRequestLogs()`
  ([`lib/testing/log-spy.ts`](src/lib/testing/log-spy.ts)): a spy on `log`
  misses the request's child logger.
- Fixtures: `@repo/payments/testing/payment-fixtures` (real devnet payments) and
  `testing/merchant-attestation`.
