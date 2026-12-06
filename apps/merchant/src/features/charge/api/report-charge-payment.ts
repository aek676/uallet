import type { Address, Signature } from "@solana/kit";

import type { ApiClient } from "@repo/api-client/client";
import { isApiError, unwrap } from "@repo/api-client/errors";

import { chargeRecordSchema } from "#/features/charge/api/charge-schemas";

/**
 * `POST /charges/:reference/payment` with the merchant's session: asks the API
 * to verify `signature` at `finalized` and mark the charge paid, and answers
 * its record. A charge that isn't this merchant's is a 404, like an unknown
 * one. A 409 `payment_pays_another_charge` (`paysAnotherCharge`) says the
 * transaction already paid another charge of this merchant: it isn't this
 * charge's payment. Aborting `signal` rejects.
 */
export const reportChargePayment = ({
  api,
  reference,
  signature,
  signal,
}: {
  api: ApiClient;
  reference: Address;
  signature: Signature;
  signal?: AbortSignal;
}) =>
  api
    .charges({ reference })
    .payment.post({ signature }, { fetch: { signal } })
    .then(unwrap)
    .then((data) => chargeRecordSchema.parse(data));

/** Whether `error` is the API saying the transaction paid another charge. */
export function paysAnotherCharge(error: unknown): boolean {
  return (
    isApiError(error) &&
    error.status === 409 &&
    error.code === "payment_pays_another_charge"
  );
}
