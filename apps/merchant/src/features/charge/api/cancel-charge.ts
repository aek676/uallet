import type { Address } from "@solana/kit";
import { useMutation } from "@tanstack/react-query";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { isApiError, unwrap } from "@repo/api-client/errors";

import { statusSchema } from "#/features/charge/api/charge-schemas";
import { useMerchantApi } from "#/hooks/use-merchant-access";

const notCancellableSchema = z.object({
  error: z.literal("charge_not_cancellable"),
  status: statusSchema.exclude(["pending"]),
});

/**
 * `POST /charges/:reference/cancel` with the merchant's session. A 404 is a
 * charge the API doesn't know for this merchant; a 409 says why it wasn't
 * cancelled (`notCancellableStatusOf`).
 */
export const cancelCharge = ({
  api,
  reference,
}: {
  api: ApiClient;
  reference: Address;
}) => api.charges({ reference }).cancel.post().then(unwrap);

/**
 * The status that kept the charge from being cancelled (the 409's), or
 * `undefined` when `error` isn't that refusal. A paid charge stays, so the
 * screen keeps watching it.
 */
export function notCancellableStatusOf(error: unknown) {
  if (!isApiError(error) || error.status !== 409) return undefined;
  const parsed = notCancellableSchema.safeParse(error.body);
  return parsed.success ? parsed.data.status : undefined;
}

/** Cancels `reference` with the merchant's session. */
export function useCancelCharge(reference: Address) {
  const api = useMerchantApi();
  return useMutation({
    mutationFn: () => cancelCharge({ api, reference }),
  });
}
