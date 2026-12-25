import type { Address } from "@solana/kit";
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { unwrap } from "@repo/api-client/errors";

import { type Period, periodStart } from "#/features/sales/utils/period";
import { useMerchant, useMerchantApi } from "#/hooks/use-merchant-access";

const chargesTotalsSchema = z.object({
  /** Base units, as digits: a sum, so longer than one amount may be. */
  received: z.string().regex(/^[0-9]+$/),
  payments: z.int().nonnegative(),
});

export type ChargesTotals = z.infer<typeof chargesTotalsSchema>;

/**
 * `GET /charges/totals` with the merchant's session: what the charges created
 * since `from` were paid.
 */
export const getChargesTotals = ({
  api,
  from,
  signal,
}: {
  api: ApiClient;
  from: Date;
  signal?: AbortSignal;
}) =>
  api.charges.totals
    .get({ query: { from }, fetch: { signal } })
    .then(unwrap)
    .then((data) => chargesTotalsSchema.parse(data));

export const getChargesTotalsQueryOptions = (
  api: ApiClient,
  merchant: Address,
  period: Period,
) =>
  queryOptions({
    queryKey: ["merchant", merchant, "charges", "totals", period],
    // `from` is read here, so a refetch after midnight uses the new day.
    queryFn: ({ signal }) =>
      getChargesTotals({
        api,
        from: periodStart(period, new Date()),
        signal,
      }),
    // Read again on every visit, like the list it totals.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

export function useChargesTotals(period: Period) {
  const api = useMerchantApi();
  const { address } = useMerchant();
  return useQuery(getChargesTotalsQueryOptions(api, address, period));
}
