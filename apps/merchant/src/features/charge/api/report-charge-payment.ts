import type { Address, Signature } from "@solana/kit";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";

import {
  chargeRecordSchema,
  type StoredCharge,
} from "#/features/charge/api/charge-schemas";

const paysAnotherChargeSchema = z.object({
  error: z.literal("payment_pays_another_charge"),
});

export type ReportStoredChargePaymentResult =
  | { ok: true; record: StoredCharge }
  | { ok: false; error: "not-found" | "pays-another-charge" | "unavailable" };

/**
 * `POST /charges/:reference/payment` with the merchant's session: asks the API
 * to verify `signature` at `finalized` and mark the charge paid, and answers
 * its record. A charge that isn't this merchant's is a 404, like an unknown
 * one. A 409 `payment_pays_another_charge` says the transaction already paid
 * another charge of this merchant: it isn't this charge's payment. Aborting
 * `signal` ends the request as `unavailable`. Never rejects.
 */
export async function reportStoredChargePayment(
  api: ApiClient,
  reference: Address,
  signature: Signature,
  signal?: AbortSignal,
): Promise<ReportStoredChargePaymentResult> {
  try {
    const { data, error, response } = await api
      .charges({ reference })
      .payment.post({ signature }, { fetch: { signal } });
    if (error) {
      if (response?.status === 404) return { ok: false, error: "not-found" };
      if (
        response?.status === 409 &&
        paysAnotherChargeSchema.safeParse(error.value).success
      ) {
        return { ok: false, error: "pays-another-charge" };
      }
      return { ok: false, error: "unavailable" };
    }

    const parsed = chargeRecordSchema.safeParse(data);
    return parsed.success
      ? { ok: true, record: parsed.data }
      : { ok: false, error: "unavailable" };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}
