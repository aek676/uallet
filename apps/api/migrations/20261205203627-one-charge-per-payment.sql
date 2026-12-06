-- One transfer settles at most one charge per merchant and mint.
-- `validatePayment` counts the recipient's balance increase for the whole
-- transaction, so the same increase would otherwise pay every charge of that
-- merchant, mint and amount.
CREATE UNIQUE INDEX charges_one_charge_per_payment
  ON charges (paid_signature, merchant, mint)
  WHERE paid_signature IS NOT NULL;
