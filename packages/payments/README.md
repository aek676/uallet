# `@repo/payments`

Shared payment logic for the Uallet apps and the API. No UI and no network calls.

- `@repo/payments/config`: `PAYMENT_TOKEN`, the token used for payments (EURC for now, later the UAL Token-2022 token): mint, decimals and token program. Apps use `PAYMENT_TOKEN`, never `EURC` directly. Also `MERCHANT_REGISTRY`, where the merchant registry lives on devnet, and `SOLANA_NETWORK`, the network both apps run on: its Wallet Standard `chain` (for the embedded wallet), its `name` (shown to users) and its Explorer `cluster` (`@repo/payments/explorer`).
- `@repo/payments/merchant-registry`: the merchant registry, one attestation per merchant on the Solana Attestation Service ([`tools/registry`](../../tools/registry/README.md) writes them). `getMerchantAttestationAddress` derives where a merchant's attestation is; the caller fetches it and `readMerchantAttestation` says whether it makes the address a merchant, and its verified name. `Merchant` (`address`, `name`) is a registered merchant: the API's lookup and the merchant app's `useMerchant()` share it. It checks owner, account type, credential, schema, nonce, that it isn't tokenized, expiry and name (NFC, no control or invisible characters), since on-chain data is untrusted. `planMerchantRegistration` and `planMerchantRemoval` build the one transaction that writes it (a rename closes and recreates the attestation atomically), from the accounts the caller fetched, so every tool that registers merchants builds the same one. Tests (here and in `api`) build attestation accounts with `@repo/payments/testing/merchant-attestation`.
- `@repo/payments/amount`: convert between decimal amounts (`"1.20"`) and token base units (`1_200_000n`).
- `@repo/payments/reference`: random Solana Pay `reference` to find a payment on-chain.
- `@repo/payments/schemas`: Zod schemas for an `Address` and a `Signature`, to parse untrusted data such as what the apps stored on the device.
- `@repo/payments/solana-pay`: the charge's link (the QR code), a Solana Pay [transaction request](https://solana.com/docs/tools/solana-pay/specification/version1#specification-transaction-request) to the API's `POST /pay` with the charge (`TransferRequest`) in its query. `encodeTransactionRequest` / `parseTransactionRequest` for the link, `toChargeQuery` / `parseChargeQuery` for the query, and `findTransferRequestProblem`, the checks that both the wallet and the API make before paying. A link is valid only if it points to the endpoint, so it is HTTPS whenever the endpoint is: the root `.env.schema` enforces that on `API_PUBLIC_URL`, from which it derives `VITE_PAYMENT_REQUEST_URL`.
- `@repo/payments/transfer`: the payment's instructions (`buildPaymentInstructions`) and its compiled, unsigned v0 transaction (`buildPaymentTransaction`). The API builds it for the wallet and the wallet builds it again to compare the bytes before signing, so changing it changes both.
- `@repo/payments/validate-payment`: the merchant's check of a finalized payment, by balance changes.

```sh
aube run test --filter @repo/payments
```
