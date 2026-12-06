import type { Address } from "@solana/kit";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";

import { statusSchema } from "#/features/charge/api/charge-schemas";
import { useMerchantApi } from "#/hooks/use-merchant-access";

const notCancellableSchema = z.object({
  error: z.literal("charge_not_cancellable"),
  status: statusSchema.exclude(["pending"]),
});

export type CancelStoredChargeResult =
  | { ok: true }
  | {
      ok: false;
      error: "not-cancellable";
      status: "paid" | "cancelled" | "expired";
    }
  | { ok: false; error: "not-found" | "unavailable" };

/**
 * `POST /charges/:reference/cancel` with the merchant's session. A 409 says
 * why it wasn't cancelled: a paid charge stays, so the screen keeps watching
 * it. Never rejects.
 */
export async function cancelStoredCharge(
  api: ApiClient,
  reference: Address,
): Promise<CancelStoredChargeResult> {
  try {
    const { error, response } = await api.charges({ reference }).cancel.post();
    if (error) {
      if (response?.status === 404) {
        return { ok: false, error: "not-found" };
      }
      if (response?.status === 409) {
        const parsed = notCancellableSchema.safeParse(error.value);
        if (parsed.success) {
          return {
            ok: false,
            error: "not-cancellable",
            status: parsed.data.status,
          };
        }
      }
      return { ok: false, error: "unavailable" };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "unavailable" };
  }
}

/** Cancels `reference` with the merchant's session. It resolves even on failure: read `ok`. */
export function useCancelCharge(reference: Address) {
  const api = useMerchantApi();
  return useMutation({
    mutationFn: () => cancelStoredCharge(api, reference),
  });
}
