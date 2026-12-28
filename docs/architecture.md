# Architecture

What the project is for: [overview.md](overview.md). This document covers how
the pieces fit and why. Setup, routes, numbers and known issues stay in each
README; this links to them instead of repeating them.

## System context

Both apps are static single-page apps. `apps/api` (Elysia on Bun) authenticates
wallet users and registered merchants and builds the payment transactions the
wallet signs: the merchant's QR is a Solana Pay transaction request to it. Its
Postgres database stores requests, not money: merchants create charges
(`POST /charges`), and the payer gets each one as a short link,
`<API_PUBLIC_URL>/pay/<reference>`. Both apps report a payment they found, and
the API re-verifies it on-chain before marking the charge paid. It sponsors the
wallet's transaction fees: it signs every payment as fee payer.

```mermaid
flowchart LR
  subgraph Student device
    W[wallet app]
  end
  subgraph Merchant device
    M[merchant app]
  end
  W -- session, GET/POST /pay/:reference, report payment --> API[api]
  M -- merchant session, GET /merchant/me, POST/GET /charges, sales totals, report payment --> API
  API -- latest blockhash, registry --> R
  API --> DB[(Postgres)]
  W -- sign --> A[Web3Auth<br/>embedded wallet]
  M -- login --> A
  W -- send tx, balances --> R[(Solana RPC + WebSocket)]
  M -- watch, fetch, validate --> R
  M -. "QR: solana: charge link" .-> W
```

The QR code is the only channel between the apps: the merchant shows a Solana
Pay link, the wallet reads it. Neither app calls the other.

The workspaces and their dependencies are in the root [README](../README.md);
Turborepo draws the graph from the manifests:

