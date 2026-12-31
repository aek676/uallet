-- create sessions and challenges
-- A student's sessions, stored so they can be ended. Tied to the passkey, not
-- the account: once it's deleted (replaced, recovered, or with its account),
-- its sessions end too.
CREATE TABLE sessions (
  -- SHA-256 of the token: 32 random bytes can't be guessed, so no key is
  -- needed, and the database alone opens no session.
  token_hash BYTEA PRIMARY KEY CHECK (octet_length(token_hash) = 32),
  credential_id BYTEA NOT NULL REFERENCES passkeys (credential_id) ON DELETE CASCADE,
  -- The last UTC day it works, never the time: that would say when the student
  -- used the app.
  expires_on DATE NOT NULL
);

CREATE INDEX sessions_credential_id ON sessions (credential_id);

CREATE INDEX sessions_expires_on ON sessions (expires_on);

-- The nonces passkeys sign to log in, each usable once. No account, as nobody
-- is known yet, and no purpose: it's in the text the passkey signs.
CREATE TABLE challenges (
  -- SHA-256 of the nonce.
  nonce_hash BYTEA PRIMARY KEY CHECK (octet_length(nonce_hash) = 32),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX challenges_expires_at ON challenges (expires_at);
