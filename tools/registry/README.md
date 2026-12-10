# `registry`

Command-line tools to manage the merchant registry on Solana devnet. Not deployed; nothing here reaches a browser.

## The registry

A merchant is an address with an attestation from the university on the [Solana Attestation Service](https://attest.solana.com) (SAS, program `22zoJMtdu4tQc2PzL74ZUT7FrwgB1Udec8DdW4yw4BdG`), on-chain so the wallet can check it without trusting the API. Why: [architecture](../../docs/architecture.md#merchant-registry). The addresses are `MERCHANT_REGISTRY` in `@repo/payments/config`; the reader is `@repo/payments/merchant-registry`.

- A credential (`Uallet`: the authority and its signers), a schema (`merchant` v1: one `name` field, at most 40 characters) and one attestation per merchant, whose nonce is the merchant's address, so it's found from the address alone. They never expire; removing a merchant closes its attestation.
- SAS can't update an attestation: renaming closes and recreates it in the same transaction. Names are stored NFC, without control or invisible characters.
- Anyone can send SOL to a merchant's attestation or token account before it exists: SAS and the ATA program create over it, and the plans treat it as missing.
- SAS doesn't invalidate an attestation when its signer leaves the credential, and the reader doesn't check who signed. Today the authority is the only signer; before removing one (the planned admin app, #55), close the attestations it signed (their `signer` field).
- Registering also creates the merchant's token account for `PAYMENT_TOKEN`, so a payment (sponsored by the API's fee payer) never has to.

## Setup

Needs Bun 1.4.x on your `PATH` and the Infisical setup of the [root README](../../README.md#environment-variables).

- `SOLANA_RPC_URL`: the same Infisical secret the apps read.
- `REGISTRY_AUTHORITY_KEYPAIR`: keypair file of the credential's authority, which signs and pays every change (default `~/.config/uallet/registry-authority-devnet.json`; only the writing commands read it). **It's the system's most sensitive key**: whoever has it can register fake merchants. Keep it outside the repo, `chmod 600`, and don't share it. The commands refuse any other keypair than `MERCHANT_REGISTRY.authority`. It needs a little devnet SOL for rent (~0.002 SOL per merchant, refunded on removal).

## Commands

```sh
aube run --filter registry merchant:show   -- --address <merchant address>
aube run --filter registry merchant:add    -- --address <merchant address> --name "Cafetería Central"
aube run --filter registry merchant:remove -- --address <merchant address>
```

- `merchant:show`: what the wallet and the API will see (the verified name, or why it isn't a merchant). No keypair.
- `merchant:add`: registers or renames, and creates the token account. Idempotent.
- `merchant:remove`: closes the attestation (rent back to the authority; the token account and balance stay). The API stops giving it access within a minute; registering again lets it log in at once.
- `registry:init`: creates the credential and schema, once (done on devnet; for another cluster or authority). Prints the addresses for `MERCHANT_REGISTRY`.

## Code

Commands (`src/commands/`, each importing `varlock/auto-load` first) only fetch accounts, sign and send; what to send comes from `planMerchantRegistration`/`planMerchantRemoval` in `@repo/payments`. Transactions are v0, through `SOLANA_RPC_URL`. The SAS client is [`@solana/attestation`](https://www.npmjs.com/package/@solana/attestation) (Kit 8; its predecessor `sas-lib` stays on Kit 5).

```sh
aube run test --filter registry
```
