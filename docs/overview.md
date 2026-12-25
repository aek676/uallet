# Uallet

Uallet is a payment system for the University of Almería (UAL) campus. Members
of the university pay campus merchants from a wallet on their phone, with a euro
stablecoin on Solana.

## Why

Card terminals (TPV) make small payments expensive for merchants, so they set a
minimum purchase. On Solana the network fee is tiny and fixed whatever the
amount (about 5,000 lamports), and a payment confirms in about a second: a €0.50
coffee costs as little to process as a €50 purchase.

## Principle

Users shouldn't need to know they are using a blockchain. They should see euros,
a merchant's name and "Paid": no SOL, no addresses, no network fees. The
university sponsors the network fee of every payment. Today the apps still show
each user their own address: see [Today and planned](#today-and-planned).

## How it works

1. **Top up** (planned). A member of the university pays euros into the campus
   bank account and receives the same amount of the campus token in their
   wallet.
2. **Pay.** The merchant types the amount and shows a QR code. The payer scans
   it and confirms.
3. **Get paid.** The merchant's screen shows "Paid" once the payment is final.
4. **Cash out** (planned). Only merchants can exchange the token for euros.

The campus token is a euro stablecoin (Token-2022), backed by the balance of the
bank account that receives the top-ups.

The campus token uses Token-2022 for its extensions, which give the issuer the
controls a campus currency needs:

- **Permanent delegate**: the issuer can move or burn tokens in any account.
- **Default account state (frozen)**: a new token account can't be used until
  the issuer enables it, so only approved members and merchants hold the token.

Which extensions the final token enables is still to be decided.

## Who uses it

- **Members of the university**: top up, hold and pay.
- **Campus merchants**: charge, and exchange what they receive for euros.

## Today and planned

| Area         | Today                                                                                                                | Planned                             |
| ------------ | -------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| Network      | Solana devnet                                                                                                        | Mainnet                             |
| Token        | EURC as a stand-in, behind `PAYMENT_TOKEN`                                                                           | The campus Token-2022 stablecoin    |
| Network fee  | Sponsored by the university (the API signs as fee payer)                                                             | The fee payer's key in a KMS        |
| Wallet       | Embedded wallet (email or Google login)                                                                              | A smart wallet (non-custodial)      |
| Addresses    | Each user sees only their own. The screen of a payment that ends unconfirmed links to the Explorer, which shows both | None shown                          |
| Access       | Anyone who logs in (only the email form checks for a university address, in the client)                              | Members of the university           |
| Merchant     | Logs in with the embedded wallet; only addresses in the on-chain registry get in, with the name of their attestation | An admin app to manage the registry |
| Verification | The merchant's browser, and the API re-verifies each reported payment at `finalized`                                 | A backend that watches the chain    |
| Top-up       | Faucets (test funds)                                                                                                 | Euros into the campus bank account  |
| Cash out     | None                                                                                                                 | Merchants only                      |
| Issuer       | Circle (EURC)                                                                                                        | To be defined (issuing, cash-out)   |

Code layout and how the pieces fit together, and why:
[architecture.md](architecture.md); each workspace's setup is in its README.

## Glossary

| Term            | Meaning                                                                                                                                                     |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Charge          | What the merchant asks for: an amount, an optional concept and a fresh `reference`. The API stores it: pending, paid or cancelled.                          |
| Reference       | A random address added to the payment transaction so the merchant can find it on-chain. One per charge.                                                     |
| Solana Pay link | The `solana:` URL shown as a QR: a transaction request to the API that carries only the charge's reference (`/pay/<reference>`); the API serves the charge. |
| Payment token   | The token payments use: `PAYMENT_TOKEN` in `@repo/payments/config`. EURC today, the campus token later.                                                     |
| Base units      | The token's smallest unit as a `bigint`: `1_200_000n` is €1.20 with 6 decimals.                                                                             |
| Look-back       | The merchant asking the RPC for transactions that mention the reference, in case the subscription dropped a notification.                                   |
| `confirmed`     | A commitment level: voted on by a supermajority. Fast, used to announce a payment.                                                                          |
| `finalized`     | A commitment level: can't be reverted. Used to validate a payment.                                                                                          |
