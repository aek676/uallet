# `merchant`

The shop app: log in, type the amount, show the Solana Pay QR the student scans
with the [wallet](../wallet/README.md) and see when it's paid. Solana devnet. It
logs in with the wallet's Web3Auth project; the account's address receives the
payments, and only an address in the
[merchant registry](../../tools/registry/README.md) gets past the login. How a
payment works:
[`docs/architecture.md`](../../docs/architecture.md#payment-flow).

## Setup

1. **Dashboard.** Add `http://localhost:5175` (and a tunnel's URL, for a phone)
   to the allowed origins of the [wallet's project](../wallet/README.md#setup).
2. **Variables**, declared in [`.env.schema`](.env.schema) (setup in the
   [root README](../../README.md#environment-variables)).
   `VITE_WEB3AUTH_CLIENT_ID` is the wallet's; `VITE_API_URL` is derived from
   `API_PUBLIC_URL` (don't set it). Everything here ends up in the bundle.
3. **Run.** The login needs the API:
   `aube run dev -- --filter merchant --filter api` (http://localhost:5175).
4. **Register the merchant.** Log in with an account other than the one you pay
   with (a person has the same address in both apps, and the wallet refuses to
   pay itself). The app shows its address as "not a registered merchant":
   register it and press "Check again". It needs no funds.

   ```sh
   aube run --filter registry merchant:add -- --address <merchant address> --name "Cafetería Central"
   ```

**On a phone**: tunnel as in the [wallet](../wallet/README.md#on-a-phone), with
`opentunnel route add localhost:5175`.

## Code

- **Login:** `MerchantAccessProvider` (`src/hooks/use-merchant-access.tsx`)
  opens the merchant session and reads `GET /merchant/me` once per login and
  when the user asks, never on its own: each attempt reads the registry on-chain
  and counts against the API's [rate limits](../api/README.md#rate-limits). The
  login gate (`src/app/routes/_authenticated.tsx`) shows the login screen, "not
  a registered merchant" (with the address to copy), "session expired" (the
  identity token lasts 24 h), "couldn't check your account" (Retry) or the
  route; behind it, `useMerchant()` gives the address and attested name.
- **API:** through [`@repo/api-client`](../../packages/api-client/README.md)
  (`kind: "merchant"`). Queries and mutations live in `src/api` and the
  features' `api/`, one file per operation; `src/lib/query-client.ts` turns off
  retries, refetching and staleness (a charge changing under the user's feet is
  worse than a stale one), except in Sales: read again on every visit and focus,
  as another till may be charging. `reportPaymentUntilAgreed` is a process with
  its own deadlines, not a query.
- **Routes** (file-based; regenerate `route-tree.gen.ts`): `/` (charge form),
  `/sales` (the charges and what was received), `/settings` (shop, language,
  account, metrics) and `/charges/$reference` (the QR). `/sales` keeps its
  filters in the URL, `period` (`week`, `month`) and `status`, absent for the
  defaults (today, all). A charge's URL names only the reference, so an edited
  link can't redirect the payment, and reloading keeps watching. Back leaves the
  charge payable until it expires: only "Cancel" closes it.
- **Languages:** [`@repo/i18n`](../../packages/i18n/README.md), `merchant_`
  prefix.

## Charges

- Amount up to 2 decimals and €100, concept up to 60 characters:
  `@repo/payments/charge`, shared with the API. The concept stays off-chain.
- The QR is `solana:` + the URL-encoded `<endpoint>/<reference>` from
  `POST /charges`: 89 characters, QR version 6 (41×41), against version 14 with
  the charge in the query. Always black on white (many cameras can't read an
  inverted one); in development, "Copy payment link" is the fallback.
- "Received at" is when the API recorded the payment if it already had it,
  otherwise when the watcher detected it.
- The "Paid" screen links to the Explorer only in development: the transaction
  shows the payer's address.

## Payment detection

While the QR is on screen (`waitForPayment`): `logsSubscribe` at `confirmed` for
the reference, plus a poll every second with `getSignaturesForAddress`.
Notifications for the wallet's simulation (all-zero signature) are skipped. Each
transaction is fetched at `finalized` and checked with `validatePayment`;
anything else is ignored.

A valid payment is reported to `POST /charges/:reference/payment`, retrying,
with a 10 s deadline per attempt (above the API's 5 s RPC timeout). A 409
`payment_pays_another_charge` makes the screen ignore that transaction; no
answer in time still shows "Paid", which can't be reverted.

Measured on 39 devnet payments: `confirmed` and `finalized` notifications arrive
together (median −1 ms) and the transaction is always fetchable at `finalized`.
End to end, "Paid" comes ~70 ms after the wallet's "Payment complete" with a
notification (tap to "Paid" ~1.0 s), 1.0–1.8 s through the poll. The last 50
detections' metrics stay on the device, under Settings (shown only in
development).

## Tests

Two Vitest projects in `vite.config.ts`: `unit` (`*.test.ts`, Node) and
`browser` (`*.test.tsx`, headless Chromium via
[Browser Mode](https://vitest.dev/guide/browser/)). A test that renders React is
a `.test.tsx`; browser tests pin English
([`src/testing/browser-setup.ts`](src/testing/browser-setup.ts)).

- Browser Mode can't `vi.spyOn` a module's exports: use
  `vi.mock(import("#/…"), factory)`.
- If Vitest reports "optimized dependencies changed", add the dependency to the
  `browser` project's `optimizeDeps.include`, or a cold cache (CI) fails.

## Known issues

- **Devnet's public RPC drops notifications** (6 of 39 payments were found by
  the poll) **and limits per IP**: 5 WebSockets and 10
  `getSignaturesForAddress`/`getTransaction` per 10 s, most of which one
  merchant polling uses. The campus shares one IP: a deployment needs a
  dedicated RPC.
- A payment of another amount is never accepted: the money stays with the
  merchant, to refund by hand.
- **A payment nobody reports isn't recorded**: the API doesn't watch the chain.
  If both apps close before reporting, the charge stays pending (then shows as
  expired), Sales doesn't count it, and it could be paid twice.
