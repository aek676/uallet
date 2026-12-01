# `wallet`

The student wallet app: log in with email or Google through [MetaMask Embedded Wallets](https://docs.metamask.io/embedded-wallets/) (formerly Web3Auth), which creates a Solana wallet on first login. The app reaches it only through [`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md) (see [Embedded wallet](#embedded-wallet)). Runs on Solana devnet.

## Setup

### 1. MetaMask Embedded Wallets dashboard

In the [dashboard](https://developer.metamask.io/), create a project and configure it:

- **Network:** Sapphire Devnet. Sapphire Mainnet doesn't allow `localhost` origins.
- **Allowed origins:** `http://localhost:5173` (the dev server port is pinned in `vite.config.ts`). The [merchant app](../merchant/README.md) logs in with the same project: add its origin too, `http://localhost:5175`.
- **Login methods:** email passwordless and Google.

Solana devnet doesn't need to be enabled in the dashboard: the chain is declared in the Web3Auth adapter of `@repo/embedded-wallet` (`src/web3auth/config.ts`), with the RPC from our env.

### 2. Environment variables

In development they come from Infisical: follow the one-time setup in the [root README](../../README.md#environment-variables). They are declared in [`.env.schema`](.env.schema):

| Variable                   | Notes                                                                                                        |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `VITE_WEB3AUTH_CLIENT_ID`  | Client ID from the dashboard.                                                                                |
| `VITE_SOLANA_RPC_URL`      | Solana devnet RPC (shared with merchant, in the root schema).                                                |
| `VITE_SOLANA_WS_URL`       | Solana devnet WebSocket (shared, in the root schema).                                                        |
| `API_PUBLIC_URL`           | Public URL of our [API](../api/README.md) (shared, in the root schema). The two below are derived from it.   |
| `VITE_API_URL`             | Where the wallet calls the API: `/api` (Vite's proxy) when `API_PUBLIC_URL` is on `localhost`, otherwise it. |
| `VITE_PAYMENT_REQUEST_URL` | `API_PUBLIC_URL` + `/pay`: the only endpoint whose links the wallet pays (shared with merchant).             |

Varlock validates them when Vite starts: `dev` and `build` fail instead of the app failing at payment time. Don't set `VITE_API_URL` or `VITE_PAYMENT_REQUEST_URL`: both come from `API_PUBLIC_URL`, so the wallet can't pay charges to one server and ask another for them.

**Everything here ends up in the browser bundle.** The client ID is public by design (the allowed origins protect it). A dedicated RPC URL embeds an API key: restrict it to your domains in the provider's dashboard.

### 3. Run

```sh
aube run dev --filter wallet
```

To talk to the API, run it too (`aube run dev --filter api`), or start everything with `aube run dev`.

## Embedded wallet

The login, the account and its signer come from [`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md); the app never imports `@web3auth/*` (lint forbids it).

- [`src/lib/embedded-wallet.ts`](src/lib/embedded-wallet.ts) is the one place that chooses the provider (Web3Auth) and passes it its config: `VITE_WEB3AUTH_CLIENT_ID`, the RPC URLs, the chain (`SOLANA_NETWORK` from `@repo/payments/config`) and the app's language. The adapter is imported statically: loading it with `import()` made the screens wait longer for the SDK (see the [package README](../../packages/embedded-wallet/README.md#choosing-a-provider)).
- `AppProvider` (`src/app/provider.tsx`) mounts its provider above the router.
- The login gate ([`src/app/routes/_authenticated.tsx`](src/app/routes/_authenticated.tsx)) reads `useEmbeddedWallet().session`: the loading screen, the load error screen (the SDK or the account failed to load), the login form, or the screen with the account. Behind it, `useConnectedAccount()` gives the address, the signer, the user and the API client.
- The login form (`features/auth`) calls `login()` straight from the click or submit; the account card logs out with `logout()`. The university email check and the texts are the app's.

## API

The wallet calls our [API](../api/README.md) at `VITE_API_URL`, derived from `API_PUBLIC_URL` (root schema):

- **In dev, `VITE_API_URL` is `/api`, which Vite proxies** to `API_PUBLIC_URL` (`http://localhost:5177`), without the `/api` prefix (`server.proxy` in [`vite.config.ts`](vite.config.ts); `preview` reuses it). No CORS needed, and it also works through the phone tunnel.
- **Outside `localhost`, `VITE_API_URL` is `API_PUBLIC_URL`.** Serve the API under the wallet's origin (a reverse proxy, e.g. `https://<wallet>/api`), or add CORS to the API for the wallet's origin.

**Session.** The client and the session live in [`@repo/api-client`](../../packages/api-client/README.md), shared with the merchant app. [`src/lib/api-client.ts`](src/lib/api-client.ts) builds the wallet's (`kind: "wallet"`, `VITE_API_URL`): `getApiSession({ identity, address })` trades the identity token for the API's own session, which lasts an hour. `identity` is an `IdTokenSource` (`getIdToken()`), which the login gate adapts from Web3Auth (`web3Auth.getAuthTokenInfo()`). The session stays in memory only, one per address, and is renewed a minute before it expires. `getApiSession` rejects with `ApiSessionError` (`status`, and `code`, typed from the API's error codes; on a 429 `rate_limited`, also `retryAfterMs`).

**Requests.** Behind the login, call the API through `api` from `useConnectedAccount()` (`#/hooks/use-connected-account`), never with a bare `fetch`. The login gate (`src/app/routes/_authenticated.tsx`) builds it once per account with `apiClient({ identity, address })` from `#/lib/api-client`, so features don't touch the embedded wallet. It is an [Eden Treaty](https://elysiajs.com/eden/treaty/overview) client typed from the API's `App` type, which sends the session as bearer and, on a 401 (the API's session key changed, or the clocks disagree), opens a new one and retries once. Paths, bodies, responses and status codes are checked against the API's routes. Treaty returns HTTP errors as values, `{ data, error }`:

```ts
const { api } = useConnectedAccount();
const { data, error } = await api.wallet.me.get();

if (error) {
  // error.status is a status the route declares and error.value its body,
  // or 503 with what was thrown in error.value (see below)
  return;
}
data.address; // typed
```

When the session can't be opened or the API can't be reached, there is no HTTP response: Treaty reports `error.status` 503, outside the route's types, with `response` undefined and the cause in `error.value` (an `ApiSessionError` when the session failed, e.g. the identity token expired and the user must log in again).

The wallet imports neither Eden nor the API: only `@repo/api-client` does, the API for its types only, so no server code reaches the bundle (see the [package README](../../packages/api-client/README.md#the-apis-types), which also explains the `Bun` types the API brings and why lint forbids the `Bun` global here). Changing a route in the API changes these types, so `lint` here fails where the wallet no longer matches.

`ConnectedLayout` (`src/app/routes/_authenticated.tsx`) opens the session as soon as the Solana account is connected (`useWarmApiSession`), without blocking: no feature uses the API yet, so a failure shows nothing to the user, only a console warning in dev.

## Test funds (devnet)

Log in, copy your address from the app and request:

- **SOL** for network fees: [faucet.solana.com](https://faucet.solana.com)
- **EURC** to pay with: [faucet.circle.com](https://faucet.circle.com) (EURC, Solana Devnet)

## Routes

[TanStack Router](https://tanstack.com/router) with file-based routes in `src/app/routes` (the Vite plugin regenerates `src/app/route-tree.gen.ts` on `dev` and `build`; it's committed). The URL says which screen is open; a payment in flight, its signature and timing stay in React.

| Path          | Screen                                                      |
| ------------- | ----------------------------------------------------------- |
| `/`           | Balance, paste a link or open the scanner, account, metrics |
| `/scan`       | The QR scanner                                              |
| `/pay?link=…` | Confirmation and result of paying the `solana:` link        |
| (any other)   | Not found, with a link home                                 |

- **Login on a deep link.** Every screen sits behind `_authenticated`, a layout that shows the login form in place of the screen instead of redirecting. Login is a popup, so a `/pay?link=…` opened while logged out is still there after logging in.
- **The link is checked again on `/pay`**, with the same schema as when pasting or scanning: a URL can be typed by anyone. An invalid one shows why and a way back.
- **Back and refresh.** A scanned code replaces `/scan` in the history, and leaving `/pay` replaces it with `/`, so back doesn't reopen the camera or the charge. Refreshing `/pay` after paying shows the confirmation again, without **Pay**: the device remembers the payments it sent (`sentPayments`, the last 50 in `localStorage`), so it says the charge is paid, or that we don't know how the payment ended, without waiting for the RPC.
- **While paying, navigation is blocked** (back, links, and reload or close with the browser's prompt): the outcome of a sent payment decides whether paying again is safe.

A static deploy must serve `index.html` for every path (SPA fallback), or a refresh or deep link outside `/` returns 404. `dev` and `preview` already do it.

## Languages

English by default, Spanish as an option. The language is the one picked in the header menu, else the browser's if it's Spanish, else English. Changing it reloads the page.

- The texts and the [Paraglide JS](https://paraglidejs.com) project live in [`@repo/i18n`](../../packages/i18n/README.md), with the `wallet_` prefix for this app's. This app compiles them into `src/paraglide` (git-ignored): the Vite plugin on `dev`, `build` and `test`, and `codegen` for `lint`.
- `m.<key>()` from `#/paraglide/messages.js` returns a text in the current language.
- Amounts, numbers and dates go through `#/lib/format`, in `en-US` or `es-ES`.
- Texts built outside a render (Zod errors, lookup tables) are functions, so they come out in the language at the time they're used.
- Tests run outside a browser, so they get English.
- Paraglide also saves the detected language on the first visit (`localStorage`, `uallet:locale`): a device keeps the language it first opened with until someone picks another.
- Web3Auth's own screens (the email code) get the app's language: `src/lib/embedded-wallet.ts` passes it to the adapter (`language`).

## Paying

1. **Scan QR code** (`/scan`) or paste the `solana:` link on `/`, from the [merchant app](../merchant/README.md).
2. The link is checked (`createPaymentLinkSchema`): it must be a Solana Pay [transaction request](https://solana.com/docs/tools/solana-pay/specification/version1#specification-transaction-request) to `VITE_PAYMENT_REQUEST_URL`, with a charge in `PAYMENT_TOKEN`, a `reference`, and not to yourself. The charge (recipient, amount, reference, label, message) is in the link's query, so the wallet reads it without any request. Any other link, including the old transfer requests (`solana:<recipient>?amount=…`), is invalid. The wallet then opens `/pay?link=…` with it.
3. The confirmation screen shows the amount, the concept, the merchant name and its **full** address. Meanwhile it asks once whether a successful transaction already mentions the charge's `reference`: if so, it says the charge is already paid, links it and hides **Pay**.
4. **Pay** ([`sendPayment`](src/features/pay/utils/send-payment.ts)):
   1. Asks the API for the transaction (`POST /pay` with the charge as query and `{ account }`, through `apiClient`) and, at the same time, our RPC for the latest blockhash (`confirmed`). It never fetches the link's URL, as Solana Pay would: that it is our endpoint is already checked, the session only goes to our API, and the API is that endpoint (checked on load, see [Environment variables](#2-environment-variables)). The query it sends is the charge it read, so a parameter it doesn't know is dropped.
   2. **Checks it**: it builds the same payment itself (`buildPaymentTransaction` from `@repo/payments`, with the API's blockhash) and compares the bytes. Web3Auth signs without asking, so this is what stops a wrong or compromised API from getting anything else signed. A wallet that changes the transaction while signing is rejected too.
   3. Builds it again with its own blockhash: the API's transaction comes unsigned, and Solana Pay then has the wallet set the latest blockhash itself. Once the API signs as fee payer, the wallet will have to keep the API's instead.
   4. Signs it with the embedded wallet and sends it through our RPC (`sendAndConfirmTransaction`, with the preflight simulation), waiting for `confirmed`. The success screen says how long it took.

The check needs the API and the wallet to build the transaction the same way: deploy them with the same `@repo/payments`. If they differ, every payment fails ("not paid") until both match.

No priority fee is added: devnet isn't congested, so its effect can't be measured there (confirmation already takes ~0.8 s without it). To decide on mainnet.

The student pays the network fee (~5,000 lamports), plus the rent of the merchant's token account the first time anyone pays that merchant (~0.0015 SOL).

If a payment fails, the screen says whether the money moved:

| Message                                          | Paying again                                                                                           |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| Not enough EURC / not enough SOL / not paid      | Safe: it was never sent (the API failed, the check failed, signing failed) or the network rejected it  |
| "We don't know whether the payment went through" | Disabled: the transaction was signed and may have landed. Check the balance or the Explorer link first |

### Scanner

The reader (`barcode-detector` ponyfill + `zxing-wasm`) and its `.wasm` (~414 kB gzip) load only when the scanner opens, and the `.wasm` is served from the app, not a CDN. `zxing-wasm` is pinned in the catalog to the exact version `barcode-detector` uses.

### On a phone

The camera only works in a secure context: `localhost` or HTTPS. To try the app on a phone, expose the dev server through an HTTPS tunnel with [OpenTunnel](https://opentunnel.xyz):

```sh
curl -fsSL https://opentunnel.xyz/install | sh   # once, installs to ~/.local/bin
aube run dev --filter wallet
opentunnel route add localhost:5173     # prints https://<route>.<tunnel>.opentunnel.xyz
```

- Use `localhost:5173`, not a bare `5173`: a bare port means `127.0.0.1`, and Vite may listen only on `::1`.
- The route is saved and its URL stays the same: add it once, `opentunnel status` shows it again. Keep the random route name (no `--name`): the route name is what keeps the URL private, and anyone with it reaches your dev server.
- Add that origin to the **allowed origins** in the MetaMask Embedded Wallets dashboard, or login fails.
- Vite already accepts `*.opentunnel.xyz` hosts (`server.allowedHosts` in [`vite.config.ts`](vite.config.ts)); any other tunnel needs its host added there.
- `opentunnel route remove <route>` or `opentunnel down` when you're done.

To pay from the phone, tunnel the [merchant](../merchant/README.md#on-a-phone-or-tablet) too, or show its QR code on your computer's screen.

## Metrics

Each payment records how long it took from the tap, by stage, and the last 50 stay on the device (`localStorage`). The **Metrics** card at the bottom shows the median and p95 of each stage and the last payments, with a button to clear them.

| Stage   | What it covers                                                                |
| ------- | ----------------------------------------------------------------------------- |
| Prepare | Asking the API for the transaction and the RPC for the blockhash, checking it |
| Sign    | The embedded wallet (Web3Auth) signing                                        |
| Confirm | Sending it and waiting for `confirmed`                                        |

Measured on devnet's public RPC (39 payments of 0.01 EURC, in two runs, from a desktop browser), **before the API built the transactions**: then Prepare was building the transaction in the wallet, fetching the blockhash and simulating it, and the simulation now happens as the preflight of sending, in Confirm. They need measuring again with the API:

| Stage   | p50     | p95     | max    |
| ------- | ------- | ------- | ------ |
| Total   | ~1.0 s  | ~1.2 s  | 3.9 s  |
| Prepare | ~170 ms | ~200 ms | 204 ms |
| Sign    | 10 ms   | 21 ms   | 55 ms  |
| Confirm | ~800 ms | ~1.1 s  | 3.7 s  |

## Known issues

- **Web3Auth signs without asking.** The confirmation screen is the student's only check, so it shows the full address and warns that the merchant name isn't verified: whoever creates the link writes it. Verified merchants come with the merchant registry (phase 2).
- **The "already paid" check is best effort.** It answers about 1.3 s after the confirmation shows up and doesn't wait for it, so a fast tap can still pay twice, and so can two devices paying at the same time. A failed check doesn't block paying. Payments sent from this device don't depend on it (`sentPayments`), except one whose page was reloaded or closed mid-payment despite the browser's prompt: it isn't recorded until it ends. Anyone can mention a reference in a transaction, so someone else can make a charge look paid: the message tells the student to ask for a new one.
- Only the email form checks for a university address (`@ual.es`, `@inlumine.ual.es`), and only client-side. Google accepts any account. The real restriction belongs in the dashboard (a Google connection limited to the university domain).
- Web3Auth's own issues are in the [`@repo/embedded-wallet` README](../../packages/embedded-wallet/README.md#known-issues): it only signs `legacy` and v0 transactions (so payments can't use v1 yet), logging out reloads the page, and waits up to 10 s for an API session being opened.
