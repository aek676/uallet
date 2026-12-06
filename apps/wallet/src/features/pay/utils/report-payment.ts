import type { Address, Signature } from "@solana/kit";

import type { ApiClient } from "@repo/api-client/client";

/**
 * Tells the API that `signature` paid `reference`, so it verifies it at
 * `finalized` and marks the charge paid. Best effort: the merchant reports the
 * same payment, so a failure changes nothing here and never reaches the payer.
 */
export async function reportPaidCharge(
  api: ApiClient,
  reference: Address,
  signature: Signature,
): Promise<void> {
  try {
    await api.pay({ reference }).payment.post({ signature });
  } catch {
    // The merchant reports the same payment too.
  }
}