```sh
aube exec turbo ls wallet             # what one workspace depends on, and its tasks
aube exec turbo run transit --graph   # the whole graph, as Graphviz DOT
```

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
  M->>W: QR (solana:https%3A…%2Fpay%2F{reference})
  W->>A: GET /pay/:reference (session)
  A->>DB: findByReference
  A-->>W: the charge
  W->>R: getAccountInfo(merchant's attestation, confirmed)
  R-->>W: its verified name
  W->>A: POST /pay/:reference { account } (session)
  A->>DB: findByReference
  A->>A: pending and not expired? else 409 charge_not_payable
  A->>R: the merchant's attestation (cached 60 s), else 409 merchant_not_registered
  A->>R: getLatestBlockhash
  A->>A: build, check it, sign as fee payer
  A-->>W: { transaction, lastValidBlockHeight }
  W->>W: build the same tx, compare bytes, check the fee payer's signature, add own signature (Web3Auth)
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

- The merchant's page URL names only the charge's `reference`: the API serves
  the charge and the recipient comes from the logged-in merchant, so editing it
  can't redirect the payment.
- The API builds the transaction with `buildPaymentTransaction` (v0, a fee payer
  separate from the student, the `authority` of its only instruction,
  `TransferChecked`, with the reference as a read-only account). The wallet
  rebuilds it with that fee payer and the API's blockhash and signs only if the
  bytes match and the fee payer's signature is valid, keeping the API's
  blockhash (changing it would void the fee payer's signature).
- Before signing, the API checks the transaction's shape
  (`findSponsoringProblem`) and spends a global budget; either failing is a 503
  or 429 and nothing is signed. The wallet says to try again in a moment for
  both, and that the charge can't be paid for a 409. Fee errors are the
  university's problem, so the wallet shows them as `failed`.
- The merchant detects the payment with `logsSubscribe` plus a one-second poll
  (it covers dropped notifications and payments that landed before subscribing),
  fetches it at `finalized` and runs `validatePayment`: it succeeded, includes
  the reference and the recipient's token accounts received exactly the amount.
  Anything else is ignored and the charge keeps waiting.
- Either app reports the signature. The API doesn't trust it: it re-reads the
  transaction at `finalized` and validates it against the stored charge before
  one conditional `UPDATE` marks it paid. The first valid signature wins; the
  wallet reports at `confirmed`, so its report usually arrives first.

### Payments from a Swig wallet

Built and checked in `@repo/payments`, but no app or route uses them yet (#52).
The passkey signs a Swig instruction that carries the transfer, so the fee payer
is the transaction's only Solana signer and the order is the opposite of
today's: the wallet builds and signs first, and the API checks, signs and sends
(#107).

- **The API never signs the bytes it receives.** It takes from them the
  passkey's answer, builds the payment of the stored charge and compares
  (`checkSwigPayment`). Another amount, recipient, mint, reference, wallet,
  role, limit or instruction gives other bytes. What it signs has its own
  blockhash: the wallet's is from before the passkey prompt and lasts only 150
  blocks.
- **A signature pays once.** It carries the wallet's next counter, which Swig
  accepts once, and the slot it was signed at, valid for 2,000 more. It doesn't
  cover the blockhash, so the API can send the same payment again with a newer
  one (`rebuildSwigPayment`).
- **Count slots, not minutes.** 2,000 slots were about 8 minutes on devnet in
  December 2026 (240 ms each), and get shorter as Solana cuts its slot time. A
  payment has expired only when the chain's slot says so.
- **The passkey must verify the person**, with fingerprint, face or PIN. Swig
  doesn't check it, so the API does. It doesn't stop someone who changes the app
  and sends the transaction without our API.
- **The browser's client data travels whole.** Swig can also rebuild it from
  four known fields, which is what its SDK does, but then a browser that adds
  another field can't pay.
- `validatePayment` takes these payments without changes.

## Creating a student's wallet

The wallet's [sign-up](../apps/wallet/README.md#signing-up) uses it, behind a
setting that is off by default (#52). A student who has typed their email's code
gets a passkey wallet, guarded by the university, in one step. Routes and
numbers: the [api README](../apps/api/README.md#creating-a-students-wallet).

```mermaid
sequenceDiagram
  participant W as Wallet app
  participant A as API
  participant DB as Postgres
  participant R as Solana RPC
  W->>A: GET /accounts/wallet (email proof)
  A->>R: the wallet's account, slot
  A-->>W: { config, feePayer, slot }
  W->>W: create the passkey, sign the guardian (signGuardian)
  W->>A: POST /accounts/wallet { credentialId, publicKey, slot, assertion }
  A->>R: the wallet's account, slot, blockhash
  A->>A: check the passkey's answer (checkSwigWalletCreation)
  A->>DB: save the passkey, count the day's creation
  A->>A: sign as fee payer
  A->>R: send v1 tx, wait for confirmed
  A->>DB: open a student session
  A-->>W: { address } and the session cookie
```

- **One transaction, not one to create and another to name the guardian.** No
  wallet is ever left without a guardian, there's nothing to resume on-chain,
  and no SOL is spent until the passkey has signed.
- **The app works out what the passkey signs.** A challenge from the API could
  be anything, such as a payment.
- **The guardian's address is a constant shared with the app**, not something
  the API says: the passkey signs it, so a compromised API can't put its own key
  there. What the passkey may spend isn't signed: the fee payer alone decides
  it.

## API sessions

The wallet proves who the user is with the MetaMask Embedded Wallets (Web3Auth)
identity token, and trades it for a session of ours, because that token expires
after 24 hours and the SDK doesn't refresh it:

```mermaid
sequenceDiagram
  participant W as Wallet app
  participant A as API
  participant J as Web3Auth JWKS
  W->>W: web3Auth.getAuthTokenInfo() → idToken
  W->>A: POST /auth/session (Bearer idToken, { address })
  A->>J: signing keys (cached)
  A->>A: verify ES256, iss, aud = client ID, exp, address ∈ ed25519 wallets
  A-->>W: { token, expiresAt } (HS256, sub = address, 1 h)
  W->>A: later requests: Bearer token
```

Every Web3Auth project shares the signing keys: the audience (our client ID) is
what makes a token ours. The address is checked against the token's `wallets`
claim, with no signature from the wallet. Details: the
[api README](../apps/api/README.md#sessions).

The apps call the API through `@repo/api-client`, an Eden Treaty client typed
from the API's `App` type (a type-only import, so no server code reaches a
bundle): a route change shows up as a type error in the apps.

### Merchant sessions

The merchant app logs in with **the same Web3Auth project** as the wallet (a
second one isn't worth it before the smart wallet), so the identity token can't
tell a merchant from a student. The on-chain registry is what makes a merchant:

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

- Two kinds of session, one key, different audience: a token of one kind never
  verifies as the other, so a student can't create charges and a merchant
  session can't get a payment built.
- Merchant routes check the registry on every request through a 60-second cache:
  a removed merchant loses access within a minute, with a 403 (not a 401, so the
  app doesn't open a new session). An RPC failure is a 503: no session from
  stale data.
- The identity check is one injected function, the only piece the smart wallet
  replaces. Merchants will need registering again then: the registry attests
  addresses, and theirs change.

### Student sessions

A student with a passkey wallet logs in with the passkey. The wallet app does it
behind `VITE_PASSKEY_WALLET`
([wallet README](../apps/wallet/README.md#logging-in-with-the-passkey)); such a
student can't pay yet (#107).

```mermaid
sequenceDiagram
  participant W as Wallet app
  participant A as API
  participant DB as Postgres
  participant R as Solana RPC
  W->>A: POST /accounts/challenges
  A->>DB: save the nonce's hash (5 min)
  A-->>W: { nonce, expiresAt }
  W->>W: sign loginChallenge(nonce) with the passkey
  W->>A: POST /accounts/session { credentialId, nonce, assertion }
  A->>DB: find the challenge and the passkey's account
  A->>R: the account's wallet
  A->>A: check the signature with the wallet's passkey
  A->>DB: use up the challenge, open the session
  A-->>W: { address, email } and the session cookie
```

- **Deleting the account** takes the session and the passkey's signature of
  another text (`deleteAccountChallenge`), and only with a zero balance: the
  account and its email are erased, what's on Solana stays
  ([api README](../apps/api/README.md#deleting-the-account)).

The session isn't a signed token but a random one in an `HttpOnly` cookie,
stored hashed, so it can be ended. It never moves money. What the passkey signs,
the cookie and how a session ends: the
[api README](../apps/api/README.md#student-sessions).

## Merchant registry

Being a merchant means having an attestation from the university on the Solana
Attestation Service (SAS): one per merchant, under the university's credential
and the `merchant` schema, with the merchant's name. Its address is a PDA of the
credential, the schema and the merchant's address, so anyone can find it from
the address alone. `tools/registry` writes them, signed by the credential's
authority; `@repo/payments/merchant-registry` reads them.

It's on-chain, not in the API's database, because the entries are few, public,
rarely changed and written by one authority: the wallet checks a merchant
against the chain itself, so a compromised API can't invent a merchant or a
name. Registering also creates the merchant's token account for `PAYMENT_TOKEN`,
so the sponsored fee payer never creates accounts. The write transactions are
built in `@repo/payments`, so a planned admin app (#55) can send the same ones
as the CLI, signed by each admin's own wallet: the keys that sign registrations
never live on a server.

Details: [`tools/registry`](../tools/registry/README.md).

## Design decisions

| Decision                                                                                           | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The `reference` correlates a charge with its payment.                                              | The chain is the lookup table: no shared state needed to find a payment.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| The QR is a transaction request; the API builds the transaction.                                   | It lets the API sponsor the fee (it builds, checks and signs what it pays for), and the QR names only a stored charge, so editing it can't change what's paid.                                                                                                                                                                                                                                                                                                                                           |
| The API's Postgres stores requests, not money.                                                     | Balances and transfers stay on-chain. "Paid" is a copy of what was checked at `finalized`, with its signature.                                                                                                                                                                                                                                                                                                                                                                                           |
| A payment found on-chain makes a charge paid, even a cancelled or expired one.                     | Cancelling and expiring only stop the API from building; an already-signed transaction can still land, and then the merchant has the money. The chain wins and is final. One transaction settles at most one charge per merchant and mint (a partial unique index): reusing it answers 409 `payment_pays_another_charge`.                                                                                                                                                                                |
| A stored charge expires after 15 minutes.                                                          | Enough to scan and pay. Expired is computed, not stored; a cancelled or expired charge gets no new build (409). Cancelling is one conditional `UPDATE` that never overwrites a payment.                                                                                                                                                                                                                                                                                                                  |
| The API signs as fee payer, without Kora.                                                          | The API builds the whole transaction, so a generic validator would check nothing the API can't, and the fee payer only pays the fee. Kora (tried in `spike/kora-fee-payer`, v3.0.0 reviewed) means one more service, a hop and a simulation per payment, and two places to change whenever the transaction changes. The signer is injected (`lib/fee-payer.ts`): Kora or a KMS (#54) can replace it. Revisit with the smart wallet (#52) if the API can no longer rebuild the transaction byte for byte. |
| The wallet rebuilds the API's transaction and compares the bytes before signing.                   | Web3Auth signs without asking: this is the check that whoever answers for the API only gets this payment signed. API and wallet must build payments the same way.                                                                                                                                                                                                                                                                                                                                        |
| The wallet verifies the merchant on-chain before paying.                                           | It reads the attestation from its own RPC instead of trusting the API's `label`, and fails closed: without a valid attestation, nothing reaches the confirmation.                                                                                                                                                                                                                                                                                                                                        |
| The wallet only pays links to `VITE_PAYMENT_REQUEST_URL`, and calls its own API.                   | The session never goes to a host from a QR, and a charge always means the same thing.                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Announce at `confirmed`, validate at `finalized`.                                                  | Measured on devnet: both notify at the same time, `finalized` loses more notifications, and a transaction is fetchable at `finalized` right away. "Paid" then can't be reverted.                                                                                                                                                                                                                                                                                                                         |
| Validate by token balance change, not by decoding the instruction.                                 | It works with any transaction shape, including a smart wallet's CPI. On-chain data is untrusted: everything is compared with the request.                                                                                                                                                                                                                                                                                                                                                                |
| The apps reach the embedded wallet only through `@repo/embedded-wallet`.                           | Changing provider (the smart wallet, #52) means one folder in the package and one file per app, not the screens. The adapter is imported statically: loading it lazily delayed every screen.                                                                                                                                                                                                                                                                                                             |
| `PAYMENT_TOKEN` instead of `EURC` in the apps.                                                     | Swapping to the campus Token-2022 token is a one-line change; the token's program travels with it.                                                                                                                                                                                                                                                                                                                                                                                                       |
| The URL names the reference (merchant) and the payment link (wallet); the charge lives in the API. | A reload shows the same charge or confirmation and keeps watching.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| No automatic payment retry.                                                                        | A signed transaction may have landed: paying again could charge twice.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Sent payments and metrics stay on the device (`localStorage`, last 50).                            | The API keeps no payments; the wallet also uses it to recognise payments it already sent.                                                                                                                                                                                                                                                                                                                                                                                                                |
| Env values are validated at build time (Varlock) and end up in the bundle.                         | A bad config fails `dev` and `build`, not a payment. Nothing secret goes in `VITE_*`.                                                                                                                                                                                                                                                                                                                                                                                                                    |

## Trust model and limits

- **The payer's only check is the confirmation screen.** Web3Auth signs without
  asking, so any script that runs in the wallet's page (XSS, a compromised
  dependency, an extension) can sign whatever it wants with the student's
  account. Web3Auth's own confirmation can't be turned on: it charges the whole
  fee to the student, who has no SOL, and blocks sponsored payments
  ([`@repo/embedded-wallet`](../packages/embedded-wallet/README.md#known-issues)).
  The defence is keeping foreign code out of the page. The wallet shows the
  merchant's attested name, read when the charge loads: a merchant removed
  afterwards is still shown, and can be paid, until the screen reloads. The
  amount and concept come from the API; the byte check ties the signed
  transaction to that charge.
- **The API re-verifies every reported payment**, so marking paid doesn't depend
  on the reporter. The merchant still validates in its browser to show "Paid",
  but the API's refusal wins (409 `payment_pays_another_charge`: the screen
  keeps waiting). Only a report the API doesn't answer in time still shows
  "Paid" from the local validation.
- **"Already paid" is best effort on the wallet's screen.** Anyone can mention a
  reference in a transaction, and two devices can pay at once. The API's record
  is authoritative for builds (409 once a report verified the payment), but the
  wallet's pre-payment check doesn't wait for it.
- **Payments are public on-chain.** Anyone with an address or a transaction's
  signature can look up the whole payment history behind it. Builds don't show
  the other side's address, and link to the Explorer only from the screen shown
  when a payment ends unconfirmed, where it's the direct way to know whether the
  money left. That reduces exposure in the apps; it doesn't make payments
  private.
- **The public devnet RPC drops notifications and limits per IP.** A real
  deployment needs a dedicated RPC.
- **Web3Auth only signs `legacy` and v0 transactions**, so its payments can't
  use v1. Swig's do: the API's fee payer signs them, not Web3Auth.
- **Only our wallet can pay a charge.** `GET` and `POST /pay/:reference` need
  our session, so a generic Solana Pay wallet can't. The link must be HTTPS,
  except to `localhost` in dev.
- **Loading a charge and paying need the API.** If it or its RPC is down,
  nothing is signed and trying again is safe.
- **Rate limits** protect the routes that cost an RPC request, a signature or a
  row. They're keyed by the verified address (and, for builds, the charge's
  public reference), never by IP, and live in memory per process. Any wallet
  session that knows a charge's reference can spend its shared build budget and
  make its other payers wait: the price of capping the RPC work a link can
  cause. Volumetric protection belongs to a reverse proxy. Numbers and
  reasoning: the [api README](../apps/api/README.md#rate-limits).

Details and numbers: the _Known issues_ sections of the
[wallet](../apps/wallet/README.md#known-issues) and
[merchant](../apps/merchant/README.md#known-issues) READMEs.

## Planned changes and what they touch

- **Campus token (Token-2022).** Change `PAYMENT_TOKEN`. Token-2022 extensions
  need care in `@repo/payments`: with _default account state frozen_, a
  merchant's token account is born frozen and the transfer fails until the
  issuer thaws it, so registration must thaw it (ties into the merchant
  registry). A _permanent delegate_ means holders trust the issuer not to move
  their balance.
- **Non-custodial smart wallet.** Replaces Web3Auth as another adapter of
  `@repo/embedded-wallet` (a folder in the package, an entry in each app's
  `src/lib/embedded-wallet.ts`): the login gate and the screens that read the
  account don't change. What changes beyond it is the payment flow: sponsoring
  (the API must still be able to rebuild the transaction) and its shape (v1 may
  become possible). `validatePayment` already copes with smart-wallet shapes.
  Its first pieces are in the API, unused by the apps: accounts opened with a
  code sent to the university email, which store neither the email in clear nor
  the wallet's address
  ([`apps/api`](../apps/api/README.md#accounts-and-email-codes)), and
  [their wallets](#creating-a-students-wallet).
- **Fee payer key.** The university already pays the fees; the fee payer's key
  moves to a KMS (#54).
- **Mainnet.** A dedicated RPC and a priority-fee decision (none on devnet). If
  Web3Auth is still in use by then, its mainnet network too.
