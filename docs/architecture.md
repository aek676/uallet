# Architecture

What the project is for: [overview.md](overview.md). This document covers how
it's built and why. Per-app details (setup, routes, measurements, known issues)
stay in each README; this links to them instead of repeating them.

## System context

Both apps are static single-page apps. `apps/api` (Elysia on Bun) authenticates
wallet users and registered merchants (see [API sessions](#api-sessions)) and builds the payment
transactions the wallet signs: the merchant's QR is a Solana Pay transaction
request to it. It has a Postgres database for requests (not money): merchants
create their charges through it (`POST /charges`) and read them back
(`GET /charges/:reference`), and it serves each charge to the payer as a short
link, `<API_PUBLIC_URL>/pay/<reference>`. Both apps report a payment they found
to it, and it re-verifies it on-chain before marking the charge paid. It will
sponsor the wallet's transaction fees.

```mermaid
flowchart LR
  subgraph Student device
    W[wallet app]
  end
  subgraph Merchant device
    M[merchant app]
  end
  W -- session, GET/POST /pay/:reference, report payment --> API[api]
  M -- merchant session, GET /merchant/me, POST/GET /charges, report payment --> API
  API -- latest blockhash, registry --> R
  API --> DB[(Postgres)]
  W -- sign --> A[Web3Auth<br/>embedded wallet]
  M -- login --> A
  W -- send tx, balances --> R[(Solana RPC + WebSocket)]
  M -- watch, fetch, validate --> R
  M -. "QR: solana: charge link" .-> W
```

The QR code is the only channel between the apps: the merchant shows a Solana Pay
link, the wallet reads it. Neither app calls the other. The merchant app calls
the API for its session, its charges and the merchant's name.

## Monorepo

The dependency graph comes from the workspace manifests. Ask Turborepo for it
instead of trusting a drawing:

```sh
aube exec turbo ls                    # every workspace and its path
aube exec turbo ls wallet             # what one workspace depends on, and its tasks
aube exec turbo run transit --graph   # the whole graph, as Graphviz DOT
```

| Workspace                    | Owns                                                                        |
| ---------------------------- | --------------------------------------------------------------------------- |
| `apps/wallet`                | Login, balances, scanning or pasting a link, paying, payment metrics.       |
| `apps/merchant`              | The charge form, the QR, detecting and validating the payment.              |
| `apps/api`                   | Wallet and merchant sessions, building the payment transaction of a charge. |
| `tools/registry`             | Commands to register merchants on-chain (the merchant registry).            |
| `packages/api-client`        | The apps' typed API client and API sessions (wallet or merchant kind).      |
| `packages/embedded-wallet`   | The apps' embedded wallet behind one interface, an adapter per provider.    |
| `packages/payments`          | Token config, amounts, Solana Pay links, payment transactions, validation.  |
| `packages/i18n`              | English and Spanish texts as one Paraglide project; each app compiles it.   |
| `packages/ui`                | shadcn/ui components on Base UI, Tailwind v4 tokens.                        |
| `packages/oxlint-config`     | Shared lint rules, including the app layer boundaries.                      |
| `packages/typescript-config` | Shared `tsconfig` bases.                                                    |

Packages have no build step: apps import their TypeScript source through
`exports` (`@repo/payments/<module>`, `@repo/ui/components/<name>`).

### Inside an app

`wallet` and `merchant` follow bulletproof-react, enforced by lint
(`@repo/oxlint-config/react-app`):

```text
src/app        routes, router, providers   (can import everything)
src/features   one folder per feature       (can't import other features or app)
src/{components,config,hooks,lib,stores,utils,types}   shared (can't import features)
```

Screens are composed in `src/app/routes`.

`api` has its own layers, also enforced by lint (`@repo/oxlint-config/api`):

```text
src/index.ts       starts the server (the only place for Bun APIs)
src/app.ts         composes the route features
src/routes/<name>  one folder per feature: index (routes), model (schemas), service (logic)
src/{config,lib,plugins}   shared (can't import routes or the app)
```

Services and `src/lib` don't import Elysia values: they return errors and the
route maps them to HTTP statuses.

## Payment flow

```mermaid
sequenceDiagram
  participant M as Merchant app
  participant A as API
  participant DB as Postgres
  participant W as Wallet app
  participant R as Solana RPC
  M->>A: POST /charges { amount, concept } (merchant session)
  A->>DB: insert the charge (pending, 15 min)
  A-->>M: { reference, link, expiresAt }
  M->>W: QR (solana:https%3A…%2Fpay%2F<reference>)
  W->>A: GET /pay/:reference (session)
  A->>DB: findByReference
  A-->>W: the charge
  W->>R: getAccountInfo(merchant's attestation, confirmed)
  R-->>W: its verified name
  W->>A: POST /pay/:reference { account } (session)
  A->>DB: findByReference
  A->>A: pending and not expired? else 409 charge_not_payable
  A->>R: getLatestBlockhash
  A-->>W: { transaction }
  W->>R: getLatestBlockhash (alongside the POST)
  W->>W: build the same tx, compare bytes, rebuild with own blockhash, sign (Web3Auth)
  W->>R: send v0 tx, wait for confirmed
  W->>A: POST /pay/:reference/payment { signature } (best effort)
  A->>R: getTransaction (finalized)
  A->>A: validatePayment against the stored charge
  A->>DB: mark paid (conditional UPDATE)
  R-->>M: logsSubscribe notification (confirmed)
  M->>R: every 1 s: getSignaturesForAddress(reference)
  M->>R: getTransaction (finalized)
  M->>M: validatePayment
  M->>A: POST /charges/:reference/payment { signature } (merchant session)
  A->>A: already paid, or mark paid (idempotent)
  A-->>M: the charge, paid
  M->>M: show Paid
```

1. **Charge.** The merchant app posts the amount and optional concept to
   `POST /charges` with its merchant session. The API makes a new `reference`,
   stores the charge as pending for 15 minutes and answers with the reference
   and its short link. The merchant's page URL (`/charges/<reference>`) names
   only the reference: the charge, the recipient and the label come from the
   API and the logged-in merchant, so editing that URL can't redirect the
   payment.
2. **Pay.** The wallet checks the link (`createPaymentLinkSchema`): a short
   link to our endpoint. It loads the charge with `GET /pay/:reference` and
   reads the merchant's attestation from its own RPC (`getAccountInfo`,
   `confirmed`), so the `label` the API serves is never shown. On **Pay** it
   asks the API for the transaction (`POST /pay/:reference`, with the session
   and `{ account }`; it never fetches the link's own URL). The API checks that
   the charge is pending and not expired (409 `charge_not_payable` otherwise),
   reads the latest blockhash and builds it with `buildPaymentTransaction`: v0,
   the payer as fee payer, the recipient's token account created if needed
   (idempotent), then `TransferChecked` last, with the reference appended as a
   read-only account. Nothing is written: a retry while the charge is pending
   rebuilds the same transfer, and `paid` remains the API's copy of the chain,
   written when a payment is reported. The
   wallet builds the same transaction with the API's blockhash and goes on only
   if the bytes match. As Solana Pay asks of an unsigned transaction, it then
   sets the latest blockhash, which it read from its own RPC alongside the
   `POST`, signs, sends it and waits for `confirmed`. A payment is never retried
   automatically: only the payer decides, once they know how the last one ended.
3. **Detect.** `waitForPayment` listens to `logsSubscribe` for the reference
   (fast path) and, in parallel, asks the RPC every second for transactions that
   mention it. The second one is always on: it covers dropped notifications and
   finds payments that landed before the subscription was ready. A simulated
   transaction (all-zero signature) is ignored.
4. **Validate.** The transaction is fetched at `finalized` and checked by
   `validatePayment`: it succeeded, it includes the reference, and the
   recipient's token accounts received exactly the amount. Anything else is
   ignored and the charge keeps waiting.
5. **Record.** The merchant reports the validated signature to
   `POST /charges/:reference/payment`, with its merchant session. The API
   doesn't trust the report: it reads the transaction again at `finalized` with
   its own RPC, rebuilds the charge's request from the row and runs
   `validatePayment`. If it pays exactly, one conditional `UPDATE` marks the
   charge paid with the signature and the transaction's `blockTime`; the first
   valid signature wins, so reporting again changes nothing. One transaction
   settles at most one charge per merchant and mint: a partial unique index
   decides it in that same `UPDATE`, so a signature that already paid another
   charge of that merchant and mint answers 409 `payment_pays_another_charge`
   and changes nothing: the merchant's screen ignores that transaction and
   keeps waiting. Any other status (cancelled, expired) becomes paid too:
   the chain wins. The wallet reports its `confirmed` payment to
   `POST /pay/:reference/payment` too, best effort, so a report usually arrives
   before the merchant's; whoever reports first marks it, and the other one
   finds it already paid.

## API sessions

The wallet proves who the user is to `apps/api` with the MetaMask Embedded
Wallets (Web3Auth) identity token, and gets a session of ours in exchange:

```mermaid
sequenceDiagram
  participant W as Wallet app
  participant A as API
  participant J as Web3Auth JWKS
  W->>W: web3Auth.getAuthTokenInfo() → idToken
  W->>A: POST /auth/session (Bearer idToken, { address })
  A->>J: signing keys (cached)
  A->>A: verify ES256, iss, aud = client ID, exp; address ∈ ed25519 wallets
  A-->>W: { token, expiresAt } (HS256, sub = address, 1 h)
  W->>A: later requests: Bearer token
```

- The identity token is ES256, issuer `web3auth.io`, keys at
  `https://api.web3auth.io/citadel-service/.well-known/jwks.json`. Web3Auth's
  docs (`api-auth.web3auth.io`) are outdated for the v11 SDK.
- Every Web3Auth project shares those keys: the audience (our client ID) is
  what makes a token ours.
- The token's `wallets` claim carries the user's ed25519 public keys, i.e. its
  Solana addresses, so the address the wallet claims is checked against it
  with no signature from the wallet.
- The wallet's address is the token's `web3auth_app_key` ed25519 entry (seen
  in a live login).
- The identity token lasts 24 hours from login and the SDK doesn't refresh
  it, hence our own session. Once it expires, the user has to log in again to
  get a new session. The wallet keeps it in memory. The API signs sessions
  with `API_SESSION_KEY` (Infisical), so they survive restarts and every
  instance accepts them; changing the key ends them all.
- `POST /auth/session` is rate-limited per verified address (20 at once, one
  more every 3 s), loose enough for reloads and a retry on a 401.

The apps call the API through `@repo/api-client`: an Eden Treaty client typed
from the API's `App` type (a type-only import, so no server code reaches a
bundle) and the session cache, built per app with its kind of session. It
sends the session as bearer and, on a 401, opens a new one and retries once;
a 403 (a merchant no longer registered) is never retried. A route change in
the API shows up as a type error in the apps.

### Merchant sessions

The merchant app logs in with **the same Web3Auth project** as the
wallet: one client ID, since a second project isn't worth it before the move
to a smart wallet. So the identity token can't tell a merchant from a
student, and a person has the same address in both apps. The registry is
what makes a merchant:

```mermaid
sequenceDiagram
  participant M as Merchant app
  participant A as API
  participant R as Solana RPC
  M->>A: POST /auth/merchant-session (Bearer idToken, { address })
  A->>A: verify the identity token, as for the wallet
  A->>R: the address's attestation (uncached)
  A->>A: readMerchantAttestation
  A-->>M: { token, expiresAt } (merchant kind, 12 h), or 403 not_a_merchant
  M->>A: GET /merchant/me (Bearer token): registry checked again, cached 60 s
```

- Two kinds of session, one key: wallet sessions (audience `uallet-wallet`, 1 h)
  and merchant sessions (`uallet-merchant`, 12 h). A token of one kind never
  verifies as the other, so a student session can't create charges and a
  merchant session can't get a payment built.
- Merchant routes (`merchantAuth`) check the registry on every request through
  a 60-second cache: a removed merchant loses access within a minute, with a
  403 rather than a 401 so the app doesn't open a new session.
- The RPC down means 503: no session from stale data.
- Every call reads the registry, so the route is rate-limited before that read:
  per verified address (10 at once, one more every 10 s) and for all addresses
  together (20 at once, one per second). Over either, 429 `rate_limited`.
- The identity check is one injected function, the only piece the smart
  wallet replaces. Merchants will need registering again then: the registry
  attests addresses, and theirs change.

Details: the [api](../apps/api/README.md#sessions) and
[wallet](../apps/wallet/README.md#api) READMEs.

## Design decisions

| Decision                                                                                           | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The `reference` correlates a charge with its payment.                                              | It needs no database and no shared state: the chain is the lookup table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| The QR is a transaction request; the API builds the transaction.                                   | It's what lets the API sponsor the fee later: it has to build, check and sign the transaction it pays for. The QR names only the stored charge's reference and the API serves the charge, so editing the QR can't change what's paid.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| The API's Postgres stores requests, not money.                                                     | Balances and transfers stay on-chain. "Paid" is a copy of what was checked at `finalized`, with its signature, so it can be checked again without the database.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| A stored charge expires after 15 minutes.                                                          | Enough to scan and pay. A cancelled or expired stored charge gets no new build: `POST /pay/:reference` answers 409, though a build already in flight can still return a transaction. Only a transaction built before it expired can still land: the wallet may sign it after. Expired is computed, not stored. Cancelling is one conditional `UPDATE`: it never overwrites a payment.                                                                                                                                                                                                                                                                                   |
| A payment found on-chain makes a charge paid, even a cancelled or expired one.                     | Cancelling and expiring only stop the API (it builds no transaction for a charge that isn't pending); a transaction that's already signed can still land, and then the merchant has the money. Both apps report the signature and the API re-verifies it at `finalized`; one conditional `UPDATE` copies the chain, so it wins and is final. The first valid signature wins: a later report never overwrites it. One transaction settles at most one charge per merchant and mint (a partial unique index on the paid signature), so reusing its signature for a second charge of that merchant and mint answers 409 `payment_pays_another_charge` and changes nothing. |
| The wallet rebuilds the API's transaction and compares the bytes before signing.                   | Web3Auth signs without asking: this is the check that the API (or whoever answers in its place) only gets this payment signed. API and wallet must build payments the same way.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| The wallet verifies the merchant on-chain before paying.                                           | The registry is on-chain and public, so the wallet reads the attestation from its own RPC instead of trusting the API's `label`: a compromised API can't invent a merchant or a name. It reads it when the charge loads and fails closed: without a valid attestation, nothing reaches the confirmation.                                                                                                                                                                                                                                                                                                                                                                |
| The wallet only pays links to `VITE_PAYMENT_REQUEST_URL`, and calls its own API.                   | The session never goes to a host from a QR, and a charge always means the same thing. Solana Pay would `POST` to the link's URL: both come from `API_PUBLIC_URL`, so they're the same.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Announce at `confirmed`, validate at `finalized`.                                                  | Measured on devnet: both notify at the same time, `finalized` loses more notifications, and a transaction is fetchable at `finalized` right away. "Paid" then can't be reverted.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Validate by token balance change, not by decoding the instruction.                                 | It works with any transaction shape, including a smart wallet's CPI, which prepares the move to a smart wallet. On-chain data is untrusted: everything is compared with the request.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| The apps reach the embedded wallet only through `@repo/embedded-wallet`.                           | Changing provider (the smart wallet, #52) means one folder in the package and one file per app, not the screens. Lint keeps each SDK in its adapter folder. The adapter is imported statically: loading it lazily delayed every screen.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `PAYMENT_TOKEN` instead of `EURC` in the apps.                                                     | Swapping to the campus Token-2022 token is a one-line change. The token's program is carried with it: never assume the classic Token program.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| The URL names the reference (merchant) and the payment link (wallet); the charge lives in the API. | A reload shows the same charge or confirmation and keeps watching. Apps hold only what the URL can't: the charge, its amount and its status are the API's.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| No automatic payment retry.                                                                        | A signed transaction may have landed: paying again could charge twice.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Sent payments and metrics stay on the device (`localStorage`, last 50).                            | The API keeps no payments; the wallet also uses it to recognise payments it already sent.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Env values are validated at build time (Varlock) and end up in the bundle.                         | A bad config fails `dev` and `build`, not a payment. Nothing secret goes in `VITE_*`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

## Merchant registry

Being a merchant means having an attestation from the university on the
Solana Attestation Service (SAS): one per merchant, under the university's
credential and the `merchant` schema, with the merchant's name. Its address is
a PDA of the credential, the schema and the merchant's address, so anyone can
find it from the address alone. `tools/registry` writes them (`merchant:add`,
`merchant:remove`), signed by the credential's authority;
`@repo/payments/merchant-registry` reads them.

It's on-chain, not in the API's database, because the entries are few,
public, rarely changed and written by one authority: the wallet will check a
merchant against the chain itself, so a compromised API can't invent a
merchant or a name. Registering also creates the merchant's token account for
`PAYMENT_TOKEN`, so the sponsored fee payer never creates accounts.

The API reads it to open merchant sessions (see
[Merchant sessions](#merchant-sessions)): the merchant app logs in, and charges
for its account with the name of its attestation. The wallet reads it from its
own RPC before paying: only a registered merchant reaches the confirmation,
under the name in its attestation.

The transactions that write it are built in `@repo/payments/merchant-registry`
(`planMerchantRegistration`, `planMerchantRemoval`), so a planned admin app
(#55) sends the same ones as the CLI, signed by each admin's own wallet: the
keys that sign registrations never live on a server.

Details: [`tools/registry`](../tools/registry/README.md).

## Trust model and limits

- **The payer's only check is the confirmation screen.** Web3Auth signs without
  asking. The wallet reads the merchant's attestation from its own RPC and shows
  that name, with the address under "Merchant's address", but it reads it when
  the charge loads: a merchant removed afterwards is still shown, and can be
  paid, until the screen reloads. A short charge's amount and concept come from
  the API; the student sees and confirms them, and the byte check ties the
  signed transaction to that charge.
- **The API re-verifies every reported payment.** After either app reports a
  signature, the API reads the transaction at `finalized` and checks it against
  the stored charge, so marking paid doesn't depend on the reporter. A report
  that doesn't pay the charge exactly changes nothing. The merchant still
  validates in its browser to show "Paid", but the API's refusal wins: on a 409
  `payment_pays_another_charge` the screen ignores that transaction and keeps
  waiting for another one. Only a report the API doesn't answer in time still
  shows "Paid" from the local validation. The API's record is also what turns a
  second build into a 409.
- **"Already paid" is best effort on the wallet's screen.** Anyone can mention a
  reference in a transaction, and two devices can pay at once. The API's record
  is authoritative for builds (`POST /pay/:reference` answers 409 once a report
  verified the payment), but the wallet's pre-payment check doesn't wait for
  it.
- **The public devnet RPC drops notifications and limits per IP.** A real
  deployment needs a dedicated RPC.
- **Web3Auth only signs `legacy` and v0 transactions**, so payments can't use v1.
- **Only our wallet can pay a charge.** `GET /pay/:reference` and
  `POST /pay/:reference` need our session, so a generic Solana Pay wallet can't. The `GET` serves the
  charge and the merchant's attested name as `label` (no icon); the wallet
  ignores the label and reads the attestation from its own RPC. The link must
  be HTTPS, except to `localhost` in dev.
- **Loading a short charge and paying need the API.** If it's down or its RPC
  fails, the charge doesn't load or the payment fails before anything is
  signed, and trying again is safe.
- **Rate limits are per verified address, per charge and per process.** The
  routes that cost an RPC request, a signature or a new row (`/auth/session`,
  `/auth/merchant-session`, `/pay/:reference`, `POST /charges`,
  `/pay/:reference/payment` and `/charges/:reference/payment`) answer
  429 past their limit, keyed by the address the token or session proves — and
  a stored charge's builds also by its public reference — never by IP or
  unverified input. No account can lock another out by spending its own
  bucket, but any wallet session that knows a charge's public reference can
  spend that charge's shared build budget and make its other payers wait
  (the build endpoint spends it after checking the payer): it's the price of
  capping the RPC work a link can cause, and many accounts can still add up,
  hence the global limit on registry reads. The label lookups don't add to
  it: the merchant lookup caches them and shares one read between concurrent
  lookups, so a burst of scans reads the registry once. They live in memory
  and reset on restart; several instances would need a shared store.
  Volumetric protection belongs to a reverse proxy.

Details and numbers: the _Known issues_ sections of the
[wallet](../apps/wallet/README.md#known-issues) and
[merchant](../apps/merchant/README.md#known-issues) READMEs.

## Planned changes and what they touch

- **Campus token (Token-2022).** Change `PAYMENT_TOKEN`. Token-2022 extensions
  need care in `@repo/payments`: with _default account state frozen_, the
  recipient's token account created in the first payment would be born frozen
  and the transfer would fail until the issuer thaws it, so merchants'
  accounts must be set up beforehand (ties into the merchant registry). A
  _permanent delegate_ means holders trust the issuer not to move their balance.
- **Non-custodial smart wallet.** Replaces Web3Auth. It becomes another
  adapter of `@repo/embedded-wallet` (a folder in the package, an entry in
  each app's `src/lib/embedded-wallet.ts`): the login gate, the login form and
  the screens that read the account don't change. What changes beyond it is
  the payment flow: sponsoring and the transaction's shape. v1
  transactions may become possible. `validatePayment` already copes with smart-wallet
  transaction shapes.
- **Sponsored network fees.** The goal is that users never see SOL or fees: the
  university pays them. What follows is deduced from the current code, not yet
  decided design:
  - The API must sign as fee payer. It already builds the transaction (`POST
    /pay/:reference`) and only for the session's account; what's left is
    setting the university's key as fee payer in `buildPaymentTransaction`,
    signing in the route, and a global limit on what it sponsors
    (`POST /pay/:reference` is already rate-limited per account), or anyone
    could drain the university's SOL. The
    wallet already checks the transaction byte for byte; it would then keep
    the API's blockhash and signature instead of setting its own blockhash,
    as Solana Pay asks of a signed transaction.
  - `buildPaymentInstructions` makes the payer pay the creation of the
    recipient's token account (~0.0015 SOL, first payment to a merchant). With
    sponsoring, that rent moves to the sponsor too.
  - The SOL balance (`use-sol-balance`), the "not enough SOL" failure and the
    SOL faucet step go away.
  - The confirmation screen shows the merchant's address under "Merchant's
    address" and Explorer links. The address can go once the registry covers
    every merchant; the wallet already refuses an unregistered one.
  - `validatePayment` is unaffected: it reads balance changes, not who paid.
- **Mainnet.** A dedicated RPC and a priority-fee decision (none on devnet).
  If Web3Auth is still in use by then, its mainnet network too.

## Cross-cutting

- **Environment**: Varlock schemas per app, shared values in the root schema,
  development values from Infisical, `.env.test` for tests and CI.
- **i18n**: every text goes through Paraglide (`m.<key>()`), prefixed per app;
  amounts and dates through `#/lib/format`.
- **Design system**: semantic token classes only; tokens in
  `packages/ui/src/styles/globals.css`.
- **Tooling**: Turborepo tasks (`lint` depends on `codegen`), aube as package
  manager, Oxlint for lint and type-check, Oxfmt for formatting. Commands and
  CI: root [README](../README.md) and [AGENTS.md](../AGENTS.md).

## Where things live

| Concept                         | File                                                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Payment token                   | `packages/payments/src/config.ts`                                                                                                |
| Solana Pay link build and parse | `packages/payments/src/solana-pay.ts`                                                                                            |
| Payment transaction             | `packages/payments/src/transfer.ts`                                                                                              |
| Building payments (server)      | `apps/api/src/routes/pay/`                                                                                                       |
| Payment validation              | `packages/payments/src/validate-payment.ts`                                                                                      |
| Charge creation (merchant)      | `apps/merchant/src/features/charge/api/create-charge.ts`                                                                         |
| Charge rules (amount, concept)  | `packages/payments/src/charge.ts`                                                                                                |
| Stored charges (server)         | `apps/api/src/routes/charges/`                                                                                                   |
| Payment detection               | `apps/merchant/src/features/charge/utils/wait-for-payment.ts`                                                                    |
| Verifying payments (server)     | `apps/api/src/routes/charges/service.ts` (`reportPayment`), `apps/api/src/lib/solana-rpc.ts`                                     |
| Reporting a payment (apps)      | `apps/merchant/src/features/charge/api/report-payment-until-agreed.ts`, `apps/wallet/src/features/pay/api/report-paid-charge.ts` |
| Merchant identity (app)         | `apps/merchant/src/hooks/use-merchant-access.tsx`, `api/get-merchant.ts`                                                         |
| Merchant registry (read)        | `packages/payments/src/merchant-registry.ts`, `config.ts`                                                                        |
| Merchant registry (write)       | `tools/registry/src/commands/`                                                                                                   |
| Link checks (wallet)            | `apps/wallet/src/features/pay/utils/payment-link.ts`                                                                             |
| Loading a charge (wallet)       | `apps/wallet/src/features/pay/api/get-charge.ts`                                                                                 |
| Merchants on-chain (wallet)     | `apps/wallet/src/features/pay/utils/merchant-attestation.ts`                                                                     |
| Charge types and texts (wallet) | `apps/wallet/src/features/pay/utils/payable-charge.ts`                                                                           |
| Sending a payment               | `apps/wallet/src/features/pay/utils/send-payment.ts`, `hooks/use-payment.ts`                                                     |
| Checking the API's transaction  | `apps/wallet/src/features/pay/utils/payment-transaction.ts`                                                                      |
| Embedded wallet (interface)     | `packages/embedded-wallet/src/types.ts`, `react.tsx`                                                                             |
| Embedded wallet (Web3Auth)      | `packages/embedded-wallet/src/web3auth/`                                                                                         |
| Wallet and chain setup          | `apps/wallet/src/lib/embedded-wallet.ts`, `solana-client.ts`                                                                     |
| Network (chain, name, Explorer) | `packages/payments/src/config.ts` (`SOLANA_NETWORK`)                                                                             |
| API sessions (server)           | `apps/api/src/routes/auth/`, `apps/api/src/plugins/session-auth.ts`                                                              |
| Merchant sessions (server)      | `apps/api/src/plugins/merchant-auth.ts`, `lib/merchant-lookup.ts`, `routes/merchant/`                                            |
| API client and sessions (apps)  | `packages/api-client/src/client.ts`, `session.ts`                                                                                |
| The apps' API sessions          | `apps/wallet/src/lib/api-client.ts`, `apps/merchant/src/lib/api-client.ts`                                                       |
| API rate limits                 | `apps/api/src/plugins/rate-limit.ts`, `lib/rate-limit.ts`, `config/rate-limits.ts`                                               |
| API database and migrations     | `apps/api/src/lib/db/`, `apps/api/migrations/`, `compose.yaml`                                                                   |
| Texts                           | `packages/i18n/messages/{en,es}.json`                                                                                            |
