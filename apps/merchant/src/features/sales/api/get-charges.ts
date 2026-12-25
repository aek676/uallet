import type { Address } from "@solana/kit";
import { infiniteQueryOptions, useInfiniteQuery } from "@tanstack/react-query";
import { z } from "zod";

import type { ApiClient } from "@repo/api-client/client";
import { unwrap } from "@repo/api-client/errors";
import { addressSchema } from "@repo/payments/schemas";

import { chargeRecordSchema, type ChargeStatus } from "#/api/charge-schemas";
import { type Period, periodStart } from "#/features/sales/utils/period";
import { useMerchant, useMerchantApi } from "#/hooks/use-merchant-access";

const chargesPageSchema = z.object({
  charges: z.array(chargeRecordSchema),
  next: addressSchema.optional(),
});

export type ChargesPage = z.infer<typeof chargesPageSchema>;

/**
 * `GET /charges` with the merchant's session: a page of the charges created
 * since `from`, newest first, after `before` when given.
 */
export const getCharges = ({
  api,
  from,
  status,
  before,
  signal,
}: {
  api: ApiClient;
  from: Date;
  status?: ChargeStatus | undefined;
  before?: Address | undefined;
  signal?: AbortSignal;
}) =>
  api.charges
    .get({
      query: {
        from,
        ...(status === undefined ? {} : { status }),
        ...(before === undefined ? {} : { before }),
      },
      fetch: { signal },
    })
    .then(unwrap)
    .then((data) => chargesPageSchema.parse(data));

type NextPage = { from: Date; before: Address };

/** The first page follows none: it starts the period itself. */
function firstPage(): NextPage | undefined {
  return undefined;
}

export const getChargesQueryOptions = (
  api: ApiClient,
  merchant: Address,
  period: Period,
  status: ChargeStatus | undefined,
) =>
  infiniteQueryOptions({
    queryKey: [
      "merchant",
      merchant,
      "charges",
      "list",
      period,
      status ?? "all",
    ],
    // The first page reads `from`, so a refetch after midnight uses the new
    // day; the next ones keep it, as the new day has nothing after their
    // `before`.
    queryFn: async ({ pageParam, signal }) => {
      const from = pageParam?.from ?? periodStart(period, new Date());
      const page = await getCharges({
        api,
        from,
        status,
        before: pageParam?.before,
        signal,
      });
      return { ...page, from };
    },
    initialPageParam: firstPage(),
    getNextPageParam: ({ from, next }) => next && { from, before: next },
    // Another till may have charged meanwhile, so it's read again on every
    // visit; the last answer stays on screen until then, and the scroll with it.
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

export function useCharges(period: Period, status: ChargeStatus | undefined) {
  const api = useMerchantApi();
  const { address } = useMerchant();
  return useInfiniteQuery(getChargesQueryOptions(api, address, period, status));
}
