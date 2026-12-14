# `merchant`

The shop app: log in, type the amount, show the Solana Pay QR the student scans with the [wallet](../wallet/README.md) and see when it's paid. Solana devnet. Merchants log in with the wallet's Web3Auth project, through [`@repo/embedded-wallet`](../../packages/embedded-wallet/README.md); the account's address receives the payments, and only an address in the [merchant registry](../../tools/registry/README.md) gets past the login. How a payment works: [`docs/architecture.md`](../../docs/architecture.md#payment-flow).

## Setup

1. **Dashboard.** Same project as the [wallet's setup](../wallet/README.md#setup): add `http://localhost:5175` (and a tunnel's URL, for a phone) to its **allowed origins**.
2. **Variables**, from Infisical ([root README](../../README.md#environment-variables)), declared in [`.env.schema`](.env.schema). `VITE_WEB3AUTH_CLIENT_ID` is the wallet's; `VITE_API_URL` is derived from `API_PUBLIC_URL` (don't set it). Everything here ends up in the bundle. The merchant's address and name aren't configured: they're the logged-in account's and its attestation's.
3. **Run.** The login needs the API: `aube run dev -- --filter merchant --filter api` (http://localhost:5175).
4. **Register the merchant.** Log in with an account other than the student one you pay with (a person has the same address in both apps, and the wallet refuses to pay itself). The app shows "This account isn't a registered merchant" with its address: register it with [`tools/registry`](../../tools/registry/README.md) (needs the authority's keypair) and press "Check again":

   ```sh
   aube run --filter registry merchant:add -- --address <merchant address> --name "Cafetería Central"
   ```

   The name is what the student sees when paying. The account needs no funds: registering creates its token account.

**On a phone or tablet**: tunnel with OpenTunnel as in the [wallet](../wallet/README.md#on-a-phone) (`opentunnel route add localhost:5175`); Vite accepts `*.opentunnel.xyz`.

## Code

- **Login:** `src/lib/embedded-wallet.ts` picks the provider, as in the wallet. `MerchantAccessProvider` (`src/hooks/use-merchant-access.tsx`), above the router, opens the merchant session and reads `GET /merchant/me` once per login and when the user asks, never on its own: each attempt reads the registry on-chain and counts against the API's [rate limits](../api/README.md#rate-limits). The login gate (`src/app/routes/_authenticated.tsx`) shows loading, error, the login screen, "not a registered merchant" (403 `not_a_merchant`, with the address to copy), "session expired" (the identity token lasts 24 h), "couldn't check your account" (API, network, registry or 429; Retry) or the route. Behind it, `useMerchant()` gives the address and attested name. Any email logs in: the registry makes a merchant, not the email.
- **API:** through [`@repo/api-client`](../../packages/api-client/README.md) (`kind: "merchant"`, session in memory, 12 h). Reads are TanStack Query queries and creating or cancelling a charge are mutations, in `src/api` (the merchant check, which has no hook: only `MerchantAccessProvider` runs it) and `src/features/charge/api` (one file per operation). `src/lib/query-client.ts` turns off retries, refetching and staleness (a charge changing under the user's feet is worse than a stale one) and charges aren't kept once their screen closes. `reportPaymentUntilAgreed` is a process with its own deadlines, not a query. Callers decide what an `ApiError` means (`merchantCheckFromError`, `notCancellableStatusOf`, `paysAnotherCharge`).
- **Routes** (file-based; `route-tree.gen.ts` is committed): `/` is the charge form (keypad or keyboard) and `/settings` the shop, language, account and metrics, both with the navigation (`_authenticated._shell`, laid out as shadcn's `sidebar-16` block: header and sidebar from tablets up, sized by `--header-height`, bottom bar on phones, and a skip link to the content); `/charges/$reference` is the QR, with only the merchant's name above it. Going to another screen focuses its `h1` (`useFocusOnNavigation`), so a screen reader announces it. An error shows inside the screen's layout; above the layouts (the root, the login gate, a charge) the route brings its own. The URL names only the reference: the API serves the charge and the recipient and label come from the logged-in merchant, so an edited link can't send the payment elsewhere. Another merchant's charge is "can't be found". Reloading keeps watching and finds a payment that landed meanwhile. Back leaves the charge payable until it expires: only "Cancel" closes it. A static deploy needs the SPA fallback.
- **Languages:** see [`@repo/i18n`](../../packages/i18n/README.md); `merchant_` prefix. Browser tests pin English in [`src/testing/browser-setup.ts`](src/testing/browser-setup.ts).

## Charges

- Amount: up to 2 decimals (keypad and field refuse a third), at most €100 (`MAX_CHARGE_EUROS`); concept optional, at most 60 characters. The rules are `@repo/payments/charge`, shared with the API; the form only parses what's typed and adds the texts. The concept goes in the charge's `message`, not on-chain.
- Every charge gets a new `reference` (made by the API) to find the payment on-chain.
- The QR is `solana:` + the URL-encoded `<endpoint>/<reference>` that `POST /charges` returns (`encodeChargeLink`): the reference only. That makes it much smaller: 89 characters, QR version 6 (41×41), against 319 characters, version 14 (73×73) with the charge in the query.
- The QR is always black on white: many phone cameras can't read an inverted one. "Copy payment link" copies the `solana:` link, in case a camera fails.
- "Received at" is when the API recorded the payment, if it had when the charge opened and it's the same transaction (the watcher only finds it again, maybe on another device), otherwise when the watcher detected it; with the date if it wasn't today.

## Payment detection

While the QR is on screen (`waitForPayment`): a `logsSubscribe` at `confirmed` for the reference (fast path) and, always on, a poll every second with `getSignaturesForAddress` (RPCs drop notifications and connections; it also finds what landed before subscribing). Notifications for the wallet's simulation (all-zero signature) are skipped. Each transaction is fetched at `finalized` and checked with `validatePayment`: it succeeded, includes the reference and the merchant's token accounts received **exactly** the amount; anything else is ignored and the charge keeps waiting.

A validated payment is reported to `POST /charges/:reference/payment`, retrying a few times; each attempt has its own 10 s deadline (above the API's 5 s RPC timeout). If the API refuses (409 `payment_pays_another_charge`) the screen ignores that transaction and keeps waiting, remembering refused signatures. If it doesn't answer in time, the screen shows "Paid" anyway: the merchant's own check at `finalized` is final. Leaving the screen aborts the wait. "Paid" can't be reverted; `finalized` reports the same slot as `confirmed` on devnet and mainnet, so it costs no time.

**Announce at `confirmed`, validate at `finalized`.** Measured with a probe on 39 real devnet payments: both notifications arrive together (median −1 ms), `finalized` loses more (6 of 32 against 4 of 39), a `finalized` subscription also gets the wallet's simulation (~200 ms after the tap, 12 of 39), and the transaction was always fetchable at `finalized` when the notification arrived.

End to end (both apps in one browser, devnet's public RPC): "Paid" ~70 ms after the wallet's "Payment complete" with a notification (tap to "Paid" ~1.0 s), 1.0–1.8 s with the look-back (~2.3 s). Validating takes ~70 ms. Each detected payment's metrics (how it was found, how long) stay on the device, last 50, under Settings.

## Tests

`aube run test --filter merchant` runs two Vitest projects from `vite.config.ts`: `unit` (`*.test.ts`, Node: logic with fake timers and a stubbed `fetch`) and `browser` (`*.test.tsx`, headless Chromium via [Vitest Browser Mode](https://vitest.dev/guide/browser/) and `vitest-browser-react`). A test that renders React goes in a `.test.tsx`.

- Install Chromium once: `aube --filter merchant exec playwright install chromium` (CI caches it, keyed by Playwright's version).
- Browser Mode can't `vi.spyOn` a module's exports: use `vi.mock(import("#/…"), factory)`.
- When a browser test imports a dependency for the first time, Vitest may report "optimized dependencies changed" and reload: add it to the `browser` project's `optimizeDeps.include`, so a cold cache (CI) doesn't fail.

## Known issues

- **Devnet's public RPC drops notifications** (6 of 39 payments were found by looking back, 1.2–1.5 s later) **and limits per IP**: 5 WebSocket connections (a closed one counts for ~60 s) and 10 `getSignaturesForAddress`/`getTransaction` requests per 10 s, most of which one merchant looking back every second uses. Everyone on the campus network shares one IP: a real deployment needs a dedicated RPC.
- A payment of any other amount is never accepted: the charge keeps waiting and the money stays with the merchant, to refund by hand.
- **A payment nobody reports isn't recorded.** The API verifies what an app reports; it doesn't watch the chain. If both apps close before reporting, the charge stays pending and the wallet's "already paid" check may not stop a second payment. The merchant still shows "Paid" if it sees the transaction later.
