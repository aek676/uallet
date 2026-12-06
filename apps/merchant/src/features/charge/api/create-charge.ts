import { useMutation } from "@tanstack/react-query";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { unwrap } from "@repo/api-client/errors";
import { addressSchema } from "@repo/payments/schemas";

import { useMerchantApi } from "#/hooks/use-merchant-access";

const createdChargeSchema = z.object({
  reference: addressSchema,
  link: z.string(),
  expiresAt: z.iso.datetime(),
});

export type CreateChargeInput = {
  amount: bigint;
  concept?: string;
};

/**
 * `POST /charges` with the merchant's session: the API makes the reference
 * and stores the charge. A refused amount or concept is a 400 `ApiError` with
 * its `code` (`invalid_amount`, `invalid_concept`).
 */
export const createCharge = ({
  api,
  amount,
  concept,
}: CreateChargeInput & { api: ApiClient }) =>
  api.charges
    .post({
      amount: amount.toString(),
      ...(concept === undefined ? {} : { concept }),
    })
    .then(unwrap)
    .then((data) => createdChargeSchema.parse(data));

/** Creates a charge with the merchant's session. */
export function useCreateCharge() {
  const api = useMerchantApi();
  return useMutation({
    mutationFn: (input: CreateChargeInput) => createCharge({ api, ...input }),
  });
}
