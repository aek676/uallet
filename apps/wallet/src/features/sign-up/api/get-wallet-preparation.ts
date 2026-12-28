import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { unwrap } from "@repo/api-client/errors";
import { addressSchema } from "@repo/payments/schemas";

import { anonymousApiClient } from "#/lib/api-client";

/** Well within the ~2,000 slots a signature lasts. */
export const PREPARATION_REFRESH_MS = 2 * 60_000;

const preparationSchema = z.object({
  config: addressSchema,
  feePayer: addressSchema,
  slot: z
    .string()
    .regex(/^[0-9]{1,19}$/)
    .transform(BigInt),
});

/** What the passkey needs to sign, or 409 `wallet_exists`. */
export const getWalletPreparation = ({
  proof,
  signal,
}: {
  proof: string;
  signal?: AbortSignal;
}) =>
  anonymousApiClient()
    .accounts.wallet.get({
      headers: { authorization: `Bearer ${proof}` },
      fetch: { signal },
    })
    .then(unwrap)
    .then((data) => preparationSchema.parse(data));

/** Kept fresh in the background, and not kept once nobody watches it. */
export const getWalletPreparationQueryOptions = (
  proof: string,
  attempt: number,
) =>
  queryOptions({
    // Not the proof: `attempt` changes with it.
    queryKey: ["sign-up", "preparation", attempt],
    queryFn: ({ signal }) => getWalletPreparation({ proof, signal }),
    gcTime: 0,
    networkMode: "always",
    refetchInterval: PREPARATION_REFRESH_MS,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: "always",
    refetchOnReconnect: "always",
  });
