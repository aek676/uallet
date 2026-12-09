# `@repo/payments`

Shared payment logic for the apps and the API. No UI and no network calls.

- `config`: `PAYMENT_TOKEN` (EURC for now, later the campus Token-2022 token: use it, never `EURC`, and never assume the classic Token program), `MERCHANT_REGISTRY` and `SOLANA_NETWORK` (Wallet Standard `chain`, display `name`, Explorer `cluster` via `explorer`).
- `merchant-registry`: derive an attestation's address, validate it (`readMerchantAttestation`: owner, type, credential, schema, nonce, expiry, name; on-chain data is untrusted) and plan its writes (`planMerchantRegistration`, `planMerchantRemoval`), shared by [`tools/registry`](../../tools/registry/README.md) and a future admin app. Test helper: `testing/merchant-attestation`.
- `amount`: decimal amounts (`"1.20"`) ↔ base units (`1_200_000n`).
- `charge`: what a charge may ask for (whole cents, at most €100; concept at most 60 characters), shared by the merchant form and the API. Returns problem codes, not texts.
- `reference`, `schemas`: a random Solana Pay `reference`; Zod `Address` and `Signature` for untrusted data.
- `solana-pay`: `encodeChargeLink` / `parseChargeLink` (the QR: only the reference), `TransferRequest` and the checks the wallet and the API make before paying. `API_PUBLIC_URL`'s HTTPS rule lives in the root `.env.schema`.
- `transfer`: `buildPaymentInstructions` and `buildPaymentTransaction` (unsigned v0, a fee payer separate from the `authority` that signs `TransferChecked`, its only instruction). The API builds it and the wallet rebuilds it to compare bytes before signing: changing it changes both.
- `validate-payment`: checks a finalized payment by balance changes.

```sh
aube run test --filter @repo/payments
```
