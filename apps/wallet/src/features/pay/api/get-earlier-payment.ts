import type { Address, Signature } from "@solana/kit";
import { useClient } from "@solana/react";
import { queryOptions, useQuery } from "@tanstack/react-query";

import type { ApiClient } from "@repo/api-client/client";
import type { TransferRequest } from "@repo/payments/solana-pay";

import { reportPaidCharge } from "#/features/pay/api/report-paid-charge";
import { findEarlierPayment } from "#/features/pay/utils/earlier-payment";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";

/** Charges have one payment: a handful is plenty. */
const LIMIT = 5;

type EarlierPaymentDeps = {
  api: ApiClient;
  rpc: SolanaClient["rpc"];
  payer: Address;
};

/**
 * Whether `request` already looks paid, as a query: the signature, or `null`.
 * A transaction the API refuses (it paid another charge) is not a payment of
 * this one, so it doesn't count. Best effort: a failed check is `null`, so it
 * never stops a payment. It's asked once and not kept (`gcTime: 0`).
 */
export function getEarlierPaymentQueryOptions(
  request: Pick<TransferRequest, "reference">,
  { api, rpc, payer }: EarlierPaymentDeps,
) {
  return queryOptions({
    queryKey: ["wallet", payer, "earlier-payment", request.reference],
    queryFn: async ({ signal }): Promise<Signature | null> => {
      try {
        return await findEarlierPayment(
          request,
          (reference, abortSignal) =>
            rpc
              // `confirmed`: as soon as the wallet itself calls a payment done.
              .getSignaturesForAddress(reference, {
                commitment: "confirmed",
                limit: LIMIT,
              })
              .send({ abortSignal }),
          signal,
          async (signature) => {
            const [charge] = request.reference;
            return (
              charge !== undefined &&
              (await reportPaidCharge({
                api,
                reference: charge,
                signature,
              })) === "refused"
            );
          },
        );
      } catch {
        return null;
      }
    },
    gcTime: 0,
  });
}

/**
 * Whether `request` already looks paid, checked once while the student reads
 * the confirmation. It never delays paying: until it answers, and if it
 * fails, it's `null`.
 */
export function useEarlierPayment(
  request: Pick<TransferRequest, "reference">,
): Signature | null {
  const { rpc } = useClient<SolanaClient>();
  const { api, address } = useConnectedAccount();
  const { data } = useQuery(
    getEarlierPaymentQueryOptions(request, { api, rpc, payer: address }),
  );
  return data ?? null;
}
