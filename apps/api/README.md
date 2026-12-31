# `api`

The backend: an [Elysia](https://elysiajs.com) server on [Bun](https://bun.com).
It checks university emails with [codes](#accounts-and-email-codes),
[creates students' wallets](#creating-a-students-wallet), opens
[sessions](#sessions) for the wallet, students and registered merchants, stores
merchants' charges in Postgres, builds and sponsors (signs as fee payer) the
payment transactions the wallet signs, and re-verifies reported payments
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

- `API_SESSION_KEY` signs the wallet's and merchants' sessions and the email
  proofs: 32 random bytes in base64url without padding
  (`openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`). Changing it ends all
  of those, not [students' sessions](#student-sessions). One per environment.
- `WEB3AUTH_CLIENT_ID` is the wallet's: identity tokens must carry it as
  audience.
- `SOLANA_RPC_URL` must be the registry's cluster (devnet).
- `API_PUBLIC_URL` is where charge links point (`/pay`): HTTPS, except
  `localhost` in dev. On HTTPS, a student's session cookie is `Secure`.
- `FEE_PAYER_KEYPAIR` is the university's fee payer, a `solana-keygen` JSON
  array (sensitive). Create it with
  `solana-keygen new --no-bip39-passphrase -o fee-payer.json`, fund it with
  `solana airdrop 2 <address> -u devnet` (or
  [faucet.solana.com](https://faucet.solana.com)), put the file's content in
  Infisical and delete the file. One per environment.
- `DATABASE_URL` defaults to the local Postgres below.
- `EMAIL_ENCRYPTION_KEY`, `EMAIL_LOOKUP_KEY` and `STUDENT_WALLET_SECRET`: 32
  random bytes each, made like `API_SESSION_KEY`, one per environment
  ([why three](#accounts-and-email-codes)). Unlike the session key they **need a
  backup** and can't be changed: a new encryption key can't read the stored
  emails, a new lookup key can't find their accounts, and a new wallet secret
  changes every student's address.
- `SMTP_URL` defaults to the local Mailpit below; `EMAIL_FROM` is the sender.
  Production changes those two (#54), no code.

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

The `db` task also starts [Mailpit](https://mailpit.axllent.org), which catches
every email the API sends: read them on <http://127.0.0.1:8025>. None leaves the
computer.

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

## Accounts and email codes

The first step of signing up, changing phones and recovering a wallet (#52): the
student proves they read their university email. The wallet's
[sign-up](../wallet/README.md#signing-up) calls it, behind a setting. The second
step is [creating the wallet](#creating-a-students-wallet).

- `POST /accounts/email-codes` `{ email, locale }` sends a 6-digit code that
  expires in 10 minutes and replaces any earlier one. Only `@inlumine.ual.es`
  and `@ual.es` ([`@repo/accounts`](../../packages/accounts/README.md), shared
  with the wallet), trimmed and lowercased: 400 `invalid_email` otherwise. It
  answers the same whether the email has an account or not; 503
  `email_unavailable` if the SMTP server refuses it. The email is in `locale`,
  the language the app is in (`LOCALES` of
  [`@repo/i18n`](../../packages/i18n/README.md)): required, and never stored.
  Its texts are in `lib/email/code-email.ts`, not in Paraglide: one email
  doesn't justify compiling the apps' catalog here.
- `POST /accounts/email-codes/check` `{ email, code }` allows 5 checks per code,
  the right one included (`wrong_code`, then `code_out_of_checks`); an expired,
  used or replaced code is `code_expired`. The right code is used up, finds the
  email's account or creates it (one per email, even for two checks at once),
  and answers an **email proof**: an HS256 JWT with the session key, audience
  `uallet-email`, `sub` = account number, 15 minutes. It never passes for a
  session, nor a session for it.
- Codes are deleted when used, and expired ones by the [cleanup job](#database).

What the database keeps, so that whoever steals only it can't tell whose an
account is (the keys live outside it):

- **The email**: AES-256-GCM with `EMAIL_ENCRYPTION_KEY` (a version byte and the
  row's HMAC as associated data, so it doesn't decrypt in another row), and an
  HMAC-SHA256 with `EMAIL_LOOKUP_KEY` that finds the account and keeps it
  unique. A plain hash isn't enough: university emails are easy to guess.
- **The code**: an HMAC with the same key, bound to its email. A plain hash of
  six digits is a million guesses away.
- **The account number**: a random UUID, never a sequence: wallets are created
  on-chain in the order accounts are, and a sequence would match them. The day
  it was created, never the time; for the same reason no log line says when an
  account was created, nor carries an email, a code or an account number.
- **No wallet address.** It's worked out
  ([`lib/wallet-address.ts`](src/lib/wallet-address.ts)): the Swig id is
  `HMAC-SHA256(STUDENT_WALLET_SECRET, number's 16 bytes ‖ wallet number as u32 BE)`,
  and the address follows from it. A test pins those bytes: changing them
  changes every address.

## Creating a student's wallet

The step after the email code, also called by the wallet's sign-up. Why it works
this way: [architecture](../../docs/architecture.md#creating-a-students-wallet).
Both routes take the email proof (`Authorization: Bearer`, never a session: 401
`invalid_proof`) and are limited per account. Bytes are base64url without
padding, and the slot a decimal string.

- `GET /accounts/wallet` → `{ config, feePayer, slot }`, what the app needs to
  have the passkey sign (`signGuardian` of
  [`@repo/payments`](../../packages/payments/README.md#a-students-swig-wallet)).
  409 `wallet_exists`.
- `POST /accounts/wallet`
  `{ credentialId, publicKey, slot, assertion: { authenticatorData, clientDataJson, signature } }`
  (the signature as `readPasskeyAssertion` gives it) → `{ address }`, the
  wallet's, and the cookie of a [student session](#student-sessions). 400
  `invalid_body`, `invalid_passkey`, `invalid_signature` (also without
  fingerprint, face or PIN) or `signature_expired` (sign again with a new slot);
  409 `wallet_exists` or `passkey_in_use`; 429 `daily_limit_reached`; 503
  `rpc_unavailable`, `sponsor_unavailable` or `not_confirmed`.

**One transaction** creates the wallet and names its guardian, paid and signed
by the fee payer. The service
([`routes/accounts/wallet-service.ts`](src/routes/accounts/wallet-service.ts))
checks everything first, saves the passkey's row, counts the creation, signs and
sends. If it isn't confirmed, it reads the chain once more before answering.

- **Repeating a `POST` is safe.** If the wallet is there, the same body opens a
  session while its signature is fresh; if not, it's built again with a new
  blockhash. The signature is public on-chain, so whoever controls the email can
  replay it for a session in that window (about 8 minutes): afterwards it's
  `wallet_exists`, and the student [logs in](#student-sessions) with the
  passkey. It must name a credential already saved, so a replay can't replace
  the student's.
- **One creation at a time per account**, in each process: a second request
  waits and finds the wallet. Otherwise both would be sent, and the fee payer
  would pay for the one Swig refuses.
- **`passkeys`** holds only the credential id and the account: the public key is
  on-chain, and leads to the wallet. A row is written before sending, so a
  wallet that lands always has its credential; once confirmed, the account's
  others are deleted.
- **Daily cap** ([`config/wallets.ts`](src/config/wallets.ts)): 200 wallets per
  UTC day, counted right before signing (a creation that then fails still
  counts). 429 with `Retry-After` until the next day, and a warning at 160.
- **The guardian**: only its address is in `@repo/payments/config`. Its
  development key is a file outside the repo,
  `~/.config/uallet/guardian-devnet.json`, which the API never reads and #109
  will use.
- **Logs** never carry anything that leads to a student: no address, key,
  credential id or signature, nor the RPC's or Postgres' messages. An unexpected
  failure is just thrown: `log` leaves those out of [every error](#code).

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

### Student sessions

A student with a passkey wallet logs in by signing with the passkey
([`routes/accounts/session-service.ts`](src/routes/accounts/session-service.ts)).
The wallet app uses it behind `VITE_PASSKEY_WALLET`
([its README](../wallet/README.md#logging-in-with-the-passkey)). Bytes are
base64url without padding.

- `POST /accounts/challenges` → `{ nonce, expiresAt }`: 32 random bytes, usable
  once, for 5 minutes.
- `POST /accounts/session`
  `{ credentialId, nonce, assertion: { authenticatorData, clientDataJson, signature } }`
  → `{ address, email }` and the cookie. In the order checked: 400
  `invalid_body` or `challenge_expired` (used, expired or never given: ask for
  another); 404 `unknown_passkey`; 429 `rate_limited`; 503 `rpc_unavailable`;
  409 `no_wallet`; 400 `invalid_signature` (not the wallet's passkey, or without
  fingerprint, face or PIN).
- `GET /accounts/session` → `{ address, email }`, without reading the chain. 401
  `invalid_session`; 429 `rate_limited`.
- `DELETE /accounts/session` → `{ ok: true }` and clears the cookie, with or
  without a session.

**What the passkey signs** is `uallet:login:v1:<nonce>`, built by the app with
`loginChallenge` ([`@repo/accounts`](../../packages/accounts/README.md)): the
API only gives the nonce, so a compromised one can't have a payment signed as a
login. A payment's challenge, like the guardian's, is a 32-byte hash and this
text is longer, so neither signature passes for the other.

**The public key** isn't stored: the API reads it from the student's wallet on
Solana, so only the passkey the wallet has there logs in. The challenge is used
up last, after that read and the signature check: after a 503 the app sends the
same signature again.

**The cookie** is `__Host-uallet-student` when `API_PUBLIC_URL` is HTTPS, else
`uallet-student` (Safari refuses `Secure` cookies on `http://localhost`):
`HttpOnly`, `SameSite=Strict`, `Path=/`, `Max-Age` 30 days, and `Secure` on
HTTPS. A cookie rather than `localStorage`, so that no script in the page can
read the token. The API must be served under the wallet's own origin, as Vite's
`/api` proxy does in dev: it sends no CORS headers.

- **30 days since the last use**
  ([`config/sessions.ts`](src/config/sessions.ts)): each `GET /accounts/session`
  counts them again and renews the cookie. The database keeps the last day,
  never the time, so at most one write a day.
- **Ending one:** logging out ends only that session. Logging in or creating the
  wallet with another passkey ends all the sessions of the account's other
  passkeys. Deleting a passkey's row, or its account, ends that passkey's.
- **A session never moves money:** `GET /accounts/session` and
  [deleting the account](#deleting-the-account), which also needs the passkey,
  are all that take it, and a Swig payment needs the passkey's signature.

### Deleting the account

A student deletes their account with a session **and** their passkey, only with
nothing in the wallet
([`routes/accounts/deletion-service.ts`](src/routes/accounts/deletion-service.ts)).

- `POST /accounts/deletion`
  `{ nonce, assertion: { authenticatorData, clientDataJson, signature } }` →
  `{ ok: true }` and clears the cookie. A `POST`, as proxies may drop the body
  of a `DELETE`. No credential id: the key is the one the wallet has on-chain.
  The nonce is from `POST /accounts/challenges`, and the passkey signs
  `uallet:delete:v1:<nonce>` (`deleteAccountChallenge`), so a login's signature
  deletes nothing, nor this one logs in.
- In the order checked: 400 `invalid_body`; 401 `invalid_session` (no session);
  429 `rate_limited`; 400 `challenge_expired`; 401 `invalid_session` (the
  account is gone); 503 `rpc_unavailable`; 409 `no_wallet`; 400
  `invalid_signature` (not the wallet's passkey, or without fingerprint, face or
  PIN); 503 `rpc_unavailable` or 409 `balance_not_zero`.
- **The balance** is `PAYMENT_TOKEN`'s in the wallet's associated token account,
  at `confirmed`, read after the signature so it's as late as possible. No
  account is zero; one that isn't the wallet's token account is a 500, never
  zero. The challenge is used up only after it, so after a 503 or a 409 the same
  signature works.
- **Erased**, in one transaction: the account (the encrypted email, its HMAC and
  number), its passkey's row, every session and the email's pending code. No
  other table says whose anything is: charges name no payer. An email proof
  still alive opens nothing, and signing up again with the same email gives
  another account, so another wallet.
- **Stays:** the wallet and its payments, on Solana, and the passkey, on the
  student's device.

Known limits:

- Money that arrives between the balance read and the deletion stays in a wallet
  with no account, out of reach.
- Only `PAYMENT_TOKEN` is checked: other tokens, or SOL sent by hand, are lost.
- Deleting and signing up again costs the fee payer a new wallet each time,
  bounded by the email code limits and the daily cap of wallets.
- A student who never finished the sign-up can't log in, so can't delete their
  (encrypted) email.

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
- **The fee payer** pays fees (10,000 lamports per payment) and the rent of each
  [new wallet](#creating-a-students-wallet) (~0.0022 SOL). A job
  ([`lib/fee-payer-balance.ts`](src/lib/fee-payer-balance.ts)) reads its balance
  at start and every 10 minutes and warns below 0.5 SOL (more than a day of
  wallets): top it up by sending SOL to its address.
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

- Keyed by the **verified** address (or, with `per: "account"`, the account of
  an email proof or a student's session), never by IP or unverified input: a
  failed verification spends nothing. A limit on a route without its key fails
  closed (500).
- `POST /pay/:reference` also spends a per-charge budget (`buildsPerCharge`,
  after checking the payer) and the global `sponsoredPayments` (60/min, after
  every cheaper check). Anyone with a reference can spend its budget, and many
  accounts can exhaust the global one until access is limited to university
  members.
- `POST /auth/merchant-session` also has a global bucket on registry reads.
- **Logins** (`studentLogin`, per account) are spent in the service
  (`createLoginBudget`): the account is only known once the passkey's credential
  id is found. That's before the signature is checked, so a failed login spends
  it too.
- `POST /accounts/challenges` has one bucket for everybody (`challenges`), and
  `GET /accounts/session` one per account (`studentSession`).
  `DELETE /accounts/session` has none: it only deletes a row.
  `POST /accounts/deletion` has one per account (`accountDeletion`).
- **Email codes are also spent in the service**: there's no verified address
  before the code, so it spends their buckets once the email is valid
  (`createEmailCodeBudget`): one code a minute and 5 an hour per email (keyed by
  its HMAC; 25 guesses an hour at most), 60 a minute for everybody, and 120 code
  checks a minute for everybody. The macro refuses a per-email limit.
- In memory, per process: several instances would need a shared store.
  Volumetric protection belongs to a reverse proxy.
- Not `elysia-rate-limit`: its hook runs before the macros' `resolve`, so it can
  only key by IP.

## Database

Postgres through [`pg`](https://node-postgres.com) and
[Kysely](https://kysely.dev). `CHECK`s keep rows consistent; limits that may
change (the maximum amount, a code's checks) are checked in code. `int8` is read
as `bigint`; `numeric` and `date` stay strings (pg's `Date` for a `date` is
midnight in the process' time zone). Nothing deletes old charges yet.

[Student sessions](#student-sessions) use two tables:

- `sessions`: the SHA-256 of the token, the passkey's credential id and the last
  day it works. Deleting the passkey's row deletes them (cascade).
- `challenges`: the SHA-256 of the nonce and when it expires.

One job deletes expired email codes, challenges and sessions, at start and every
10 minutes (`EXPIRED_CLEANUP_PATTERN` in
[`config/cleanup.ts`](src/config/cleanup.ts)).

**Local Postgres**: [`compose.yaml`](compose.yaml) (Postgres 19 and Mailpit
pinned by digest), on `127.0.0.1:5433`, data in the `postgres-data` volume. To
start over: `docker compose down --volumes`, `aube run db --filter api`, migrate
again.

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
`repository.ts`. On SIGINT/SIGTERM, `src/index.ts` stops the jobs and the
server, then closes the pool (Elysia 1.4 doesn't await `onStop` hooks).

## Code

Layers and boundaries are enforced by
[`@repo/oxlint-config/api`](../../packages/oxlint-config/README.md):
`src/routes/<name>/{index,model,service,repository}.ts`, shared
`config`/`lib`/`plugins`, composed in `src/app.ts`, started in `src/index.ts`.
When a feature's service grows too big, split it in the same folder into one
`<use-case>-service.ts` each, as in `routes/accounts`, with a test file per use
case. Helpers that several of them share go in the feature's own `lib/`, and
move to `src/lib` when another feature needs them. A part becomes a feature
inside the feature only when it has its own tables, repository and routes, and
shares no transaction with the rest. Only `index.ts` and `model.ts` import
Elysia.

Services return expected failures as values and the route maps them to
`status()`:

```ts
// service.ts
export type BuildPaymentResult =
  | { ok: true; transaction: string }
  | { ok: false; error: "insufficient_funds" };
export async function buildPayment(amount: bigint): Promise<BuildPaymentResult> {
  if (amount > balance) return { ok: false, error: "insufficient_funds" };
  return { ok: true, transaction };
}
// index.ts
.post("/", async ({ body, status }) => {
  const result = await buildPayment(body.amount);
  if (!result.ok) return status(402, { error: result.error });
  return { transaction: result.transaction };
}, { body: PaymentModel.paymentBody, response: { 200: PaymentModel.paymentResponse, 402: PaymentModel.insufficientFunds } })
```

- Unexpected failures are thrown. The `errorResponses` plugin answers them 500
  `internal_error`, because Elysia would send the error's message; the request
  log keeps the error.
- A feature with dependencies is a factory (`authRoutes({ verifyIdToken, … })`):
  `src/app.ts` passes the real ones, tests their own.
- A job is a `cron` (`@elysiajs/cron`) in `src/index.ts`, never in `src/app.ts`:
  it starts on `.use()`, and tests import the app. It also runs when the API
  starts. Give it `protect: true`, so it never overlaps itself. It handles its
  own errors. Every instance of the API runs it, so running it twice must do no
  harm.
- `#/` is in both `package.json#imports` and `tsconfig.json` `paths` (Bun 1.4
  doesn't resolve the former): keep them in sync.
- `./app` exports only types, for `@repo/api-client`: keep every route's
  `response` complete, errors included.
- Elysia is **1.4** (route options after the handler); the
  [`elysiajs` skill](../../.agents/skills/elysiajs) describes 2.0.
- Log with `log` from `#/lib/logger` ([pino](https://getpino.io)) or `ctx.log`
  (carries `reqId`), data first, message second, errors under `err`; never
  `console`, never secrets. `log` writes only an error's type, name, code, RPC
  HTTP status and stack frames, and its causes' (`serializeError`): never its
  message or other properties, which can carry a row's values or addresses. What
  a message would say and is safe goes in the data or in the log's own message.
- Strict lint: warnings and unused disable comments fail. Disable a rule only on
  the line, naming it and why
  (`// oxlint-disable-next-line no-await-in-loop -- each transfer needs the previous blockhash`).

## Tests

`test` needs no database; `test:integration` runs `test/` on a Testcontainers
Postgres and Mailpit, with `compose.yaml`'s images
([`test/global-setup.ts`](test/global-setup.ts): one container each per run, a
database per file from `createTestDatabase()` or `createMigratedTestDatabase()`;
[`test/mailpit.ts`](test/mailpit.ts) reads the codes sent, so use a new email
per test).

- Test a feature through its own instance (`health.handle(new Request(...))`)
  and services directly. Vitest, not `bun:test`.
- The in-memory `ChargesRepository` and `AccountsRepository` run the same
  contract (`repository-contract.ts`) as Postgres. Unit tests send email with
  `createEmailOutbox()` ([`lib/testing/`](src/lib/testing)).
- With rootless Podman, point `DOCKER_HOST` at its socket and, if Ryuk can't
  start, set `TESTCONTAINERS_RYUK_DISABLED=true`.
- Assert logs with `spyOnRequestLogs()`
  ([`lib/testing/log-spy.ts`](src/lib/testing/log-spy.ts)): a spy on `log`
  misses the request's child logger.
- Fixtures: `@repo/payments/testing/payment-fixtures` (real devnet payments) and
  `testing/merchant-attestation`.
