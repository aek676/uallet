import type { Address } from "@solana/kit";
import { queryOptions, useQuery } from "@tanstack/react-query";

import type { ApiClient } from "@repo/api-client/client";
import { unwrap } from "@repo/api-client/errors";

import { chargeRecordSchema } from "#/features/charge/api/charge-schemas";
import { useMerchant, useMerchantApi } from "#/hooks/use-merchant-access";

/**
 * `GET /charges/:reference` with the merchant's session. A charge that isn't
 * this merchant's is a 404, like an unknown one (`ApiError`).
 */
export const getCharge = ({
  api,
  reference,
  signal,
}: {
  api: ApiClient;
  reference: Address;
  signal?: AbortSignal;
}) =>
  api
    .charges({ reference })
    .get({ fetch: { signal } })
    .then(unwrap)
    .then((data) => chargeRecordSchema.parse(data));

/**
 * The charge as a query. A failure (a 404 included) is the query's error, and
 * `refetch` tries again. It isn't kept once nobody watches it (`gcTime: 0`):
 * opening a charge again always reads its current state.
 */
export const getChargeQueryOptions = (
  api: ApiClient,
  merchant: Address,
  reference: Address,
) =>
  queryOptions({
    queryKey: ["merchant", merchant, "charges", reference],
    queryFn: ({ signal }) => getCharge({ api, reference, signal }),
    gcTime: 0,
  });

/** The charge, read once with the merchant's session. Only behind the login gate. */
export function useCharge(reference: Address) {
  const api = useMerchantApi();
  const { address } = useMerchant();
  return useQuery(getChargeQueryOptions(api, address, reference));
}
