import type { Signature } from "@solana/kit";
import { useClient } from "@solana/react";
import { useQuery } from "@tanstack/react-query";

import type { TransferRequest } from "@repo/payments/solana-pay";

import { getEarlierPaymentQueryOptions } from "#/features/pay/api/get-earlier-payment";
import { useConnectedAccount } from "#/hooks/use-connected-account";
import type { SolanaClient } from "#/lib/solana-client";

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
