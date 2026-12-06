# `merchant`

The shop app: log in, type the amount, show the Solana Pay QR code the student scans with the [wallet](../wallet/README.md) and see when it's paid. Runs on Solana devnet.

Merchants log in with email or Google through [MetaMask Embedded Wallets](https://docs.metamask.io/embedded-wallets/) (formerly Web3Auth), with the wallet's project, through [`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md). The account's address receives the payments, and only an address registered in the [merchant registry](../../tools/registry/README.md) gets past the login (see [Login](#login)).

## Setup

### 1. MetaMask Embedded Wallets dashboard

The merchant app logs in with the wallet's project (one client ID, see the [wallet's setup](../wallet/README.md#1-metamask-embedded-wallets-dashboard)). Add its origin to the project's **allowed origins**: `http://localhost:5175` (the dev server port is pinned in `vite.config.ts`), and the tunnel's URL to open it on a phone (see [On a phone or tablet](#on-a-phone-or-tablet)).

### 2. Environment variables

In development they come from Infisical: follow the one-time setup in the [root README](../../README.md#environment-variables). They are declared in [`.env.schema`](.env.schema):

| Variable                  | Notes                                                                                                                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VITE_WEB3AUTH_CLIENT_ID` | Client ID of the MetaMask Embedded Wallets project, the wallet's (Infisical's `WEB3AUTH_CLIENT_ID`). Public by design: the dashboard's allowed origins protect it. |
| `VITE_SOLANA_RPC_URL`     | Solana devnet RPC, to detect payments (shared with wallet, in the root schema).                                                                                    |
| `VITE_SOLANA_WS_URL`      | Solana devnet WebSocket (shared, in the root schema).                                                                                                              |
| `API_PUBLIC_URL`          | Public URL of our [API](../api/README.md) (shared, in the root schema). `VITE_API_URL` is derived from it.                                                         |
| `VITE_API_URL`            | Where the app calls the API: `/api` (Vite's proxy) when `API_PUBLIC_URL` is on `localhost`, otherwise it. Don't set it.                                            |

Varlock validates them when Vite starts. **Everything here ends up in the browser bundle.** A dedicated RPC URL embeds an API key: restrict it to your domains in the provider's dashboard. The merchant's address and name aren't configured: they are the logged-in account's, and its attestation's.

### 3. Run

The login needs the [API](../api/README.md), so run both (`aube run dev` alone starts every app):

```sh
aube run dev -- --filter merchant --filter api
```

It runs on `http://localhost:5175`.

### 4. Register the merchant

Log in with an account different from the student one you pay with: a person gets the same address in both apps, and the wallet refuses to pay itself. The first time, the app shows "This account isn't a registered merchant" with the account's address. Copy it and register it with [`tools/registry`](../../tools/registry/README.md) (needs the registry's authority keypair):

```sh
aube run --filter registry merchant:add -- --address <merchant address> --name "Cafetería Central"
```

Then "Check again". The name is the one the student sees when paying (Solana Pay `label`). The account needs no funds: it only receives, and registering creates its token account.

### On a phone or tablet

To open it on another device, expose the dev server through an HTTPS tunnel with [OpenTunnel](https://opentunnel.xyz):

```sh
curl -fsSL https://opentunnel.xyz/install | sh   # once, installs to ~/.local/bin
opentunnel route add localhost:5175     # prints https://<route>.<tunnel>.opentunnel.xyz
```

Use `localhost:5175`, not a bare `5175` (that means `127.0.0.1`, and Vite may listen only on `::1`). The route is saved and keeps its URL; keep the random name, since anyone with the URL reaches your dev server. Vite already accepts `*.opentunnel.xyz` hosts (`server.allowedHosts` in [`vite.config.ts`](vite.config.ts)). Remove it with `opentunnel route remove <route>`.

## Login

- [`src/lib/embedded-wallet.ts`](src/lib/embedded-wallet.ts) chooses the provider (Web3Auth) and passes it its config, as the wallet does: `VITE_WEB3AUTH_CLIENT_ID`, the RPC URLs, the chain (`SOLANA_NETWORK`) and the app's language. The app never imports a provider's SDK (lint enforces it).
- The login form is the wallet's, with email or Google, and any email: what makes an account a merchant is the registry, not its email.
- `MerchantAccessProvider` ([`src/hooks/use-merchant-access.tsx`](src/hooks/use-merchant-access.tsx)), above the router, follows `useEmbeddedWallet().session` and, once logged in, opens the merchant session and reads `GET /merchant/me` (`getMerchant`, [`src/api/get-merchant.ts`](src/api/get-merchant.ts)). It does so once per login and when the user asks, never on its own: each attempt reads the registry on-chain and counts against the API's [rate limits](../api/README.md#rate-limits).
- The login gate ([`src/app/routes/_authenticated.tsx`](src/app/routes/_authenticated.tsx)) shows, in place of the route:

| Access                                                                     | Screen                                                                                             |
| -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| The SDK is starting, or the API is checking the account                    | Loading.                                                                                           |
| The SDK or the account failed to load                                      | "Couldn't load the app", with "Retry" (reloads the page).                                          |
| Logged out                                                                 | The login form.                                                                                    |
| No attestation (a 403 `not_a_merchant` from the session or `/merchant/me`) | "This account isn't a registered merchant", with its address to copy, "Check again" and "Log out". |
| The identity token expired (24 h after logging in)                         | "Your session has expired": log out and in again.                                                  |
| The API, the network or the registry didn't answer, or a 429               | "Couldn't check your merchant account", with "Retry".                                              |
| A registered merchant                                                      | The route, and the metrics.                                                                        |

- Behind it, `useMerchant()` gives the merchant: its address and the name of its attestation. The header shows the name, and a logout button once logged in. Logging out reloads the page (see the [`@repo/embedded-wallet` known issues](../../packages/embedded-wallet/README.md#known-issues)).

## API

The app calls our [API](../api/README.md) at `VITE_API_URL`, as the wallet does: in dev it is `/api`, which Vite proxies to `API_PUBLIC_URL` without the prefix (`server.proxy` in [`vite.config.ts`](vite.config.ts)), so it also works through the tunnel; elsewhere, serve the API under the app's origin or add CORS for it.

The client and the session come from [`@repo/api-client`](../../packages/api-client/README.md): [`src/lib/api-client.ts`](src/lib/api-client.ts) builds the app's (`kind: "merchant"`). The API opens a merchant session (`POST /auth/merchant-session`, 12 h, in memory only) only for an address with a valid attestation. The app creates a charge with `POST /charges`, reads it with `GET /charges/:reference` (a reload does), cancels it with `POST /charges/:reference/cancel` and reports a detected payment with `POST /charges/:reference/payment`, all with the merchant session: a merchant removed from the registry loses access within a minute. The API answers the report with the charge's record; when it says `paid`, it verified the same transaction at `finalized` and a second build gets a 409.

Server state goes through [TanStack Query](https://tanstack.com/query): the API calls are in `src/api` (the merchant check) and `src/features/charge/api` (one file per operation, with its query options and its hook: `useCharge`, `useCreateCharge`, `useCancelCharge`; the hook takes the client from context). The hooks in `hooks/` only turn a query into screen states (`useChargeRecord`). The merchant check (`src/api/get-merchant.ts`) has no hook: it is the query that opens the login gate, so the client the hooks need only exists once it passes, and only `MerchantAccessProvider` runs it (`useMerchant()` gives the checked merchant). Each call is one line that ends in `.then(unwrap)` and rejects with an `ApiError` (see [`@repo/api-client`](../../packages/api-client/README.md#errors)); the caller decides what it means: `useChargeRecord` turns a 404 into "not found", `MerchantAccessProvider` reads a failed check with `merchantCheckFromError`, the charge screen reads a refused cancel with `notCancellableStatusOf` and `reportPaymentUntilAgreed` a refused payment with `paysAnotherCharge`. Reads are queries (`GET /charges/:reference`, `GET /merchant/me`) and creating and cancelling a charge are mutations. [`src/lib/query-client.ts`](src/lib/query-client.ts) turns off retries, refetching on focus or reconnect and staleness: each read costs an API call, and a charge changing state under the user's feet is worse than a stale one. A charge isn't kept once its screen closes (`gcTime: 0`), so opening it always reads its current state. Query keys start with the account's address and logging out clears the cache. The wait for a payment (`reportPaymentUntilAgreed`) is a process with its own deadlines, not a query: it stays a plain function.

## Routes

File-based routes with [TanStack Router](https://tanstack.com/router), in `src/app/routes`. The Vite plugin regenerates `src/app/route-tree.gen.ts` on `dev` and `build`; it's committed, so `lint` type-checks without running Vite. Every screen is behind the login gate (`_authenticated`, a layout without a path), so the URL is still there after logging in.

| Path                                     | Screen                        |
| ---------------------------------------- | ----------------------------- |
| `/`                                      | New charge form.              |
| `/charges/$reference`                    | The QR code, until it's paid. |
| Anything else, or an invalid `reference` | "This page doesn't exist".    |

The URL names only the charge's `reference`: the API serves the amount, token, concept and status, and the recipient and label come from the logged-in merchant (its address and attestation), so an edited link can't send the payment elsewhere. Reloading the QR page shows the same charge (once the login gate lets the merchant through again) and keeps watching for its payment, and finds one that landed meanwhile (the watcher looks back). Another merchant gets "This charge can't be found": the API only serves a merchant its own charges. A reloaded paid charge shows "Paid" again, without counting it twice in the metrics. Back from the QR leaves the charge open (payable) until it expires: only "Cancel" closes it. "Cancel" and "New charge" replace the history entry, so back or forward never bring a closed charge back.

`vite dev` and `vite preview` serve `index.html` for every path. A static deploy needs the same SPA fallback, or reloading `/charges/…` gives a 404.

## Languages

English by default, Spanish as an option. The language is the one picked in the header menu, else the browser's if it's Spanish, else English. Changing it reloads the page.

- The texts and the [Paraglide JS](https://paraglidejs.com) project live in [`@repo/i18n`](../../packages/i18n/README.md), with the `merchant_` prefix for this app's. This app compiles them into `src/paraglide` (git-ignored): the Vite plugin on `dev`, `build` and `test`, and `codegen` for `lint`.
- `m.<key>()` from `#/paraglide/messages.js` returns a text in the current language.
- Amounts, numbers and dates go through `#/lib/format`, in `en-US` or `es-ES`.
- Texts built outside a render (Zod errors, lookup tables) are functions, so they come out in the language at the time they're used.
- Tests in Node (`*.test.ts`) run outside a browser, so they get English. The browser tests (`*.test.tsx`) would detect the machine's language, so [`src/testing/browser-setup.ts`](src/testing/browser-setup.ts) pins it to English; they still assert with `m.<key>()`.
- Paraglide also saves the detected language on the first visit (`localStorage`, `uallet:locale`): a device keeps the language it first opened with until someone picks another.

## Charges

- Amount: up to 2 decimals, at most €100 (`MAX_CHARGE_EUROS`), so a typo can't become a big charge.
- Concept: optional, at most 60 characters.
- These rules live in `@repo/payments/charge`, shared with the API; the form only adds the parsing of what is typed (comma or dot) and the texts. It goes in the charge's `message`: the student sees it, but it isn't stored on-chain.
- Every charge gets a new `reference`, the address the merchant uses to find the payment. The API makes it when it creates the charge.
- The QR is a Solana Pay [transaction request](https://solana.com/docs/tools/solana-pay/specification/version1#specification-transaction-request) to the API: `solana:` and the URL-encoded `<endpoint>/<reference>` that `POST /charges` returns (`encodeChargeLink`). It carries only the reference: the wallet reads the charge from the API and the merchant finds and validates the payment on-chain by that reference.

The short link makes the QR much smaller. Measured with the endpoint `https://api.example.com/pay`, the label "Cafetería Central", the concept "Café con leche", `PAYMENT_TOKEN` and a 44-character reference (byte mode, ECC M, the level `QRCodeSVG` uses; both links are pure ASCII):

| Link                            | Characters | QR version | Modules |
| ------------------------------- | ---------- | ---------- | ------- |
| Before: the charge in the query | 319        | 14         | 73×73   |
| Now: `solana:…/pay/<reference>` | 89         | 6          | 41×41   |

With `http://localhost:5177/pay` the links are the same length: both endpoints encode to 35 characters. To reproduce it, count the link's characters and look up the byte/ECC-M capacity in ISO/IEC 18004 (version 6 holds 106 bytes, version 13 holds 312 and version 14 holds 364), or read the `viewBox` of the rendered `QRCodeSVG`.

The QR code is always black on white, even in dark mode: many phone cameras can't read an inverted QR. "Copy link" copies the `solana:` link, in case a camera fails.

## Payment detection

While the QR code is on screen, the app watches the chain for the payment (`waitForPayment`):

1. It subscribes to the transactions that mention the charge's `reference` (`logsSubscribe` at `confirmed`), the fast path. Notifications for simulated transactions (all-zero signature) are skipped.
2. It also asks for them every second (`getSignaturesForAddress`): RPCs drop notifications and connections, and this finds what landed before subscribing too. If the subscription can't connect or breaks, this keeps going on its own.
3. Each transaction is fetched at `finalized` and checked with `validatePayment` (`@repo/payments`): it succeeded, it includes the `reference`, and the merchant's token accounts for `PAYMENT_TOKEN` received **exactly** the amount. Anything else is ignored and the charge keeps waiting.
4. Once a payment validates, the app reports its signature to `POST /charges/:reference/payment` and waits for the API's record to say `paid` with that signature (a few short retries, still under "Checking the payment…"). Each attempt has its own 10 s deadline, above the API's 5 s RPC timeout, that covers the whole attempt, opening the API session included: an attempt that stalls counts as a failed try and the next retry follows, so the wait is bounded. Leaving the screen aborts the request in flight and ends the wait at once. If the API refuses (409 `payment_pays_another_charge`: that transaction already paid another charge of the merchant, e.g. one transfer listing two references), the screen ignores that transaction, goes back to "Waiting for payment…" and keeps waiting for another one (refused signatures are remembered, also when listening restarts). The same goes if the API says the charge is already paid by a different signature: the receipt shown is always the API's, so the watcher finds the transaction it credited. If the API doesn't answer in time, it shows "Paid" anyway: the merchant's own check at `finalized` is final. The report is what makes the API record the payment and refuse a second build.

So "Paid" means the payment can't be reverted. On devnet and mainnet `finalized` reports the same slot as `confirmed`, so it costs no time.

### `confirmed` or `finalized` for the subscription

Measured with a probe that subscribed at both levels to each of 39 real payments (two runs, devnet's public RPC):

- Both notifications arrive at the same time: `finalized` minus `confirmed` is −1 ms (median), never more than 7 ms apart.
- `finalized` loses more: 6 of 32 notifications against 4 of 39 for `confirmed` (11-20% against 2-5% on a busy address).
- A `finalized` subscription also gets the notification of the wallet's **simulation**, ~200 ms after the tap, in 12 of 39 payments. It's not a payment: before skipping it, it showed "Checking the payment…" too early.
- The transaction could always be fetched at `finalized` as soon as the notification arrived (32 of 32 where the probe could check).

Hence: announce at `confirmed`, read and validate at `finalized`.

| Screen                  | Meaning                                                                                                                                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Waiting for payment…"  | Listening.                                                                                                                                                                                                                                                                                  |
| "Checking the payment…" | A transaction mentions the charge and is being validated or reported to the API. Cancel is disabled meanwhile. It wins over expiry: if the charge expired meanwhile, the screen shows this (without the QR code) instead of "Expired" until the payment is accepted or refused.             |
| "Paid"                  | The payment validated at `finalized` and was reported to the API (it agreed, or didn't answer: the merchant's check is final). A transaction the API refuses because it paid another charge never gets here. With how it was detected and a link to the Explorer. "New charge" starts over. |
| "We stopped listening…" | The RPC stopped answering (3 failed look-backs in a row). "Retry" listens again and finds a payment that landed meanwhile.                                                                                                                                                                  |

## Metrics

Each detected payment records how it was announced (subscription or look-back) and how long fetching and validating it took. The last 50 stay on the device and the **Metrics** card at the bottom shows them, with a button to clear them.

The end-to-end time (the student's tap to "Paid") can't be computed in the apps: they run on different devices with different clocks. It was measured with both apps in one browser, on devnet's public RPC (39 payments of 0.01 EURC):

| Detected by                   | Payments | "Paid" after the wallet's "Payment complete" | Tap to "Paid" (p50) |
| ----------------------------- | -------- | -------------------------------------------- | ------------------- |
| Notification                  | 33       | ~70 ms (p95 84 ms)                           | ~1.0 s              |
| Look-back (notification lost) | 6        | 1.0-1.8 s                                    | ~2.3 s              |

Validating takes ~70 ms (p95 82 ms). With a notification, the merchant knows within ~0.1 s of the student.

## Tests

`aube run test --filter merchant` runs two [Vitest projects](https://vitest.dev/guide/projects) (both defined in [`vite.config.ts`](vite.config.ts), inheriting its plugins):

| Project   | Files        | Runs in                                                                                                                                                                                                |
| --------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `unit`    | `*.test.ts`  | Node: logic with fake timers and a stubbed `fetch`.                                                                                                                                                    |
| `browser` | `*.test.tsx` | Headless Chromium, through [Vitest Browser Mode](https://vitest.dev/guide/browser/): components and hooks, rendered with [`vitest-browser-react`](https://github.com/vitest-dev/vitest-browser-react). |

A test that renders React goes in a `.test.tsx`; everything else stays in Node. Browser Mode can't `vi.spyOn` a module's exports: mock a module with `vi.mock(import("#/…"), factory)`. When a browser test imports a dependency for the first time, Vitest may report "optimized dependencies changed" and reload: add it to the `browser` project's `optimizeDeps.include` in [`vite.config.ts`](vite.config.ts), so a cold cache (CI) doesn't fail the run.

The browser project needs Chromium, which Playwright downloads once to `~/.cache/ms-playwright` (CI caches the download, keyed by Playwright's version, and still installs the system libraries with `--with-deps`):

```sh
aube --filter merchant exec playwright install chromium
```

## Known issues

- **Devnet's public RPC drops notifications.** 6 of 39 payments were found by looking back, about 1.2-1.5 s later than by notification. To measure with a dedicated RPC.
- **Devnet's public RPC limits per IP**: 5 WebSocket connections (a closed one keeps counting for ~60 s), and 10 `getSignaturesForAddress` or `getTransaction` requests per 10 s. One merchant looking back every second uses most of the latter. Every device behind the campus network shares one public IP, so a real deployment needs a dedicated RPC.
- A payment of any other amount is never accepted: the charge keeps waiting and the money stays with the merchant, to refund by hand.
- **A payment nobody reports isn't recorded.** The API verifies what an app reports; it doesn't watch the chain. If both apps close before reporting (or their RPC fails first), the charge stays pending, and the wallet's best-effort "already paid" check may not stop a second payment. The merchant still shows "Paid" if it sees the transaction later. If the API doesn't answer the report, the merchant shows "Paid" anyway: its check at `finalized` is final. Only an explicit refusal (the transaction paid another charge) stops it.
