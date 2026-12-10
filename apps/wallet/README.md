# `wallet`

The student wallet app: log in with email or Google through [MetaMask Embedded Wallets](https://docs.metamask.io/embedded-wallets/) (formerly Web3Auth), which creates a Solana wallet on first login; scan or paste a merchant's link and pay. Solana devnet. How a payment works: [`docs/architecture.md`](../../docs/architecture.md#payment-flow).

## Setup

1. **Dashboard.** In the [MetaMask dashboard](https://developer.metamask.io/) create a project: network **Sapphire Devnet** (Mainnet doesn't allow `localhost`), login methods email passwordless and Google, **allowed origins** `http://localhost:5173` and, since the [merchant app](../merchant/README.md) logs in with the same project, `http://localhost:5175`. The Solana chain isn't set there: the adapter declares it (`@repo/embedded-wallet`, `src/web3auth/config.ts`).
2. **Variables**, from Infisical ([root README](../../README.md#environment-variables)), declared in [`.env.schema`](.env.schema). `API_PUBLIC_URL` (root schema) derives the other two: `VITE_API_URL` (`/api`, Vite's proxy, on `localhost`; otherwise itself) and `VITE_PAYMENT_REQUEST_URL` (`+ /pay`, the only endpoint whose links the wallet pays). Don't set those two: the wallet can't pay charges to one server and ask another for them. **Everything here ends up in the bundle**: the client ID is public by design (the allowed origins protect it); restrict a dedicated RPC URL to your domains.
3. **Run:** `aube run dev --filter wallet`, plus the API (`aube run dev --filter api`), or everything with `aube run dev`.

In dev the API is reached through `/api`, which Vite proxies to `API_PUBLIC_URL` without the prefix (`vite.config.ts`; it also works through the phone tunnel). Outside `localhost`, serve the API under the wallet's origin or add CORS for it. A static deploy must serve `index.html` for every path (SPA fallback); `dev` and `preview` already do.

Test funds: copy your address from the app and request EURC at [faucet.circle.com](https://faucet.circle.com) (Solana Devnet).

## Code

- **Login:** `src/lib/embedded-wallet.ts` is the only place that picks the provider ([`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md); lint forbids `@web3auth/*`). The login gate `src/app/routes/_authenticated.tsx` reads the session and, behind it, `useConnectedAccount()` gives the address, signer, user and API client. The email form's university check (`@ual.es`) is the app's.
- **API:** always through `api` from `useConnectedAccount()`, never a bare `fetch` ([`@repo/api-client`](../../packages/api-client/README.md): session, 401 retry, `unwrap`, `ApiError`). Reads are TanStack Query queries and calls live in `src/features/pay/api`, one file per operation; `src/lib/query-client.ts` turns off retries, refetching and staleness, and logout clears the cache. Reporting a payment and building its transaction aren't queries: they're steps of paying (`useAction` from `@solana/react`).
- **Paying** ([`send-payment.ts`](src/features/pay/utils/send-payment.ts)): the wallet asks the API for the transaction, rebuilds it with `buildPaymentTransaction` and compares the bytes (Web3Auth signs without asking, so this is what stops a wrong or compromised API). The transaction comes signed by the university's fee payer: the wallet rebuilds it with that fee payer and the API's blockhash, checks the fee payer's signature, keeps the API's blockhash (changing it would void that signature), adds the student's signature (only the student's: a wallet that changes the others is ignored), sends with preflight and waits for `confirmed`, at most 2 minutes whatever `lastValidBlockHeight` the API sent (the fee payer's signature doesn't cover it); after that the outcome is unknown. Then it reports the signature to the API, best effort. API and wallet must be deployed with the same `@repo/payments`, or every payment fails ("not paid"). The merchant's name is read from its attestation on-chain (`getAccountInfo`, `confirmed`): the API's `label` is never shown, and an unregistered merchant can't be paid.
- **Routes** (file-based, TanStack Router; `route-tree.gen.ts` is committed): `/` (balance, last payments, paste a link), `/history`, `/payments/$signature` (one sent payment) and `/profile` (address, language, metrics) under the bottom navigation (`_authenticated._tabs`); `/scan` and `/pay?link=…` full screen. Every screen is behind the login gate, which shows the login screen in place instead of redirecting, so a deep link survives the login popup. The link is checked again on `/pay`. Navigation is blocked while paying: the outcome of a sent payment decides whether paying again is safe. The device remembers what it sent ([`sentPayments`](src/stores/sent-payments.ts), last 50 in `localStorage`), with the paying account and the amount, merchant, concept and time the history shows: there's no history on the API. Paying writes it (`src/features/pay`); the history reads it (`src/features/history`), only the connected account's payments (students share devices, and logout doesn't clear it: the unknown attempts it keeps guard their charges for any account), newest sent first. One record per transaction: how an unknown attempt ended (landed, or failed/expired: "not charged") replaces it once a check finds out, when its charge or its detail in the history is opened. Local state that must survive reloads goes in a `createSampleStore` (`@repo/payments/sample-store`), not a state library.
- **Languages:** see [`@repo/i18n`](../../packages/i18n/README.md); `m.<key>()` with the `wallet_` prefix, amounts and dates through `#/lib/format`.
- **No priority fee:** devnet isn't congested (confirmation takes ~0.8 s without it). To decide on mainnet.
- The student needs no SOL: the university's fee payer pays the fee, and the merchant's token account already exists.

If a payment fails the screen says whether the money moved: not enough EURC, "not paid" (also an expired blockhash, which the preflight rejects), or the API refusing to sponsor it for now (503: "try again in a moment"; 429: "wait and try again") were never sent (safe to retry). A charge that can't be paid (paid, cancelled, expired, or its merchant left the registry: 409 `merchant_not_registered`) disables paying. "We don't know whether the payment went through" disables paying again; the device keeps the attempt's signature (`sentPayments`) and checks it whenever the charge is opened (`getEpochInfo` at `finalized`, then `getSignatureStatuses`): confirmed shows "already paid", confirmed with an error lets the student pay. The first check also records the block height at `confirmed` as a bound: the attempt's blockhash can't be newer, so once `finalized` is 300 blocks past it (150 of validity plus a margin for RPCs out of step, about 2–3 minutes) and the status, from that slot or later, still doesn't find it, it can't land and the student can pay. Anything else (or a failed check) stays unknown. Nothing from the API decides it: its `lastValidBlockHeight` isn't covered by the fee payer's signature.

### Scanner

`barcode-detector` + `zxing-wasm` load only when the scanner opens (~414 kB gzip), with the `.wasm` served from the app. `zxing-wasm` is pinned in the catalog to the version `barcode-detector` uses.

### On a phone

The camera needs `localhost` or HTTPS. Tunnel the dev server with [OpenTunnel](https://opentunnel.xyz):

```sh
curl -fsSL https://opentunnel.xyz/install | sh   # once
aube run dev --filter wallet
opentunnel route add localhost:5173              # not a bare 5173: Vite may listen only on ::1
```

Keep the random route name (it's what keeps the URL private), add its origin to the dashboard's allowed origins, and remove it with `opentunnel route remove <route>`. Vite accepts `*.opentunnel.xyz` (`server.allowedHosts`); any other tunnel needs its host added. To pay from the phone, tunnel the [merchant](../merchant/README.md) too, or show its QR on your screen.

## Metrics

Each payment records its time by stage (Prepare, Sign, Confirm); the last 50 stay on the device and the **Metrics** card shows median and p95. Measured on devnet's public RPC (39 payments, desktop): total ~1.0 s (p95 ~1.2 s), of which Confirm ~800 ms. **Before the API built the transactions**: measure again.

## Known issues

- **Web3Auth signs without asking**: the confirmation screen is the student's only check. See [Trust model](../../docs/architecture.md#trust-model-and-limits) for what it covers (the attestation is read when the charge loads, not on Pay; a charge's status isn't refreshed while the screen is open, the API's 409 catches it).
- **"Already paid" is best effort**: it answers ~1.3 s after the screen shows and doesn't wait, so a fast tap or two devices can pay twice. Anyone can mention a reference in a transaction and make a charge look paid.
- Only the email form checks for a university address, client-side; Google accepts any account. The real restriction belongs in the dashboard.
- Web3Auth's own issues: [`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md#known-issues).
