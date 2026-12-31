# `wallet`

The student wallet app: log in with email or Google through
[MetaMask Embedded Wallets](https://docs.metamask.io/embedded-wallets/)
(formerly Web3Auth), which creates a Solana wallet on first login; scan a
merchant's QR code and pay. Solana devnet. How a payment works:
[`docs/architecture.md`](../../docs/architecture.md#payment-flow).

## Setup

1. **Dashboard.** In the [MetaMask dashboard](https://developer.metamask.io/)
   create a project: network **Sapphire Devnet** (Mainnet doesn't allow
   `localhost`), login methods email passwordless and Google, allowed origins
   `http://localhost:5173` and, for the [merchant](../merchant/README.md),
   `http://localhost:5175`. The chain is declared in `@repo/embedded-wallet`,
   not there.
2. **Variables**, declared in [`.env.schema`](.env.schema) (setup in the
   [root README](../../README.md#environment-variables)). `API_PUBLIC_URL`
   derives `VITE_API_URL` (`/api`, Vite's proxy, on `localhost`) and
   `VITE_PAYMENT_REQUEST_URL` (`+ /pay`, the only links the wallet pays): don't
   set those two. **Everything here ends up in the bundle**: the client ID is
   public by design; restrict a dedicated RPC URL to your domains.
3. **Run:** `aube run dev` (everything), or `aube run dev --filter wallet` plus
   the API.
4. **Funds:** copy your address from the app and request EURC at
   [faucet.circle.com](https://faucet.circle.com) (Solana Devnet). No SOL
   needed: the university pays the fees.

Outside `localhost`, serve the API under the wallet's origin or add CORS. A
static deploy needs the SPA fallback.

### Without a camera

In development, Home and the scanner also take a pasted payment link. Builds
leave it out.

### On a phone

The camera needs `localhost` or HTTPS. Tunnel the dev server with
[OpenTunnel](https://opentunnel.xyz) (mise installs it):

```sh
opentunnel route add localhost:5173   # not a bare 5173: Vite may listen only on ::1
```

Keep the random route name (it keeps the URL private), add its origin to the
dashboard, and remove it afterwards (`opentunnel route remove <route>`). Vite
accepts `*.opentunnel.xyz`. To pay from the phone, tunnel the
[merchant](../merchant/README.md) too, or show its QR on your screen.

## Code

- **Login:** `src/lib/embedded-wallet.ts` picks the provider
  ([`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md)). Behind
  the login gate (`src/app/routes/_authenticated.tsx`), `useConnectedAccount()`
  gives the address, signer, user and API client. The email form checks with
  [`@repo/accounts`](../../packages/accounts/README.md), like the API, and adds
  the texts.
- **API:** always through `api` from `useConnectedAccount()`
  ([`@repo/api-client`](../../packages/api-client/README.md)). Queries live in
  `src/features/pay/api`, one file per operation; `src/lib/query-client.ts`
  turns off retries, refetching and staleness, and logout clears the cache.
- **Passkeys:** `src/lib/passkey.ts` creates a student's passkey and signs with
  it, for the Swig wallet that replaces Web3Auth (#52). No screen uses it yet.
- **Routes** (file-based; regenerate `route-tree.gen.ts`): `/`, `/history`,
  `/payments/$signature` and `/profile` under the bottom navigation; `/scan` and
  `/pay?link=…` full screen. The login gate shows the login screen in place, so
  a deep link survives the login popup. Navigation is blocked while paying.
- **Local state** that must survive reloads goes in a `createSampleStore`
  (`@repo/payments/sample-store`), not a state library.
- **Languages:** [`@repo/i18n`](../../packages/i18n/README.md), `wallet_`
  prefix.

## Paying

[`send-payment.ts`](src/features/pay/utils/send-payment.ts): ask the API for the
transaction, rebuild it with `buildPaymentTransaction`, compare the bytes and
check the fee payer's signature
([why](../../docs/architecture.md#design-decisions)), add only the student's
signature, send with preflight and wait for `confirmed` (at most 2 minutes; then
the outcome is unknown), then report it to the API, best effort. API and wallet
must ship the same `@repo/payments`, or every payment fails. The merchant's name
comes from its attestation on-chain, never the API's `label`.

The confirmation shows that name, not the merchant's address. Links to the
Explorer are development only, except on the screen shown when a payment ends
unconfirmed. The history detail keeps the transaction's signature as a copyable
"payment code", for claims.

If a payment fails, the screen says whether the money moved:

- **Never sent** (safe to retry): not enough EURC, "not paid" (also an expired
  blockhash), or the API refusing to sponsor (503 "try again in a moment", 429
  "wait and try again").
- **Not payable** (paid, cancelled, expired, or 409 `merchant_not_registered`):
  paying is disabled.
- **Unknown**: paying again is disabled until a check settles it (below).

**Sent payments** ([`sentPayments`](src/stores/sent-payments.ts), last 50 in
`localStorage`) keep the account, amount, merchant, concept and time: the API
keeps no history. The history shows only the connected account's (logout doesn't
clear them: an unknown attempt guards its charge for any account). Opening its
charge or its detail checks an unknown attempt (`getEpochInfo` at `finalized`,
then `getSignatureStatuses`): confirmed is "already paid", confirmed with an
error lets the student pay, and once `finalized` is 300 blocks past the first
check without finding it, it can't land. Anything else stays unknown. The API's
`lastValidBlockHeight` never decides it: the fee payer's signature doesn't cover
it.

No priority fee: devnet isn't congested (~0.8 s to confirm). To decide on
mainnet.

### Scanner

`barcode-detector` + `zxing-wasm` load only when the scanner opens (~414 kB
gzip), with the `.wasm` served from the app. `zxing-wasm` is pinned in the
catalog to the version `barcode-detector` uses.

## Tests

Two Vitest projects in `vite.config.ts`: `unit` (`*.test.ts`, Node) and
`browser` (`*.browser.test.ts`, headless Chromium via
[Browser Mode](https://vitest.dev/guide/browser/)). The passkey tests use
Chromium's virtual authenticator, through `cdp()` from `vitest/browser`: no real
device or password manager.

## Metrics

Each payment records its time by stage (Prepare, Sign, Confirm); the last 50
stay on the device and the **Metrics** card in Profile, only in development,
shows median and p95. The last measurement (39 payments on devnet's public RPC,
before the API built the transactions) was ~1.0 s in total (p95 ~1.2 s), ~800 ms
of it Confirm.

## Known issues

- **The confirmation screen is the student's only check** (Web3Auth signs
  without asking): see the
  [trust model](../../docs/architecture.md#trust-model-and-limits).
- **"Already paid" is best effort**: it answers ~1.3 s after the screen shows
  and doesn't wait, so a fast tap or two devices can pay twice.
- Only the email form checks for a university address; Google accepts any
  account. The real restriction belongs in the dashboard.
- Web3Auth's own issues:
  [`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md#known-issues).
