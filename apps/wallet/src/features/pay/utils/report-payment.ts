import type { Address, Signature } from "@solana/kit";

import type { ApiClient } from "@repo/api-client/client";

/**
 * Tells the API that `signature` paid `reference`, so it verifies it at
 * `finalized` and marks the charge paid. Best effort: the merchant reports the
 * same payment, so a failure changes nothing here and never reaches the payer.
 * It answers `refused` only when the API says that transaction already paid
 * another charge (409): it isn't this charge's payment. Anything else,
 * failures included, is `reported`.
 */
export async function reportPaidCharge(
  api: ApiClient,
  reference: Address,
  signature: Signature,
): Promise<"refused" | "reported"> {
  try {
    const { error } = await api.pay({ reference }).payment.post({ signature });
    return error?.status === 409 ? "refused" : "reported";
  } catch {
    // The merchant reports the same payment too.
    return "reported";
  }
}
