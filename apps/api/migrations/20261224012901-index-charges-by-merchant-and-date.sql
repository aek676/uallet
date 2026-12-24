-- index charges by merchant and date
-- A merchant's charges since a date, newest first, by keyset (`GET /charges`
-- and its totals).
CREATE INDEX charges_by_merchant_and_date
  ON charges (merchant, created_at, reference);
