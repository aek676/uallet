import type { Address, Signature } from "@solana/kit";

import type { ApiClient } from "@repo/api-client/client";
import { isApiError, unwrap } from "@repo/api-client/errors";

/**
 * Tells the API that `signature` paid `reference`, so it verifies it at
 * `finalized` and marks the charge paid. Best effort: the merchant reports the
 * same payment, so a failure changes nothing here and never reaches the payer.
 * It answers `refused` only when the API says that transaction already paid
 * another charge (409): it isn't this charge's payment. Anything else,
 * failures included, is `reported`. Never rejects.
 */
export const reportPaidCharge = ({
  api,
  reference,
  signature,
}: {
  api: ApiClient;
  reference: Address;
  signature: Signature;
}): Promise<"refused" | "reported"> =>
  api
    .pay({ reference })
    .payment.post({ signature })
    .then(unwrap)
    .then(
      () => "reported" as const,
      (error: unknown) =>
        isApiError(error) && error.status === 409 ? "refused" : "reported",
    );
