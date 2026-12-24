-- create accounts and email codes
-- Whoever steals only this database can't tell whose an account is, nor which
-- wallet is theirs: the email is encrypted, it's found by a keyed HMAC (a plain
-- hash of a university email is easy to guess), and the wallet's address isn't
-- stored. The keys live outside the database.
CREATE TABLE accounts (
  -- Random, not a sequence: wallets are created on-chain in the order accounts
  -- are, so a sequence would match them.
  number UUID PRIMARY KEY,
  -- With `number`, works out the wallet's address. Goes up if the account ever
  -- needs a new wallet.
  wallet_number INT4 NOT NULL CHECK (wallet_number > 0),
  -- HMAC-SHA256 of the normalized email: finds the account and keeps the email
  -- unique.
  email_hmac BYTEA NOT NULL UNIQUE CHECK (octet_length(email_hmac) = 32),
  -- AES-256-GCM: a version byte, a 12-byte nonce, the ciphertext and a 16-byte
  -- tag.
  email_encrypted BYTEA NOT NULL CHECK (octet_length(email_encrypted) > 29),
  -- The day, not the time: an exact time would match the wallet's creation
  -- on-chain.
  created_on DATE NOT NULL
);

-- At most one code per email: asking for another replaces it. Deleted when
-- used or expired.
CREATE TABLE email_codes (
  email_hmac BYTEA PRIMARY KEY CHECK (octet_length(email_hmac) = 32),
  code_hash BYTEA NOT NULL CHECK (octet_length(code_hash) = 32),
  attempts INT2 NOT NULL CHECK (attempts >= 0),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX email_codes_expires_at ON email_codes (expires_at);
