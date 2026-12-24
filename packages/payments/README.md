# `@repo/payments`

Shared payment logic for the apps and the API. No UI and no network calls.

- `config`: `PAYMENT_TOKEN` (EURC for now, later the campus Token-2022 token:
  use it, never `EURC`, and never assume the classic Token program),
  `MERCHANT_REGISTRY` and `SOLANA_NETWORK` (Wallet Standard `chain`, display
  `name`, Explorer `cluster` via `explorer`).
- `merchant-registry`: derive an attestation's address, validate it
  (`readMerchantAttestation`: owner, type, credential, schema, nonce, expiry,
  name; on-chain data is untrusted) and plan its writes
  (`planMerchantRegistration`, `planMerchantRemoval`), shared by
  [`tools/registry`](../../tools/registry/README.md) and a future admin app.
  Test helper: `testing/merchant-attestation`.
- `amount`: decimal amounts (`"1.20"`) ↔ base units (`1_200_000n`).
- `charge`: what a charge may ask for (whole cents, at most €100; concept at
  most 60 characters), shared by the merchant form and the API. Returns problem
  codes, not texts.
- `reference`, `schemas`: a random Solana Pay `reference`; Zod `Address` and
  `Signature` for untrusted data.
- `solana-pay`: `encodeChargeLink` / `parseChargeLink` (the QR: only the
  reference), `TransferRequest` and the checks the wallet and the API make
  before paying. `API_PUBLIC_URL`'s HTTPS rule lives in the root `.env.schema`.
- `transfer`: `buildPaymentInstructions` and `buildPaymentTransaction` (unsigned
  v0, a fee payer separate from the `authority` that signs `TransferChecked`,
  its only instruction). The API builds it and the wallet rebuilds it: changing
  it changes both.
- `swig-payment`, `swig-payment-check`, `webauthn`: payments from a Swig wallet
  with a passkey (below). Nothing uses them yet.
- `validate-payment`: checks a finalized payment by balance changes.

## Payments from a Swig wallet

For the passkey wallet that replaces Web3Auth (#52). Why it works this way:
[architecture](../../docs/architecture.md#payments-from-a-swig-wallet).

- `buildSwigPaymentTransaction`: an unsigned v1 transaction whose only signer is
  the fee payer, with two instructions: the check of the passkey's signature
  (secp256r1) and Swig's `SignV2`, with the same `TransferChecked` as `transfer`
  inside. `sign` gets a 32-byte challenge and returns the passkey's answer;
  `readPasskeyAssertion` reads a browser's.
- `checkSwigPayment`: what the API does before signing as fee payer. It takes
  the passkey's answer from the received bytes, builds the stored charge's
  payment with it, compares, and returns its own transaction, with the
  `lifetime` it's given, or a `SwigPaymentProblem`. The caller reads the
  passkey, its counter, the current slot and the blockhash from the chain, and
  must simulate before sending: a wallet without balance or allowance passes. It
  must also call `findTransferRequestProblem` with the wallet's address, not its
  `config`: a payment to oneself passes too.
- `rebuildSwigPayment`: builds the `payment` in that result again with another
  blockhash, without the passkey, until the signature expires.
- Two problems that aren't final: `not-yet-valid` can still be charged later,
  and `wrong-counter` may mean that this same payment already landed, so look
  for it by its reference.
- Test helper: `testing/software-passkey`, which answers like a browser.
- Real passkeys in `testing/payment-fixtures`: Bitwarden on a computer and
  Chrome on Android, in payments that landed on devnet with our WebAuthn
  payload; Bitwarden with Swig's other one, also on devnet; and an iPhone's
  iCloud Keychain and Bitwarden with ours, on a local fork of devnet.

Good to know:

- **A wallet has two addresses**: `config` holds the roles, and
  `getSwigWalletAddress(config)` owns the tokens. `config` comes from the 32
  byte id chosen when the wallet is created (`getSwigConfigAddress(id)`), so
  whoever knows the id knows both: the API works ids out from a secret.
- **The SDK is `@swig-wallet/lib`, not `/kit`**: its `signV2Instruction` needs
  no network. It's built on Kit 2, so `swig-payment.ts` converts its
  instructions; don't let its types out of that file. Don't use its
  `secp256r1DerToRawSignature`: it fails with the `@noble/curves` it installs.
- **Size**: 11.6 KB gzipped in the wallet (December 2026), plus about 13 KB of
  `@noble/curves` once Web3Auth, which also brings it, is gone.
- **Fee**: 10,000 lamports, the same as today's: the passkey's signature is
  charged like the student's was.
