-- create charges
CREATE TABLE charges (
  -- The Solana Pay reference: the address that finds the payment on-chain.
  reference TEXT PRIMARY KEY,
  merchant TEXT NOT NULL,
  amount INT8 NOT NULL CHECK (amount > 0),
  mint TEXT NOT NULL,
  message TEXT CHECK (message <> ''),
  -- No 'expired': that's a pending charge past `expires_at`, computed.
  status TEXT NOT NULL CHECK (status IN ('pending', 'paid', 'cancelled')),
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at),
  paid_signature TEXT,
  paid_at TIMESTAMPTZ,
  CHECK ((status = 'paid') = (paid_signature IS NOT NULL)),
  CHECK ((paid_signature IS NULL) = (paid_at IS NULL))
);
