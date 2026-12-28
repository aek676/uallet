# `wallet`

The student wallet app: log in with email or Google through
[MetaMask Embedded Wallets](https://docs.metamask.io/embedded-wallets/)
(formerly Web3Auth), which creates a Solana wallet on first login; scan a
merchant's QR code and pay. Solana devnet. How a payment works:
[`docs/architecture.md`](../../docs/architecture.md#payment-flow). A
[passkey wallet](#passkey-wallet), behind a flag, is replacing that login.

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

Outside `localhost`, serve the API under the wallet's origin or add CORS. The
passkey wallet needs the same origin: CORS isn't enough for its
[session's cookie](../api/README.md#student-sessions). A static deploy needs the
SPA fallback.

### Passkey wallet

The flow that replaces Web3Auth (#52): a student gets a passkey wallet at
`/sign-up` and [logs in](#logging-in-with-the-passkey) with the passkey. It's
off by default (`VITE_PASSKEY_WALLET`, removed by #112): off, `/sign-up` is not
found and the login is Web3Auth's. On, there's no Web3Auth at all, and
[paying](#paying) is hidden until #107. To turn it on for a run:

```sh
VITE_PASSKEY_WALLET=true aube run dev
```

(or set it in `.env.local`). `turbo.json` passes it through to `dev` and
`preview`; a new way of running needs it there too.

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
accepts `*.opentunnel.xyz`. To try the passkey wallet, start the server with
`VITE_PASSKEY_WALLET=true`, add the API (its emails go to Mailpit in
development) and open `<route>/sign-up`: passkeys need HTTPS, and one belongs to
the route's domain. To pay from the phone, tunnel the
[merchant](../merchant/README.md) too, or show its QR on your screen.

## Code

- **Login:** the gate (`src/app/routes/_authenticated.tsx`) is the passkey's
  `StudentGate` (`src/features/auth`) or, with the flag off, the embedded
  wallet's, whose provider `src/lib/embedded-wallet.ts` picks
  ([`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md)). Behind
  it, `useConnectedAccount()` gives the address, the user, `logout` and `payer`
  (the signer and the API client, or `null` for an account that can't pay: the
  passkey wallet). What pays takes them from `usePayer()`. The email forms check
  with [`@repo/accounts`](../../packages/accounts/README.md), like the API, and
  add the texts.
- **API:** always through `@repo/api-client`
  ([`README`](../../packages/api-client/README.md)): `usePayer().api` sends the
  account's session, and `anonymousApiClient` serves the sign-up and the
  passkey's login, whose session is a cookie. Requests live in each feature's
  `api/`, one file per operation, with its hook or query options if it has any;
  `src/lib/query-client.ts` turns off retries, refetching and staleness, and
  logout clears the cache.
- **Passkeys:** `src/lib/passkey.ts` creates a student's passkey and signs with
  it, or with whichever the student picks. `src/hooks/use-passkey-request.ts` is
  what logging in and deleting the account share: the API's nonce, one tap, and
  the signed body kept to send again.
- **Sign-up:** `src/features/sign-up`, outside the login gate; see
  [Signing up](#signing-up). Neither it nor the passkey's login imports
  `@repo/embedded-wallet`'s provider, so that one can be deleted.
- **Shared by features** (they can't import each other): `src/components`,
  `src/hooks`, `src/utils` (the request and passkey error texts, base64url) and,
  for tests, `src/testing` (the virtual authenticator, the `fetch` stub).
- **Routes** (file-based; regenerate `route-tree.gen.ts`): `/`, `/history`,
  `/payments/$signature` and `/profile` under the bottom navigation; `/scan` and
  `/pay?link=…` full screen, and `/delete-account`; `/sign-up` outside the gate.
  The login gate shows the login screen in place, so a deep link survives
  logging in. Navigation is blocked while paying.
- **Local state** that must survive reloads goes in a `createSampleStore`
  (`@repo/payments/sample-store`), not a state library.
- **Languages:** [`@repo/i18n`](../../packages/i18n/README.md), `wallet_`
  prefix.

## Signing up

Email, 6-digit code, create the passkey (first tap), activate the wallet (second
tap: the passkey names the guardian, then `POST /accounts/wallet`; see
[the flow](../../docs/architecture.md#creating-a-students-wallet)). Two taps
because Safari may want one per passkey prompt, so what the passkey signs
(`GET /accounts/wallet`, asked right after the code and refreshed every 2
minutes) is never fetched after a tap. Ready shows the address. The API also
sets the [session's cookie](../api/README.md#student-sessions), so the student
is logged in: going home lands inside. An email that already has a wallet is
offered the login instead.

- **One passkey per sign-up**: once an email has one, it's reused, as it may be
  the only key of a wallet that already landed. Only the API refusing it
  (`invalid_passkey`, `passkey_in_use`) gets a new one.
- **One code a minute**: entering the same email again within it goes back to
  the code already sent, without a request (the API would answer
  `rate_limited`).
- **The signed body is kept in memory** and sent again as it is after a lost
  answer or a 503. `signature_expired` asks for another tap.
- **A reload** (iOS drops the tab while the email is read) keeps, in
  `sessionStorage`, the email, when its code was sent and the passkey's
  credential id and public key. Never the email proof nor the body: past the
  code, the student asks for a new one. Cleared once the sign-up ends.

## Logging in with the passkey

One tap, nothing typed: the passkey signs `uallet:login:v1:<nonce>`
([why](../api/README.md#student-sessions)) and the API sets the session's
cookie.

- **The gate** (`StudentGate`) asks `GET /accounts/session` and shows the app,
  or the login in its place. A check that fails keeps a student who's in; with
  nothing known yet, it's the error screen.
- **The nonce** is asked when the login shows and every 3 minutes, never after a
  tap: Safari may want the passkey's prompt straight from it.
- **The signed body is kept in memory** and sent again as it is, with no prompt,
  after a lost answer, a 429 or a 5xx.
- **No passkey at hand:** the browser says the same when the prompt is closed
  and when the device has none, so the screen points to the other ways in.
  Changing phones (#108) and recovery (#109) aren't built yet.
- **A reload keeps the student in**: the cookie does, and nothing about the
  session is stored by the app. It ends after 30 days without use; opening the
  app, or coming back to it an hour or more later, counts them again.
- **Logging out** ends that session only, and needs the API: if it fails, the
  student stays in.
- Balance, history and profile work. There's no "Pay" (no button nor tab), and
  `/scan` and `/pay` say so without asking for the camera.

## Deleting the account

"Delete account", under "Log out" in Profile, opens `/delete-account` (not found
with the flag off). One button, and the passkey's prompt is the confirmation: it
signs `uallet:delete:v1:<nonce>`
([what's erased](../api/README.md#deleting-the-account)).

- **Only with nothing in the wallet.** With money it says how much and offers no
  button; while the balance loads the button is disabled, and if it can't be
  read there's a retry. No nonce is asked until it's zero. The API checks it
  anyway.
- **The nonce and the signed body** are handled like the
  [login's](#logging-in-with-the-passkey), and leaving is blocked while the
  request is on its way.
- **A 401** logs out saying only that the session ended: it may have, or an
  answer that was lost may have deleted the account.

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
`browser` (`*.browser.test.ts` and component tests, `*.test.tsx`, in English,
headless Chromium via [Browser Mode](https://vitest.dev/guide/browser/)). The
passkey tests use Chromium's virtual authenticator, through `cdp()` from
`vitest/browser`: no real device or password manager. The sign-up's and the
login's use a fake API that checks the passkey's answer as the real one does.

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
