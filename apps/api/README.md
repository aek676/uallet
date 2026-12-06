# `api`

The backend: an [Elysia](https://elysiajs.com) server on [Bun](https://bun.com). It has a health check, [sessions](#sessions) for the wallet and for registered merchants (the app proves who the user is with the MetaMask Embedded Wallets (Web3Auth) identity token and gets a short-lived session of ours) and the [payments](#payments): the Solana Pay transaction request the merchant's QR points to, which builds the payment transaction for the wallet to sign and send. It will sponsor those payments: sign them as the fee payer too. Merchants create their [charges](#charges) through it, and it keeps them in a [Postgres database](#database), for the requests the chain can't hold.

## Bun is only the runtime

aube installs the dependencies and runs the scripts, as in the rest of the repo; don't use `bun install`, `bun add` or `bunx`. Bun runs the server (`dev`). Lint, type-check and tests run under Node like every other workspace: the tests call the app with `app.handle(new Request(...))`, without listening, which Elysia supports outside Bun.

It needs **Bun 1.4.x** on your `PATH` (`engines.bun` in [`package.json`](package.json)):

```sh
curl -fsSL https://bun.com/install | bash
bun --version   # 1.4.x
```

## Environment variables

Declared in [`.env.schema`](.env.schema), with the shared setup in the [root README](../../README.md#environment-variables):

| Variable             | Notes                                                                                                                                                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `API_PORT`           | Port the server listens on. `5177`, from the root schema. In dev, the API's public URL (`API_PUBLIC_URL`, root schema) is `http://localhost:${API_PORT}`.                                                                                       |
| `LOG_LEVEL`          | Minimum level the [logger](#logging) writes. `info` in the schema, `silent` in `.env.test`.                                                                                                                                                     |
| `API_SESSION_KEY`    | Signs our [sessions](#sessions). Secret, from Infisical; a public placeholder in `.env.test`.                                                                                                                                                   |
| `WEB3AUTH_CLIENT_ID` | The client ID of the Web3Auth project both apps log in with: identity tokens must carry it as audience. Read from the Infisical secret the wallet reads too (`WEB3AUTH_CLIENT_ID`), so one value for all.                                       |
| `WEB3AUTH_JWKS_URL`  | Web3Auth's signing keys. Defaults to `https://api.web3auth.io/citadel-service/.well-known/jwks.json` in the schema.                                                                                                                             |
| `WEB3AUTH_ISSUER`    | `iss` of the identity tokens. Defaults to `web3auth.io` in the schema.                                                                                                                                                                          |
| `SOLANA_RPC_URL`     | Solana RPC, for the latest blockhash of each [payment](#payments) and the [merchant registry](#merchant-sessions). The same Infisical secret the wallet and merchant read. Must be the registry's cluster (devnet).                             |
| `API_PUBLIC_URL`     | The API's public URL, from the root schema. [Charge](#charges) links point to its `/pay`, the endpoint the wallet accepts (`VITE_PAYMENT_REQUEST_URL`).                                                                                         |
| `DATABASE_URL`       | The [database](#database). Sensitive. Defaults to the local Postgres of `compose.yaml` (`127.0.0.1:5433`, development password); the [integration tests](#tests) don't read it. Elsewhere it comes from the environment, with real credentials. |

Varlock loads and validates them when the server starts: [`src/index.ts`](src/index.ts) imports `varlock/auto-load` before anything else, so an invalid value stops it before it listens. The tests load them the same way, from `.env.test` (`setupFiles` in [`vitest.config.ts`](vitest.config.ts)). Read them through `#/config/env`. [`bunfig.toml`](bunfig.toml) turns off Bun's own `.env` loading, which would otherwise inject the raw `.env.local` values before Varlock resolves them.

These are server-only values: they never reach a browser, so they don't use the `VITE_` prefix, not even `WEB3AUTH_CLIENT_ID`, whose value is the wallet's public `VITE_WEB3AUTH_CLIENT_ID`. Secrets come from Infisical: `API_SESSION_KEY` now, the fee payer's key later.

## Run

It needs Docker (or Podman with its Docker socket) for the [database](#database).

```sh
aube run dev -- --filter api
```

Turborepo starts the API and, alongside it, Postgres (the `db` task: `docker compose up`, attached, through `with` in [`turbo.json`](turbo.json)), so Postgres's logs show in the TUI. Ctrl+C doesn't reliably stop Postgres: Compose starts stopping the container, but Turborepo's TUI exits without waiting for it, and the container keeps running. Stop it with `aube run db:stop --filter api` (`docker compose stop`, which keeps the data). `aube run dev --filter api`, without the `--`, is aube's filter: it runs the `dev` script directly, without Turborepo, so it starts only the API. Then start Postgres yourself with `aube run db --filter api`.

It runs on `http://localhost:5177` and restarts on changes (`bun --watch`). If the port is taken, Bun fails instead of picking another. The logs go through `pino-pretty`, which makes them readable.

The API doesn't wait for Postgres, and doesn't apply the migrations: after the first start, or a new migration, run `aube run db:migrate --filter api`.

## Endpoints

| Method | Path                          | Request                                                                | Response                                                                                                                                                                                                                                                    |
| ------ | ----------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET`  | `/health`                     |                                                                        | `{ "status": "ok" }`.                                                                                                                                                                                                                                       |
| `POST` | `/auth/session`               | `Authorization: Bearer <identity token>`, `{ "address" }`              | 200 `{ "token", "expiresAt" }` (ISO date). 401 `invalid_token`, `address_mismatch` or `no_solana_key`. 400 `invalid_body`. 429 `rate_limited`.                                                                                                              |
| `POST` | `/auth/merchant-session`      | `Authorization: Bearer <identity token>`, `{ "address" }`              | 200 `{ "token", "expiresAt" }`, a merchant session. 400, 401 as `/auth/session`. 403 `not_a_merchant`. 429 `rate_limited`. 503 `rpc_unavailable`.                                                                                                           |
| `GET`  | `/wallet/me`                  | `Authorization: Bearer <session>`                                      | 200 `{ "address" }`. 401 `invalid_session`.                                                                                                                                                                                                                 |
| `GET`  | `/merchant/me`                | `Authorization: Bearer <merchant session>`                             | 200 `{ "name", "address" }`. 401 `invalid_session`. 403 `not_a_merchant`. 503 `rpc_unavailable`.                                                                                                                                                            |
| `POST` | `/charges`                    | `Authorization: Bearer <merchant session>`, `{ "amount", "concept"? }` | 200 `{ "reference", "link", "expiresAt" }`. 400 `invalid_body`, `invalid_amount` or `invalid_concept`. 401 `invalid_session`. 403 `not_a_merchant`. 429 `rate_limited`. 503 `rpc_unavailable`.                                                              |
| `GET`  | `/charges/:reference`         | `Authorization: Bearer <merchant session>`                             | 200, the [charge](#charges). 401, 403, 503 as `/merchant/me`. 404 `charge_not_found`.                                                                                                                                                                       |
| `POST` | `/charges/:reference/cancel`  | `Authorization: Bearer <merchant session>`                             | 200, the cancelled charge. 401, 403, 503 as `/merchant/me`. 404 `charge_not_found`. 409 `{ "error": "charge_not_cancellable", "status" }`.                                                                                                                  |
| `POST` | `/charges/:reference/payment` | `Authorization: Bearer <merchant session>`, `{ "signature" }`          | 200, the [charge](#charges) (`paid` if it paid, unchanged otherwise). 400 `invalid_body`. 401, 403, 503 as `/merchant/me`. 404 `charge_not_found`. 409 `payment_pays_another_charge`. 429 `rate_limited`.                                                   |
| `GET`  | `/pay/:reference`             | `Authorization: Bearer <session>`                                      | 200, the [charge](#payments) for the payer: `{ "reference", "recipient", "amount", "splToken", "label"?, "message"?, "status", "expiresAt" }`. 401 `invalid_session`. 404 `charge_not_found`. 429 `rate_limited`.                                           |
| `POST` | `/pay/:reference`             | `Authorization: Bearer <session>`, `{ "account" }`                     | 200 `{ "transaction" }`. 400 `invalid_body` or `invalid_charge`. 401 `invalid_session`. 403 `account_mismatch`. 404 `charge_not_found`. 409 `{ "error": "charge_not_payable", "status" }`. 429 `rate_limited`. 503 `rpc_unavailable`.                       |
| `POST` | `/pay/:reference/payment`     | `Authorization: Bearer <session>`, `{ "signature" }`                   | 200, the [charge](#charges) without `paidSignature` and `paidAt` (`paid` if it paid, unchanged otherwise). 400 `invalid_body`. 401 `invalid_session`. 404 `charge_not_found`. 409 `payment_pays_another_charge`. 429 `rate_limited`. 503 `rpc_unavailable`. |

Errors are `{ "error": "<code>" }`. A 429 comes with `Retry-After` in seconds ([rate limits](#rate-limits)). Invalid or unparseable bodies answer 400 `invalid_body`, and invalid queries 400 `invalid_query`, not Elysia's 422 ([`plugins/error-responses.ts`](src/plugins/error-responses.ts), which also has the `errorResponse` schema helper).

## Sessions

The wallet logs in with MetaMask Embedded Wallets (Web3Auth), whose identity token proves who the user is but expires, and the SDK doesn't refresh it. So the wallet trades it once for a session of ours (`POST /auth/session`), and later requests carry that session.

1. The wallet sends the identity token (`web3Auth.getAuthTokenInfo()`) as bearer and its Solana address in the body.
2. We verify the token ([`routes/auth/service.ts`](src/routes/auth/service.ts)): ES256, signed by a key in Web3Auth's JWKS, issuer `web3auth.io`, not expired, and **audience = our client ID**. All Web3Auth projects share the signing keys, so without the audience check another project's token would pass. Web3Auth's docs still name `api-auth.web3auth.io` for the JWKS, which doesn't serve the v11 SDK's keys.
3. The token's `wallets` claim lists the user's keys. Each `curve: "ed25519"` entry is a Solana key (`public_key` is its 32 bytes in hex). The address must match one of them. A live login (Sapphire Devnet, `@web3auth/no-modal` 11.4.3) showed the wallet's address is the `web3auth_app_key` entry; any ed25519 entry is still accepted, both are the user's. Each new session logs `Session created` with the address and the `type` of the entry that matched, never the email or the name.
   - `address_mismatch`: valid token, but the address isn't one of its keys.
   - `no_solana_key`: valid token without ed25519 keys. The fallback would be the wallet signing a challenge; not implemented.
4. We answer with our session ([`lib/session-token.ts`](src/lib/session-token.ts)): an HS256 JWT with `sub` = the Solana address, issuer `uallet-api` and audience `uallet-wallet`, valid for 1 hour.

The identity token lasts **24 hours** from login (`exp - iat`, seen live), and the SDK doesn't renew it even if the Web3Auth session lasts longer. After that, `POST /auth/session` answers `invalid_token` until the user logs in again.

### Merchant sessions

The merchant app logs in with **the same Web3Auth project** as the wallet (one client ID): a second project isn't worth it before the move to a smart wallet. So the identity token can't tell a merchant from a student, and a person has the same address in both apps. What makes a merchant is the on-chain registry ([`tools/registry`](../../tools/registry/README.md)): a valid attestation for the address.

`POST /auth/merchant-session` checks the identity token exactly as `POST /auth/session` (steps 1 to 3), then reads the address's attestation with `readMerchantAttestation` (`@repo/payments/merchant-registry`), through [`lib/merchant-lookup.ts`](src/lib/merchant-lookup.ts):

- Not registered (missing, removed, expired or invalid): 403 `not_a_merchant`, logged with the address and the reason.
- The RPC fails: 503 `rpc_unavailable`. It fails closed: no session from stale data.
- The registry is only read once the token checks out, and uncached (a fresh read never joins one in flight), so a merchant registered a second ago gets in at once. That costs an RPC request per call to anyone with a login, so the route is [rate-limited](#rate-limits) per address and, for all addresses together, on registry reads.
- Registered: a session of the **merchant kind**: audience `uallet-merchant`, valid for 12 hours, logged as `Merchant session created` with the address, the key type and the merchant's name.

The two kinds share `API_SESSION_KEY` but not the audience, so a token of one kind never verifies as the other: wallet routes refuse merchant sessions, and merchant routes refuse wallet sessions. A registered merchant can still open a wallet session with the same login, as anyone can: the API doesn't know who is a student.

Merchant routes use the `merchantAuth` macro ([`plugins/merchant-auth.ts`](src/plugins/merchant-auth.ts)): `{ merchantAuth: true }` resolves `merchant` (`address`, `name`) from `Authorization: Bearer <merchant session>`. It checks the registry again through the lookup, which reuses answers for 60 seconds (never past an attestation's own expiry) and shares one read between concurrent lookups, so a removed merchant loses access within a minute even with a session. That answers 403 `not_a_merchant`, not 401, so the app doesn't retry with a new session. The cache is per process: with several instances, each sees a removal within its own minute.

### The `auth` macro

Protected routes use the `auth` macro ([`plugins/session-auth.ts`](src/plugins/session-auth.ts)): `{ auth: true }` on a route resolves `address` from `Authorization: Bearer <session>`, or answers 401. `src/app.ts` builds it once from the session tokens and passes it to each route feature that needs it, which `.use()`s it.

**The session key is `API_SESSION_KEY`** (Infisical): 32 random bytes in base64url, without padding. Sessions survive restarts, and every instance sharing the key accepts them. Changing it ends every session (the wallet opens a new one on a 401). Each environment needs its own key. Generate one with `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`.

## Payments

The merchant's QR is a Solana Pay [transaction request](https://solana.com/docs/tools/solana-pay/specification/version1#specification-transaction-request) to the API. It carries only the charge's reference: `solana:` and the URL-encoded `<API_PUBLIC_URL>/pay/<reference>`, built with `encodeChargeLink` by `@repo/payments/solana-pay` (the same code in the merchant, the wallet and here). The API serves the charge. In dev the endpoint is this server, `http://localhost:5177/pay`.

The short link goes through `GET` and `POST /pay/:reference`, in [`routes/pay`](src/routes/pay):

1. `GET /pay/:reference`, with a wallet session, answers the charge for the payer: `{ reference, recipient, amount, splToken, label?, message?, status, expiresAt }` (`amount` in base units, as digits; dates in ISO). `label` is the merchant's attested name, read through the [merchant lookup](#merchant-sessions), which caches it and shares one read between concurrent lookups, so a burst of scans doesn't reach the RPC once per payer. If the merchant isn't registered or the registry's RPC fails, the charge comes without it and the API logs a warning. `status` is computed: a pending charge past `expiresAt` is `expired`.
2. `POST /pay/:reference` takes `{ account }` and builds the transaction from the stored row, never from the client: recipient (the merchant), amount, token and reference. The order of checks is 400 `invalid_body`; 403 `account_mismatch` (logged as a warning with both, before reading the database); 429 `rate_limited` once the charge's shared build budget is spent (spent after the payer check, so a rejected payer can't drain it for the rest); 404 `charge_not_found`; 409 `charge_not_payable` with the status if it's `paid`, `cancelled` or `expired`, before reading the blockhash; 400 `invalid_charge` if the payer is the merchant or the stored token isn't `PAYMENT_TOKEN`; 503 `rpc_unavailable`; 200 `{ transaction }`. It writes nothing, so a retry while the charge is pending rebuilds the transfer from the stored row: the same transfer, but with a new blockhash, so not necessarily the same bytes.

After `confirmed`, the wallet reports the signature to `POST /pay/:reference/payment` (best effort: the merchant reports it too). The API reads it at `finalized` and [marks the charge paid](#charges), so a later `POST /pay/:reference` answers 409 instead of building a second payment.

**The wallet doesn't trust the answer**: it builds the same transaction itself and compares the bytes before signing (see the [wallet README](../wallet/README.md#paying)). So any change to how payments are built has to go to `buildPaymentTransaction` and be deployed to the API and the wallet together.

Differences from the spec, all because the only client is our wallet:

- There's a `GET` (`/pay/:reference`, with our session): it serves the charge for the payer and the merchant's attested name as `label`, and no icon. The name is absent when the merchant isn't registered or the registry can't be read; [the wallet verifies it on-chain before paying](../wallet/README.md#paying).
- The link carries only its reference: the API serves the charge.
- It needs our session, so other Solana Pay wallets can't pay a charge, and it has no CORS.
- The wallet doesn't send requests to a link's URL but to its own API (`VITE_API_URL`): the reference on `/pay/:reference`. Both come from `API_PUBLIC_URL` in the root schema, so they are this endpoint (see the [wallet README](../wallet/README.md#2-environment-variables)).
- The link must be HTTPS, but the root `.env.schema` lets `API_PUBLIC_URL` use plain `http` to `localhost`, for dev (`http://localhost:5177/pay`).

## Charges

The [merchant app](../merchant/README.md) creates its charges here ([`routes/charges`](src/routes/charges)), with a [merchant session](#merchant-sessions). They are stored in the `charges` table: what the student is asked to pay, not the payment.

- `POST /charges` takes `amount`, in base units of `PAYMENT_TOKEN` as a string of digits (`"1200000"` is €1.20: JSON has no `bigint`), and an optional `concept`. The rules are the merchant form's, from `@repo/payments/charge`: whole cents, more than 0 and at most €100 (400 `invalid_amount`); the concept trimmed, none when blank, at most 60 characters (400 `invalid_concept`). Anything that isn't a string of 1 to 18 digits is 400 `invalid_body`. The API makes the `reference` (`createReference`); the recipient is the session's merchant, the token `PAYMENT_TOKEN`. The charge is `pending` and expires **15 minutes** after it's created (`CHARGE_TTL_MS`). It answers with the reference, the link and `expiresAt`, and logs `Charge created` with the merchant's address, the reference and the amount, never the concept.
- `GET /charges/:reference` answers `{ reference, amount, mint, concept?, status, createdAt, expiresAt, link, paidSignature?, paidAt? }` (dates in ISO). Only the merchant's own: another merchant's charge, an unknown reference or one that isn't an address are all 404 `charge_not_found`.
- `POST /charges/:reference/cancel` cancels a pending charge that hasn't expired, and answers it. Otherwise 409 `charge_not_cancellable` with its `status` (`paid`, `cancelled` or `expired`): cancelling twice is a 409 too. It's one `UPDATE … WHERE status = 'pending' AND expires_at > now`, so it never overwrites a charge marked paid at the same time; only when it changes nothing does a read say why.
- `POST /charges/:reference/payment` takes a `signature` and re-verifies it before marking the charge paid. The API reads the transaction at `finalized` with its own RPC, rebuilds the charge's request from the row (recipient, amount, mint, reference) and runs `validatePayment` (`@repo/payments`). If it pays exactly, one conditional `UPDATE … WHERE status <> 'paid'` writes `paid`, `paidSignature` and `paidAt` (the transaction's `blockTime`; now only if the RPC omits it) and answers the charge. It's idempotent: a paid charge answers at once without the RPC and keeps its first signature, even if the body names another one. A transaction that doesn't pay the charge, or that the RPC doesn't have, leaves the row untouched and still answers 200 with it (`status` says the outcome); the route logs the reason. One transaction settles at most one charge per merchant and mint: a signature that already paid another charge of the same merchant and mint answers 409 `payment_pays_another_charge` and changes nothing. A charge's own status is never a conflict: reporting a cancelled or expired charge can mark it paid. A 400 is a body without a base58 `signature`; 404 is an unknown charge, one that isn't an address, or another merchant's; 503 is the RPC failing.
- `POST /pay/:reference/payment` is the same report from a wallet session (any account that knows the reference, not only the payer) and runs the same verification. It answers the charge without `paidSignature` and `paidAt`, so a session that merely knows a reference can't learn which transaction the API credited; `status` still says the outcome. The route builds that reduced answer field by field, whatever the service returns. Its 404 is an unknown charge or one that isn't an address.
- `status` is `pending`, `paid` or `cancelled` as stored, or `expired`: a pending charge past `expiresAt`, computed when read, never stored.
- **A payment wins over `cancelled` and `expired`.** Those two are the API's own: `POST /pay/:reference` answers 409 for a cancelled or expired charge, so the API builds no new payment, but a transaction that's already signed can still land after the charge was cancelled or expired. `paid` copies the chain, so it's final: a reported payment that `validatePayment` accepts makes the charge `paid` whatever it was, and a merchant can see a charge it cancelled turn `paid`, with the money received. Only cancelling is conditional (`status = 'pending'`); marking paid is conditional only on not being paid already, so the first valid signature wins.
- The `link` is the short transaction request the QR shows, built with `encodeChargeLink`: `solana:<API_PUBLIC_URL>/pay/<reference>`, only the reference. The charge and the merchant's attested name, live, are served by `GET /pay/:reference`. It's built on every read, not stored.
- `POST /charges` is [rate-limited](#rate-limits) per merchant: it writes a row per call.

## Rate limits

The routes that cost an RPC request, a signature or a new row per call limit how often an account can call them, before doing that work. A route names its limits with the `rateLimit` macro ([`plugins/rate-limit.ts`](src/plugins/rate-limit.ts)), e.g. `{ identity: true, rateLimit: ["merchantSession", "registryReads"] }`; each is a token bucket per key ([`lib/rate-limit.ts`](src/lib/rate-limit.ts): up to `burst` calls at once, then one more every `refillMs`), with the numbers and the key (`per: "address"`, `"charge"` or `"all"`) in [`config/rate-limits.ts`](src/config/rate-limits.ts). Over the limit, the macro answers 429 `rate_limited` with `Retry-After` (seconds), before the handler runs, and logs `Rate limited` at `warn` with the address, the limit and `retryAfter`. One limit is the handler's instead: `POST /pay/:reference` spends the charge's shared build budget (`buildsPerCharge`) after checking that the payer is the session's, so a 403 answers without spending it; the route writes the same 429, `Retry-After` and log. Each route still declares the 429 in its `response`.

| Route                              | Key                   | Burst | Then one more every |
| ---------------------------------- | --------------------- | ----- | ------------------- |
| `POST /auth/session`               | address               | 20    | 3 s                 |
| `POST /auth/merchant-session`      | address               | 10    | 10 s                |
| `POST /auth/merchant-session`      | all addresses, reads  | 20    | 1 s                 |
| `GET /pay/:reference`              | the session's account | 30    | 2 s                 |
| `POST /pay/:reference`             | the session's account | 10    | 6 s                 |
| `POST /pay/:reference`             | the charge            | 20    | 30 s                |
| `POST /charges`                    | the merchant          | 30    | 2 s                 |
| `POST /charges/:reference/payment` | the merchant          | 10    | 6 s                 |
| `POST /pay/:reference/payment`     | the session's account | 10    | 6 s                 |

- **Keyed by the verified address**: the one the identity token proves (after the `identity` macro) or the session's. The macro runs in `beforeHandle`, after the `resolve` of `auth`, `identity` and `merchantAuth`, which all resolve `address`. A call that fails verification (bad token, someone else's address, invalid body) spends nothing, so nobody can lock out another person's address, and getting round a limit takes another real account. In `POST /pay/:reference` it runs before the `account_mismatch` check, so a mismatch spends the session's own limit, never the body's account's. A per-address limit on a route without a verified address fails closed (500). Not by IP: behind the dev proxy, a reverse proxy or the campus NAT the IP says little, and trusting `X-Forwarded-For` needs a deployment we don't have yet. Volumetric protection belongs to the proxy.
- **Keyed by the charge**: a stored charge's builds are limited by its reference, shared by everyone paying it (it's public by design: it's in the QR). A value that isn't an address spends nothing, since the handler answers 404 without doing any work; a route without the `reference` parameter fails closed (500). `POST /pay/:reference` checks the account's limit first and then the charge's.
- **Sized for normal use**: both apps keep the session only in memory, so every reload opens one, plus a retry on a 401 and the renewal; a merchant may log in from several devices at once. The merchant route checks its own address first, so a refused address doesn't spend the global budget, which caps registry reads at ~30 per 10 s whoever asks. The macro checks a route's limits in order and stops at the first refused one. Both answer the same 429; only the log's `limit` (`merchantSession` or `registryReads`) differs.
- **In memory, per process**: limits reset on restart, and each instance counts its own. Memory is bounded (10 000 keys; idle ones go first). With several instances, swap the limiter for a shared one.
- **Not `elysia-rate-limit`**: its hook runs before the macros' `resolve`, so it can't key by the verified address (only by IP or unverified input), and it uses a fixed window. `src/app.ts` builds the plugin from the limiters (`createRateLimiters()`) and passes it to the route features that need it, like any dependency; tests build their own.

## Database

Postgres, through [`pg`](https://node-postgres.com) and [Kysely](https://kysely.dev). It holds **requests, not money**: balances and transfers stay on-chain. When a charge is marked paid, "paid" is a copy of what was checked on-chain at `finalized`: the transaction's signature (`paid_signature`) and its block's `blockTime` (`paid_at`), not when the API saw it, so both can always be checked again without the database. Each feature adds its own tables: `charges` ([charges](#charges)) for now. Its `CHECK`s only keep each row consistent (a positive amount, a known status, a signature and a time if and only if it's paid), and the unique index `charges_one_charge_per_payment` refuses a signature that already paid another charge of the same merchant and mint; the limits that may change, such as the maximum amount, are checked in code. Nothing deletes old charges yet.

**Local Postgres**: [`compose.yaml`](compose.yaml) (Postgres 19, pinned by version and digest; Dependabot proposes each new 19.x, majors are upgraded by hand), included by the root [`compose.yaml`](../../compose.yaml), so `docker compose` works from the repo root and from here, on the same container (project `uallet`). It listens on `127.0.0.1:5433` only (5433, to leave 5432 to a Postgres installed on the machine), keeps its data in the `postgres-data` volume, and its user `uallet` has a development password (`uallet`), committed with the URL: it protects nothing outside this machine. It can keep running after `dev` stops ([Run](#run)): `aube run db:stop --filter api` (or `docker compose stop`) stops it, `docker compose down` removes the container, and both keep the data. To start over, `docker compose down --volumes`, start it again (`aube run db --filter api`, or `docker compose up --detach --wait` to get the terminal back) and run the migrations again.

**Migrations**: forward-only `.sql` files in [`migrations/`](migrations), named `YYYYMMDDHHMMSS-what-it-does.sql`: the UTC time it was written, then what it does in kebab-case. Unlike a sequence number, two branches can't pick the same one, and Kysely applies them in the order of their names, so in the order they were written. Migrating refuses a name that doesn't follow it, a timestamp that isn't a real date or two files with the same one; a test also refuses a committed one in the future. To add one:

1. Create it: `aube run db:new --filter api create charges` ([`src/lib/db/new-migration.ts`](src/lib/db/new-migration.ts)) writes `migrations/20261202143005-create-charges.sql`, named after the current UTC time, and never overwrites a file. Don't type the timestamp by hand. Write its SQL: it can hold several statements.
2. Add its tables to the `Database` type in [`src/lib/db/schema.ts`](src/lib/db/schema.ts), written by hand.
3. Apply it: `aube run db:migrate --filter api` ([`src/lib/db/migrate.ts`](src/lib/db/migrate.ts)).

Kysely's `Migrator` applies every pending file in one transaction, under a lock, and records them in `kysely_migration`; if one fails, none is applied and the command exits with 1, naming the file that failed. If the connection drops while committing, the command fails without knowing whether the commit happened: run it again, it applies only what's still pending. So a migration can't use `CREATE INDEX CONCURRENTLY`. Before each file it sets `lock_timeout` to 5 seconds for the transaction: a migration that waits longer for a table's lock fails (and so the whole run) instead of queueing every query that comes after on that table; run it again later. A file that changes it changes only itself. Never edit an applied file: Kysely compares names, not contents, so the change never runs and nothing warns. Renaming or deleting one makes it refuse to migrate, and so does a new one that sorts before one already applied (Kysely's strict order): if `main` got a newer migration while your branch was open, give yours a new timestamp before merging. CI checks both on every PR: `aube run db:check --filter api [base]` ([`src/lib/db/check-migrations.ts`](src/lib/db/check-migrations.ts), base `origin/main` by default; CI passes the PR's base branch) fails if the branch modified, renamed or deleted a migration that's on the base, or added one whose timestamp isn't newer than every migration there (the base's tip, so one merged after your branch started counts). It compares timestamps, not names: two people who run `db:new` in the same second on different machines get the same one, which Kysely refuses. It runs under Node with `APP_ENV=test` (no Infisical in CI). `main`'s ruleset requires a branch to be up to date before merging, so once another PR lands, yours has to update and pass it again: two green PRs can't merge migrations in the wrong order or with one timestamp. The server never migrates when it starts: each deploy will need its own step.

**The connection**: `createDatabase()` ([`src/lib/db/index.ts`](src/lib/db/index.ts)) builds the pool. It connects on the first query, not when created, so the tests import the app without a database. `int8` (`bigint`, `count(*)`) is read as a JS `bigint`, since amounts are base units; `numeric` is still a string. Only `src/lib/db/index.ts` imports `pg` (lint): the rest takes the `Db` it returns and queries it with Kysely. The tables' types are in [`src/lib/db/schema.ts`](src/lib/db/schema.ts), the migrator in [`src/lib/db/migrations.ts`](src/lib/db/migrations.ts).

**Repositories**: a feature that stores something gets a `src/routes/<name>/repository.ts`, a factory that takes the `Db` (`createChargesRepository(db)`). `src/app.ts` builds it from its `db` and passes it to the route feature, like any dependency; the route's tests pass an in-memory double. Like a service, it imports only types from Elysia.

**Shutdown**: on SIGINT or SIGTERM, `src/index.ts` stops the server (`app.stop()`, which lets the requests in flight finish) and then closes the pool (`closeDependencies()` from `src/app.ts`). Not an `onStop` hook: Elysia 1.4 doesn't await those.

## Code

```text
src/index.ts                     loads the env and starts listening (the only place for Bun APIs)
src/app.ts                       builds the real dependencies and composes the route features with .use(); exported without listening
src/routes/<name>/index.ts       the feature's Elysia instance: routes, validation, status codes
src/routes/<name>/model.ts       one `<Name>Model` object with the schemas (`t`) and a same-named type derived from it; the route maps them to status codes
src/routes/<name>/service.ts     business logic: plain values in, plain values or errors out
src/routes/<name>/repository.ts  the feature's queries, built from the `Db`
src/routes/<name>/testing/       its test doubles, e.g. the in-memory repository
src/plugins/                     shared Elysia behaviour (auth and merchantAuth, rateLimit, error mapping)
src/lib/                         shared clients and helpers, without HTTP (logger.ts: the logger; db/: the database)
src/lib/db/                      index.ts: the connection; schema.ts: the tables' types; migrations.ts: the migrator; migrate.ts, new-migration.ts and check-migrations.ts: the db:migrate, db:new and db:check entry points
src/config/env.ts                the env, the only module that imports varlock/env
src/config/rate-limits.ts        the routes' rate limits (applied by plugins/rate-limit.ts)
migrations/                      the database's migrations, .sql
test/                            the integration tests (test:integration), against a Postgres container; `#test/*` imports from it
```

Every feature has a `model.ts`: `index.ts` can't import `t` (lint), so its schemas live there. Add `service.ts` when it has logic: [`routes/auth`](src/routes/auth) and [`routes/pay`](src/routes/pay) have all three, [`routes/charges`](src/routes/charges) a `repository.ts` too, [`routes/health`](src/routes/health) only `index.ts` and `model.ts`. [`routes/wallet`](src/routes/wallet) and [`routes/merchant`](src/routes/merchant) have no logic of their own: `index.ts` and `model.ts`. A feature with dependencies is a factory (`authRoutes({ verifyIdToken, sessions, merchantSessions, findMerchant, limits })`): `src/app.ts` passes the real ones, tests their own.

Services don't know about HTTP: they return expected failures as values and the route maps them to a status. `verifyIdToken` returns `{ ok: false, error }`; an `Error` subclass works too:

```ts
// e.g. src/routes/refund/service.ts
export class InsufficientFunds extends Error {}

export async function buildPayment(amount: bigint) {
  if (amount > balance) return new InsufficientFunds();
  return { transaction };
}

// e.g. src/routes/refund/index.ts
.post("/", async ({ body, status }) => {
  const result = await buildPayment(body.amount);
  if (result instanceof InsufficientFunds) return status(402, "Insufficient funds");
  return result;
}, { body: PaymentModel.paymentBody, response: { 200: PaymentModel.paymentResponse } })
```

`#/` imports point to `src`. Bun 1.4 doesn't resolve `#/` in `package.json#imports` (TypeScript and Vitest do), so the alias is also in `tsconfig.json` `paths`, which Bun reads. Keep both in sync.

The package exports the types of `./app` (`src/app.ts`) for the apps' typed client, [`@repo/api-client`](../../packages/api-client/README.md): it does `import type { App } from "api/app"` and calls the API through [Eden Treaty](https://elysiajs.com/eden/treaty/overview). `./app` also exports `SessionKind`, the kinds of session, which the client maps to the endpoint that opens each. So a route's schemas and status codes are part of the apps' types: changing them can break the wallet's and the merchant app's `lint`, which is how it catches a mismatch. Keep every route's `response` schema complete, including its error statuses. The export has only a `types` condition, so nothing can import the value and pull the server into a bundle.

Elysia is **1.4**, and `@elysiajs/eden` (the `api` catalog in `aube-workspace.yaml`, used by `@repo/api-client`) must be bumped together with it: Eden peers on `elysia`. Route options go after the handler (`.get(path, handler, options)`). The committed [`elysiajs` skill](../../.agents/skills/elysiajs) describes 2.0 (and its Eden, `@elysia/eden`; we use `@elysiajs/eden` 1.4), so check the installed types where they differ.

## Logging

[pino](https://getpino.io), without an Elysia logging plugin. [`src/lib/logger.ts`](src/lib/logger.ts) creates `log`, and [`plugins/request-logging.ts`](src/plugins/request-logging.ts), mounted first in `src/app.ts`:

- Gives each request a `reqId` (a UUID) and handlers `ctx.log`, a child of `log` with that `reqId`.
- Logs one line per response, except `/health`: `{ reqId, method, path, status, responseTime }` (ms), `Request completed` at `info`, or `Request failed` at `error` with `err` for a 5xx. The path has no query string; the route logs what it needs. Validation and parse errors are 400s like any other, not `error`s.

So a handler's lines and its response's line share the `reqId`. A route feature whose handlers log `.use()`s the plugin, for the `log` type (the plugin is named, so it runs once).

```ts
// in a handler
({ log, body }) => {
  log.info({ amount: body.amount }, "building payment");
};

// in a service or at startup (no reqId)
import { log } from "#/lib/logger";
log.warn({ attempt, err: error }, "RPC call failed");
```

Pass the data as an object first and the message second, so it stays searchable as JSON. Never log secrets (keys, signatures, tokens). The server always writes JSON, one object per line, to stdout. Only `dev` pretty-prints it, through a pipe (`| pino-pretty`): a `pino-pretty` transport would run in a worker and could lose the last lines on exit. `console` is a lint error in `src`.

Log errors under `err`. `log` serializes them with `serializeError`, not pino's own serializer, which throws on frozen errors ([pinojs/pino-std-serializers#216](https://github.com/pinojs/pino-std-serializers/pull/216)): every `SolanaError` of an RPC HTTP failure is one, and the throw turned the failed request into a 500. Its test fails once pino fixes it.

The tests run with `LOG_LEVEL=silent`, so nothing is serialized there. To check what a handler logs, `spyOnRequestLogs()` ([`lib/testing/log-spy.ts`](src/lib/testing/log-spy.ts)) spies on the request's child logger: a spy on `log` misses it, since a pino child has its own methods.

## Lint

[`oxlint.config.ts`](oxlint.config.ts) extends `@repo/oxlint-config/api` ([README](../../packages/oxlint-config/README.md)), stricter than the rest of the repo:

- `suspicious` and `perf` rules are errors, and the `lint` script fails on warnings (`--deny-warnings`) and on unused `oxlint-disable` comments.
- Extra type-aware rules: no `!`, no unnecessary conditions, `strict-boolean-expressions` (numbers and strings aren't conditions: `0n` is a valid amount), exhaustive `switch`, `??` over `||`.
- No `process.env` (use `#/config/env`), no `console` (use the [logger](#logging)), no `Bun` outside `src/index.ts`, no `export default` in `src` (Bun would serve it on its own) nor in `test`.
- The folder boundaries above: shared folders can't import routes or the app, route features can't import each other, services, repositories and `src/lib` import only types from `elysia`, a route's `index.ts` doesn't import `t` (schemas go in `model.ts`), nothing imports `#/index`. `test/` follows the rules for all of `src` (no `../`, no `pg`, no `varlock`) and may import anything in it.
- `pg` only in `src/lib/db/index.ts`. `varlock` only in `src/config/env.ts` and the entry points: `src/index.ts`, `src/lib/db/migrate.ts`, `src/lib/db/new-migration.ts` and `src/lib/db/check-migrations.ts`.

`tsconfig.json` extends `@repo/typescript-config/bun.json`, which adds `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature` and others to `strict`.

To disable a rule, do it on the line, naming the rule and saying why:

```ts
// oxlint-disable-next-line no-await-in-loop -- each transfer needs the previous blockhash
```

## Tests

```sh
aube run test --filter api
```

They need no database: they are the `*.test.ts` files in `src`, the `unit` project of [`vitest.config.ts`](vitest.config.ts). The integration tests, the `integration` project, in [`test/`](test), need Docker, not the Postgres of `compose.yaml`:

```sh
aube run test:integration --filter api
```

[Vitest's UI](https://vitest.dev/guide/ui) covers both projects, in watch mode; running the integration ones needs Docker too. Pass `--project unit` (or `--project integration`) to watch only one. It opens its URL (token included) in your default browser; `BROWSER=none` opens nothing and just prints it:

```sh
aube run test:ui --filter api
```

Each script runs one project (`--project`); a bare `vitest run` would run both. The `integration` project runs its tests with [Testcontainers](https://node.testcontainers.org): its `globalSetup`, [`test/global-setup.ts`](test/global-setup.ts), starts one Postgres container for the run, with the image it reads from `compose.yaml`, and removes it at the end. Tests get their database from `createTestDatabase()` ([`test/database.ts`](test/database.ts)), which creates a new, empty one in it, so the files run in parallel; the migration tests create one per test (`beforeEach`), so none depends on what another applied. Import those helpers with `#test/*` (`package.json#imports`; only Vitest and TypeScript read it). They check that the committed migrations apply to an empty database and then have nothing to do, that a file runs all its statements, that a failing one applies nothing, that each file gets its own `lock_timeout` and one that waits longer for a lock fails, and that `int8` round-trips as `bigint`. CI runs them (the `test-integration` job), on the runner's Docker.

Testcontainers finds Docker through its socket or `DOCKER_HOST` (Turborepo passes it, `DOCKER_CONFIG`, `XDG_RUNTIME_DIR` and `TESTCONTAINERS_*` to the task). With rootless Podman, point `DOCKER_HOST` at Podman's socket and, if its cleanup container (Ryuk) can't start, set `TESTCONTAINERS_RYUK_DISABLED=true`.

Test a feature through its own instance (`health.handle(new Request(...))`) and services directly. The auth tests build `authRoutes` with their own identity tokens, signed with an ES256 key generated by jose, a local key set (`createLocalJWKSet`) instead of Web3Auth's, a fake clock and a spy on `log.info`. The pay tests fake the RPC (`getLatestBlockhash`) and check the transaction against `buildPaymentTransaction`; the stored-charge tests ([`test/pay`](test/pay)) run the route against the real repository and Postgres. The report tests fake `getTransaction` with the real devnet payments in `@repo/payments/testing/payment-fixtures`, so a valid, a failed and a wrong-amount transaction run through `validatePayment` without the RPC. The wallet tests sign their own sessions. The merchant tests fake the registry's RPC (`fetchAccount`) with attestations built by `@repo/payments/testing/merchant-attestation`, and move the clock to expire the lookup's cache. The charges tests run on an in-memory repository ([`routes/charges/testing`](src/routes/charges/testing)), with the merchant tests' fake registry. Its contract (`repository-contract.ts`), the same tests for any `ChargesRepository`, runs against it in the unit tests and against Postgres in [`test/charges`](test/charges), so the double can't drift from the real one; that file also checks the table's `CHECK`s. The rate-limit tests build the `rateLimit` plugin per app (`createRateLimiters`, with overrides; no state shared between tests), make the calls one after another (`inOrder`, [`lib/testing/in-order.ts`](src/lib/testing/in-order.ts)) and move the clock to refill them; the limiter's own tests move it too and fill it to `MAX_KEYS` to check what it forgets, and the plugin's check that it runs after the macro that resolves `address`, keys the per-charge limit by the reference, and fails closed without one. [`src/app.test.ts`](src/app.test.ts) checks that every route declares a `response` schema, and that each kind of session is refused on the other kind's routes in the composed app. Use Vitest, not `bun:test`: the tests run under Node.
