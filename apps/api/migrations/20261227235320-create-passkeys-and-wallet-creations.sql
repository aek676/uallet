-- create passkeys and wallet creations
-- No wallet address and no passkey public key: both are on-chain, and the key
-- leads to the wallet. No times either, which would match its creation there.
CREATE TABLE passkeys (
  -- WebAuthn: 1 to 1023 bytes.
  credential_id BYTEA PRIMARY KEY CHECK (octet_length(credential_id) BETWEEN 1 AND 1023),
  -- Not unique: a row is written before the wallet's transaction is sent, so a
  -- wallet that landed always has its credential, even if the API stops right
  -- then. Once confirmed, the account's others are deleted. An extra one opens
  -- nothing: the key that counts is the one on-chain.
  account_number UUID NOT NULL REFERENCES accounts (number) ON DELETE CASCADE
);

CREATE INDEX passkeys_account_number ON passkeys (account_number);

-- For the daily cap, as each wallet costs the fee payer rent: only a number per
-- day, no accounts.
CREATE TABLE wallet_creations (
  day DATE PRIMARY KEY,
  count INT4 NOT NULL CHECK (count > 0)
);
